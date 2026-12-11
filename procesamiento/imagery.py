from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
from pathlib import Path
import json, urllib.request, urllib.parse, math, os, time
from collections import defaultdict
import numpy as np
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw
from osgeo import gdal, osr
from regional import DIST, NAMES, ROOT, ORIGIN, START, END, read_tile

STAC='https://earth-search.aws.element84.com/v1'
BASE=date(2014,12,31)
DEST=ROOT/'scenes';DEST.mkdir(exist_ok=True)
gdal.SetConfigOption('GDAL_DISABLE_READDIR_ON_OPEN','EMPTY_DIR')
gdal.SetConfigOption('GDAL_HTTP_TIMEOUT','10')
gdal.SetConfigOption('GDAL_HTTP_MAX_RETRY','1')
gdal.SetConfigOption('CPL_VSIL_CURL_ALLOWED_EXTENSIONS','.tif')
gdal.SetConfigOption('CPL_VSIL_CURL_CHUNK_SIZE','32768')
WGS=osr.SpatialReference();WGS.ImportFromEPSG(4326);WGS.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)

def choices(rows,count=8):
 by_province=defaultdict(list)
 wgs=np.array([(r[4],r[5]) for r in rows])
 counts=cKDTree(wgs).query_ball_point(wgs,0.003,return_length=True)
 for index,row in enumerate(rows):
  by_province[DIST[row[0]]['prov']].append((int(counts[index]),row))
 for p in by_province:by_province[p].sort(key=lambda pair:(pair[0],pair[1][3]),reverse=True)
 chosen=[]
 for _ in range(2):
  for p in NAMES:
   for crowd,row in by_province[p]:
    if any(row[0]==r[0] or math.hypot(row[4]-r[4],row[5]-r[5])<.014 for _,r in chosen):continue
    chosen.append((crowd,row))
    break
 return chosen[:count]

def get_json(url,timeout=22):
 with urllib.request.urlopen(url,timeout=timeout) as r:return json.load(r)

def local_window(ds,lon,lat,width):
 srs=ds.GetSpatialRef()
 srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
 x,y,_=osr.CoordinateTransformation(WGS,srs).TransformPoint(lon,lat)
 gt=ds.GetGeoTransform()
 px=int(round((x-gt[0])/gt[1]-width/2))
 py=int(round((y-gt[3])/gt[5]-width/2))
 if px<0 or py<0 or px+width>ds.RasterXSize or py+width>ds.RasterYSize:return None
 return ds.ReadAsArray(px,py,width,width)

def read_asset(item,kind,lon,lat,width):
 try:
  ds=gdal.Open('/vsicurl/'+item['assets'][kind]['href'])
  if ds:return local_window(ds,lon,lat,width)
 except (KeyError,RuntimeError):return None

def pick_scene(lon,lat,alert,side):
 before=side=='before'
 start=alert-timedelta(days=92) if before else alert+timedelta(days=1)
 end=alert-timedelta(days=1) if before else min(alert+timedelta(days=92),date(2026,12,10))
 bbox=f'{lon-0.004:.6f},{lat-0.004:.6f},{lon+0.004:.6f},{lat+0.004:.6f}'
 params={'collections':'sentinel-2-l2a','bbox':bbox,'datetime':f'{start}T00:00:00Z/{end}T23:59:59Z','limit':100}
 items=get_json(STAC+'/search?'+urllib.parse.urlencode(params))['features']
 split=alert-timedelta(days=8) if before else alert+timedelta(days=10)
 items.sort(key=lambda i:float(i['properties'].get('eo:cloud_cover',100))*.5+
   abs((date.fromisoformat(i['properties']['datetime'][:10])-split).days)*.32)
 best=None
 for item in items[:12]:
  scl=read_asset(item,'scl',lon,lat,32)
  if scl is None:continue
  clear=np.isin(scl,[4,5,6])
  local=float(clear.mean())
  center=float(clear[13:19,13:19].mean())
  if local<0.12:continue
  timelag=abs((date.fromisoformat(item['properties']['datetime'][:10])-split).days)
  score=local+center*.25-timelag*.0013
  if best is None or score>best[0]:best=(score,item,local,center)
  if local>.97 and center>.99 and timelag<=38:break
 if best is None:return None
 _,item,local,center=best
 rgb=read_asset(item,'visual',lon,lat,64)
 if rgb is None:return None
 image=Image.fromarray(np.moveaxis(rgb,0,-1).astype(np.uint8)).resize((320,320),Image.Resampling.NEAREST)
 return {
  'scene':item['id'],'date':item['properties']['datetime'][:10],'clear':round(local*100),'center_clear':round(center*100),
  'url':STAC+'/collections/sentinel-2-l2a/items/'+item['id'],'image':image
 }

def collect_one(index,pair):
 crowd,r=pair
 district,row,col,level,lon,lat,area,x,y=r
 name=DIST[district]['name']; province=DIST[district]['prov']
 encoded=read_tile(x,y,False)
 red,green,_,alpha=map(int,encoded[row,col])
 found=BASE+timedelta(days=red*255+green)
 if not (START<=str(found)<=END and alpha):
  raise ValueError(f'Date or alpha mismatch {name}: {found}/{alpha}')
 ident=f'RC-P{index:02d}'
 result={'id':ident,'district':name,'province':province,'lat':round(lat,6),'lon':round(lon,6),'date':str(found),'level':level,'local_cells':crowd,'tile':[12,x,y,row,col]}
 print(ident,province,name,found,level,round(lon,6),round(lat,6),'local cells',crowd,flush=True)
 for side in ('before','after'):
  capture=pick_scene(lon,lat,found,side)
  if capture:
   filename=ident+'_'+side+'.jpg'
   capture.pop('image').save(DEST/filename,quality=86,optimize=True)
   capture['file']=filename
  result[side]=capture
 print(ident,[(side,result[side] and (result[side]['date'],result[side]['clear'],result[side]['center_clear'])) for side in ('before','after')],flush=True)
 return result

def main():
 rows=json.loads((ROOT/'records.json').read_text())
 results=[]
 with ThreadPoolExecutor(max_workers=6) as pool:
  jobs={pool.submit(collect_one,i,p):i for i,p in enumerate(choices(rows),1)}
  for task in as_completed(jobs):
   try:results.append(task.result())
   except Exception as err:print('ERROR',jobs[task],str(err),flush=True)
 results.sort(key=lambda row:row['id'])
 (ROOT/'cases.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
 if not results:return
 contact=Image.new('RGB',(2*274,(164+26)*len(results)),'#e8ece6')
 draw=ImageDraw.Draw(contact)
 for i,item in enumerate(results):
  top=i*190
  draw.text((7,top+2),f"{item['id']} {item['district']}  |  Alerta {item['date']}",fill='#1c3027')
  for j,side in enumerate(('before','after')):
   capture=item[side]
   left=j*274
   if not capture:continue
   img=Image.open(DEST/capture['file']).resize((164,164))
   contact.paste(img,(left+7,top+20))
   draw.text((left+176,top+25),f"{side}\n{capture['date']}\n{capture['clear']}% clear\nCentro {capture['center_clear']}%",fill='#1c3027')
   cx=left+7+82;cy=top+20+82
   draw.ellipse((cx-5,cy-5,cx+5,cy+5),outline='#f5ad69',width=1)
 contact.save(ROOT/'contact.jpg',quality=90)
if __name__=='__main__':main()
