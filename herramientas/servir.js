// Servidor estático mínimo para revisar las propuestas en local: node propuestas/servir.js
const http=require('http'),fs=require('fs'),path=require('path');
const raiz=path.resolve(__dirname,'..'),tipos={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.geojson':'application/json'};
http.createServer((q,r)=>{
  let f=path.join(raiz,decodeURIComponent(new URL(q.url,'http://x').pathname));if(f.endsWith(path.sep))f+='index.html';
  if(!f.startsWith(raiz))return r.writeHead(403).end();
  fs.readFile(f,(e,b)=>e?r.writeHead(404).end('no encontrado'):r.writeHead(200,{'content-type':tipos[path.extname(f)]||'application/octet-stream'}).end(b));
}).listen(process.env.PORT||8642,'127.0.0.1');
