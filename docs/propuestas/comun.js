// Lógica compartida por las tres propuestas: solo datos reales del piloto (window.CC) y del caso RC-P06.
'use strict';
const D = window.CC;
const NIVEL = {2:'Nominal',3:'Alta',4:'Máxima'};
const fmtHa = new Intl.NumberFormat('es-PA',{maximumFractionDigits:0});
const fmtFecha = new Intl.DateTimeFormat('es-PA',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const fecha = v => fmtFecha.format(new Date(v+'T00:00:00Z'));
const haDistrito = new Map(D.distritos.map(d=>[d.district,d.area]));
const maxHa = Math.max(...D.distritos.map(d=>d.area));

// Prioridad operativa provisional (0–100). Criterios explícitos:
//  60 % confianza satelital (nominal 0, alta 0,5, máxima 1)
//  40 % presión del distrito: raíz de ha con alerta del distrito / máximo regional
// Pendiente: tamaño del grupo de detecciones y cercanía a áreas protegidas (WDPA).
function prioridad(a){
  const conf=(a.level-2)/2, presion=Math.sqrt((haDistrito.get(a.district)||0)/maxHa);
  return Math.round(100*(.6*conf+.4*presion));
}
const banda = p => p>=60?'Alta':p>=35?'Media':'Baja';

// Las 58 alertas revisadas: 8 casos dirigidos del piloto + 50 de la muestra aleatoria.
const ALERTAS = [...D.piloto.map(r=>({...r,origen:'Piloto dirigido'})),...D.muestra.map(r=>({...r,origen:'Muestra aleatoria'}))]
  .map(r=>({...r,...r.alert,caso:r.id,prioridad:prioridad(r.alert)}))
  .sort((a,b)=>b.prioridad-a.prioridad||b.date.localeCompare(a.date));

// Proyección equirectangular corregida por latitud para la región (≈ 8° N).
const BBOX={w:-82.08,e:-79.88,s:7.0,n:9.19};
const K=Math.cos(8*Math.PI/180);
function proyector(ancho,alto,margen=12){
  const sx=(ancho-2*margen)/((BBOX.e-BBOX.w)*K), sy=(alto-2*margen)/(BBOX.n-BBOX.s), s=Math.min(sx,sy);
  const ox=(ancho-(BBOX.e-BBOX.w)*K*s)/2, oy=(alto-(BBOX.n-BBOX.s)*s)/2;
  return {x:lon=>ox+(lon-BBOX.w)*K*s, y:lat=>oy+(BBOX.n-lat)*s};
}
function rutaGeometria(g,p){
  const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  return polys.map(poly=>poly.map(ring=>ring.map(([lon,lat],i)=>(i?'L':'M')+p.x(lon).toFixed(1)+' '+p.y(lat).toFixed(1)).join('')+'Z').join('')).join('');
}
// Dibuja el mapa en un <svg>. opciones: colorDistrito(d), colorPunto(a), radio(a), alSeleccionar(a)
function dibujarMapa(svg,op){
  const r=svg.getBoundingClientRect(), W=Math.max(r.width,300), H=Math.max(r.height,240);
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const p=proyector(W,H,op.margen??16), ns='http://www.w3.org/2000/svg';
  svg.replaceChildren();
  const g=document.createElementNS(ns,'g');
  for(const d of D.distritos){
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',rutaGeometria(d.geometry,p));
    path.setAttribute('class','distrito');
    if(op.colorDistrito)path.style.fill=op.colorDistrito(d);
    const t=document.createElementNS(ns,'title');t.textContent=`${d.district}, ${d.province}: ${fmtHa.format(d.area)} ha con alerta (feb–abr 2026)`;
    path.append(t);g.append(path);
  }
  svg.append(g);
  for(const a of [...ALERTAS].reverse()){
    const c=document.createElementNS(ns,'circle');
    c.setAttribute('cx',p.x(a.lon));c.setAttribute('cy',p.y(a.lat));
    c.setAttribute('r',op.radio?op.radio(a):4);
    c.setAttribute('class','punto n'+a.level+(op.activo===a.caso?' activo':''));
    c.setAttribute('tabindex','0');c.setAttribute('role','button');
    c.setAttribute('aria-label',`${a.caso}: ${a.district}, ${fecha(a.date)}, confianza ${NIVEL[a.level]}`);
    if(op.colorPunto)c.style.fill=op.colorPunto(a);
    const t=document.createElementNS(ns,'title');t.textContent=`${a.caso} · ${a.district} · ${fecha(a.date)} · confianza ${NIVEL[a.level]} · prioridad ${a.prioridad}`;
    c.append(t);
    if(op.alSeleccionar){c.addEventListener('click',()=>op.alSeleccionar(a));c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();op.alSeleccionar(a);}});}
    svg.append(c);
  }
  return p;
}
// Comparador antes/después con deslizador accesible (teclado y puntero).
function comparador(el){
  const v=window.RCP06;
  el.innerHTML=`<img src="${v.before.image}" alt="Sentinel-2 del ${fecha(v.before.date)}, antes de la alerta">
  <div class="despues"><img src="${v.after.image}" alt="Sentinel-2 del ${fecha(v.after.date)}, después de la alerta"></div>
  <span class="etq izq">Antes · ${fecha(v.before.date)}</span><span class="etq der">Después · ${fecha(v.after.date)}</span>
  <input type="range" min="0" max="100" value="50" aria-label="Deslizar para comparar antes y después">`;
  const rango=el.querySelector('input'),des=el.querySelector('.despues');
  const set=()=>{des.style.clipPath=`inset(0 0 0 ${rango.value}%)`;el.style.setProperty('--corte',rango.value+'%');};
  rango.addEventListener('input',set);set();
}
const ESCENAS = () => window.RCP06;
