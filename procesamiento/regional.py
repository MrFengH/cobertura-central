from pathlib import Path
from datetime import date,timedelta
from concurrent.futures import ThreadPoolExecutor
import io, json, math, os, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from osgeo import gdal,ogr,osr

gdal.UseExceptions()
ROOT = Path(os.environ.get('COBERTURA_WORKDIR', Path(__file__).parent / 'trabajo')).resolve()
DIR=ROOT/'tiles';DIR.mkdir(exist_ok=True)
Z=12
START='2026-02-01'
END='2026-04-30'
VERSION='v20261210'
FOREST=30
NAMES={
 'Veraguas':'Santa Fé|San Francisco|La Mesa|Santiago|Atalaya|Calobre|Soná|Río de Jesús|Las Palmas|Cañazas|Mariato|Montijo'.split('|'),
 'Coclé':'Aguadulce|Antón|La Pintada|Natá|Olá|Penonomé'.split('|'),
 'Herrera':'Chitré|Parita|Pesé|Los Pozos|Ocú|Las Minas|Santa María'.split('|'),
 'Los Santos':'Pedasí|Pocrí|Tonosí|Las Tablas|Guararé|Macaracas|Los Santos'.split('|')
}
SRC='https://tiles.globalforestwatch.org/gfw_integrated_dist_alerts'
ORIGIN='Global Forest Watch · Integrated Disturbance Alerts · '+VERSION
RGBS={(237,164,194):2,(220,102,153):3,(201,42,109):4}
SPHERE=6378137
HALF=math.pi*SPHERE
DIM=2*HALF/2**Z
PIX=DIM/256
WGS=osr.SpatialReference();WGS.ImportFromEPSG(4326);WGS.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
WEB=osr.SpatialReference();WEB.ImportFromEPSG(3857);WEB.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
TO_WEB=osr.CoordinateTransformation(WGS,WEB)
BOUNDS=json.loads((ROOT/'adm2.json').read_text())
DIST=[]
for province, districts in NAMES.items():
 for name in districts:
  feature=next(f for f in BOUNDS['features'] if f['properties']['shapeName']==name)
  source=ogr.CreateGeometryFromJson(json.dumps(feature['geometry']))
  if not source.IsValid(): source=source.MakeValid()
  simple=source.SimplifyPreserveTopology(0.0013)
  proj=source.Clone();proj.Transform(TO_WEB)
  DIST.append({'name':name,'prov':province,'map':json.loads(simple.ExportToJson()),'web':proj})
def rect(left,bottom,right,top):
 ring=ogr.Geometry(ogr.wkbLinearRing)
 for x,y in ((left,bottom),(right,bottom),(right,top),(left,top),(left,bottom)):ring.AddPoint_2D(x,y)
 shape=ogr.Geometry(ogr.wkbPolygon);shape.AddGeometry(ring);return shape
def tile_box(x,y):
 l=-HALF+x*DIM;t=HALF-y*DIM
 return l,t-DIM,l+DIM,t
def tile_url(z,x,y,color):
 params={'start_date':START,'end_date':END,'alert_confidence':'high','tree_cover_density_threshold':FOREST,'render_type':'true_color' if color else 'encoded'}
 return f'{SRC}/{VERSION}/dynamic/{z}/{x}/{y}.png?'+urllib.parse.urlencode(params)
def read_tile(x,y,color):
 path=DIR/f'{Z}_{x}_{y}_{int(color)}.png'
 if path.exists(): return np.array(Image.open(path).convert('RGBA'))
 url=tile_url(Z,x,y,color)
 last=None
 for attempt in range(3):
  try:
   with urllib.request.urlopen(url,timeout=22) as response:b=response.read()
   arr=np.array(Image.open(io.BytesIO(b)).convert('RGBA'))
   assert arr.shape==(256,256,4)
   path.write_bytes(b);return arr
  except Exception as err:
   last=err
   if attempt<2:time.sleep(2+attempt*2)
 raise RuntimeError(f'{x}/{y}: {last}')
def identify_tiles():
 found={}
 for i,d in enumerate(DIST):
  a,b,c,e=d['web'].GetEnvelope()
  for x in range(math.floor((a+HALF)/DIM),math.floor((b+HALF)/DIM)+1):
   for y in range(math.floor((HALF-e)/DIM),math.floor((HALF-c)/DIM)+1):
    if d['web'].Intersects(rect(*tile_box(x,y))):
     found.setdefault((x,y),[]).append(i)
 return found
def wgs_xy(x,y,row,col):
 left,_,_,top=tile_box(x,y)
 mx=left+(col+0.5)*PIX
 my=top-(row+0.5)*PIX
 return math.degrees(mx/SPHERE),math.degrees(math.atan(math.sinh(my/SPHERE)))
def areas(item):
 (x,y),neighbors=item
 rgba=read_tile(x,y,True)
 mask=rgba[:,:,3]==255
 if not mask.any(): return []
 raster=gdal.GetDriverByName('MEM').Create('',256,256,1,gdal.GDT_Byte)
 left,_,_,top=tile_box(x,y)
 raster.SetGeoTransform((left,PIX,0,top,0,-PIX))
 raster.SetProjection(WEB.ExportToWkt())
 vector=ogr.GetDriverByName('Memory').CreateDataSource('')
 layer=vector.CreateLayer('districts',WEB,geom_type=ogr.wkbUnknown)
 layer.CreateField(ogr.FieldDefn('number',ogr.OFTInteger))
 for i in neighbors:
  f=ogr.Feature(layer.GetLayerDefn())
  f.SetGeometry(DIST[i]['web'])
  f.SetField('number',i+1);layer.CreateFeature(f)
 gdal.RasterizeLayer(raster,[1],layer,options=['ATTRIBUTE=number'])
 assigned=raster.ReadAsArray()
 rows,cols=np.where(mask&(assigned>0))
 records=[]
 for row,col in zip(rows,cols):
  rgb=tuple(rgba[row,col,:3])
  level=RGBS.get(rgb)
  if level not in (3,4):continue
  lon,lat=wgs_xy(x,y,int(row),int(col))
  area=PIX**2*math.cos(math.radians(lat))**2/10000
  records.append((int(assigned[row,col])-1,int(row),int(col),level,lon,lat,area,x,y))
 return records
def main():
 targets=identify_tiles()
 print('Querying',len(targets),'tiles',flush=True)
 records=[];errors=[]
 with ThreadPoolExecutor(max_workers=12) as pool:
  work={pool.submit(areas,item):item[0] for item in targets.items()}
  from concurrent.futures import as_completed
  for i,task in enumerate(as_completed(work),1):
   try:records.extend(task.result())
   except Exception as err:errors.append(str(err))
   if i%30==0:print(i,'complete;',len(records),'cells;',len(errors),'errors',flush=True)
 print('Complete',len(targets),'tiles',len(records),'cells',errors,flush=True)
 if errors:raise RuntimeError('Coverage incomplete')
 records.sort()
 (ROOT/'records.json').write_text(json.dumps(records,separators=(',',':')))
 for province in NAMES:
  n=sum(DIST[r[0]]['prov']==province for r in records)
  print(province,n,flush=True)
if __name__=='__main__':main()
