from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from io import BytesIO
import urllib.parse,urllib.request,json
from regional import ROOT, SRC, VERSION, FOREST, RGBS
items=json.loads((ROOT/'cases.json').read_text())
def check(item):
 z,x,y,row,col=item['tile']
 params={'start_date':item['date'],'end_date':item['date'],'alert_confidence':'high','tree_cover_density_threshold':FOREST,'render_type':'true_color'}
 url=f'{SRC}/{VERSION}/dynamic/{z}/{x}/{y}.png?'+urllib.parse.urlencode(params)
 with urllib.request.urlopen(url,timeout=20) as r:
  pix=Image.open(BytesIO(r.read())).convert('RGBA').getpixel((col,row))
 result=(pix[3]==255 and RGBS.get(pix[:3])==item['level'])
 print(item['id'],item['date'],pix,result,flush=True)
 return result
with ThreadPoolExecutor(max_workers=8) as pool:assert all(list(pool.map(check,items)))
