// Centro de monitoreo: el mapa manda; a la izquierda la cola por prioridad, a la derecha la ficha de la selección.
import { D, items, modo, banda, bandejaDe, verificacionDe, esc, fecha, fechaCorta, num, NIVEL, normalizar } from '../datos.js';
import { crearMapa, leyendaHTML, colorItem } from '../mapa.js';
import { ejes, comparador, activarComparadores, fechas, desglosePrioridad, etiquetaBandeja, graficoSemanas, leyendaConfianza, vacio } from '../componentes.js';

let raiz, mapa, ac, sel = null, filtro = 'atender', bandaF = '', texto = '', limite = 150;

const FILTROS = [['atender', 'Por atender'], ['nueva', 'Nuevas'], ['todas', 'Todas']];

function lista() {
  const q = normalizar(texto);
  return items().filter(i => {
    const b = bandejaDe(i);
    if (filtro === 'nueva' && b !== 'nueva') return false;
    if (filtro === 'atender' && !(b === 'nueva' || b === 'pendiente')) return false;
    if (bandaF && (i.prioridad == null || banda(i.prioridad)[0] !== bandaF)) return false;
    return !q || normalizar(`${i.id} ${i.distrito} ${i.provincia}`).includes(q);
  }).sort((a, b) => (b.prioridad ?? -1) - (a.prioridad ?? -1) || b.fecha.localeCompare(a.fecha));
}

function fila(i) {
  const b = banda(i.prioridad);
  const v = verificacionDe(i);
  return `<li><button type="button" class="cola-fila${i.id === sel ? ' activa' : ''}" data-id="${i.id}" aria-current="${i.id === sel}">
    <span class="cola-p ${colorItem(i)}" title="${b ? 'Prioridad operativa' : 'Verificación: ' + esc(v?.resultado || 'sin verificar')}">${b ? i.prioridad : ({ 'Cambio visible': 'Cambio', 'Sin cambio visible': 'Sin', 'No evaluable': 'N/E' }[v?.resultado] || '—')}</span>
    <span class="cola-t">${esc(i.distrito)}<small>${esc(i.provincia)}</small></span>
    <span class="cola-m">${i.ha != null ? num(i.ha, 1) + ' ha' : NIVEL[i.confianza]}<small>${fechaCorta(i.fecha)}</small></span>
    ${bandejaDe(i) === 'nueva' ? '<span class="punto-nuevo" title="Nueva en la última sincronización"></span>' : ''}
  </button></li>`;
}

function pintarCola() {
  const l = lista();
  raiz.querySelector('#cola-n').textContent = `${num(l.length)} de ${num(items().length)}`;
  raiz.querySelector('#cola-lista').innerHTML = l.length
    ? l.slice(0, limite).map(fila).join('') + (l.length > limite ? `<li><button type="button" class="mas" data-mas>Mostrar ${Math.min(150, l.length - limite)} más</button></li>` : '')
    : `<li>${filtro === 'nueva'
      ? vacio('Sin eventos nuevos', 'La última sincronización no trajo posibles eventos nuevos. La carga inicial no cuenta como nueva.')
      : vacio('Nada que mostrar', 'Ningún evento cumple los filtros.')}</li>`;
  mapa?.pintar(l, sel);
}

function pintarFicha() {
  const f = raiz.querySelector('#ficha');
  const i = D.porId.get(sel);
  if (!i) {
    f.innerHTML = vacio(modo() === 'piloto' ? 'Piloto histórico' : 'Selecciona un evento',
      modo() === 'piloto' ? '58 alertas revisadas del corte feb–abr 2026: 8 casos dirigidos y una muestra aleatoria de 50.' : 'Elige un punto en el mapa o en la cola para ver su evidencia y empezar el seguimiento.');
    return;
  }
  f.innerHTML = `<button type="button" class="icono cerrar-ficha" data-cerrar aria-label="Cerrar la ficha">✕</button><header class="ficha-cab">
      <span class="mono tenue">${esc(i.id)} · ${i.tipo === 'evento' ? 'posible evento de pérdida forestal' : esc(i.origen)}</span>
      <h2>${esc(i.distrito)}, ${esc(i.provincia)}</h2>
      <div class="chips">${etiquetaBandeja(i)}${i.ap?.distancia_m === 0 ? `<span class="chip ap">Dentro de ${esc(i.ap.nombre)}</span>` : ''}</div>
    </header>
    ${ejes(i)}
    ${comparador(i)}
    <div class="ficha-cuerpo">
      ${i.ha != null ? `<p class="dato-clave"><b>${num(i.ha, 1)} ha</b> con alerta en ${i.celdas} celdas de unos 38 m <span class="tenue">· superficie de detección, no deforestación confirmada</span></p>` : ''}
      ${fechas(i)}
      ${i.componentes ? `<details class="desplegable"><summary>Cómo se calculó la prioridad</summary>${desglosePrioridad(i)}</details>` : ''}
    </div>
    <div class="ficha-acc">
      <a class="btn prim" href="#/verificacion/${i.id}">Verificar</a>
      <a class="btn" href="#/seguimiento/${i.id}">Seguimiento</a>
      <button type="button" class="btn" data-zoom>Acercar</button>
    </div>`;
  activarComparadores(f);
}

function seleccionar(id, { volar = true } = {}) {
  sel = id;
  history.replaceState(null, '', `#/monitoreo/${id}`);
  raiz.querySelectorAll('.cola-fila').forEach(b => { const a = b.dataset.id === id; b.classList.toggle('activa', a); b.setAttribute('aria-current', a); });
  raiz.querySelector('.cola-fila.activa')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  mapa?.seleccionar(id, { volar });
  pintarFicha();
  raiz.classList.add('con-ficha');
}

export default {
  montar(el, id) {
    raiz = el;
    ac = new AbortController();
    sel = id && D.porId.has(id) ? id : null;
    const piloto = modo() === 'piloto';
    if (piloto) { filtro = 'todas'; bandaF = ''; } else if (filtro === 'todas' && !id) filtro = 'atender';
    const sync = D.sinc?.ultima_exitosa;
    el.innerHTML = `<section class="monitoreo" aria-label="Centro de monitoreo">
      <aside class="cola" aria-label="Cola de atención">
        <div class="cola-cab">
          <h1>${piloto ? 'Piloto 2026' : 'Cola de atención'}</h1><span class="tenue" id="cola-n"></span>
        </div>
        <div class="cola-filtros">
          <div class="segmento sm" role="group" aria-label="Estado">${FILTROS.map(([k, n]) => `<button type="button" data-f="${k}" aria-pressed="${k === filtro}">${n}</button>`).join('')}</div>
          ${piloto ? '' : `<div class="chips-f" role="group" aria-label="Prioridad">${[['', 'Todas'], ['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']].map(([k, n]) => `<button type="button" data-b="${k}" aria-pressed="${k === bandaF}">${n}</button>`).join('')}</div>`}
          <input type="search" id="buscar" placeholder="Buscar distrito o ID" aria-label="Buscar distrito o identificador" value="${esc(texto)}">
        </div>
        <ol class="cola-lista" id="cola-lista"></ol>
      </aside>
      <div class="lienzo">
        <div id="mapa" class="mapa" role="region" aria-label="Mapa de posibles eventos"></div>
        <div class="leyenda">${leyendaHTML()}</div>
        <div class="ritmo${piloto ? ' corto' : ''}">
          <div class="ritmo-cab"><strong>${piloto ? 'Piloto: corte del 1 feb al 30 abr 2026' : 'Detecciones por semana'}</strong>
            ${piloto ? '<span class="tenue">Datos congelados; no se sincronizan</span>' : `${leyendaConfianza()}<span class="tenue">Última detección publicada: ${fecha(sync?.deteccion_mas_reciente)} · GFW publica con unos días de retraso</span>`}</div>
          ${piloto ? '' : graficoSemanas(D.resumen?.semanas, { alto: 70, ejes: false })}
        </div>
      </div>
      <aside class="ficha" id="ficha" aria-live="polite"></aside>
    </section>`;
    mapa = crearMapa(el.querySelector('#mapa'), { alSeleccionar: it => seleccionar(it.id, { volar: false }) });
    if (piloto && mapa) { mapa.capas.gfw.remove(); mapa.mapa.fitBounds([[7.2, -81.8], [8.95, -80.0]]); }
    el.addEventListener('click', e => {
      const f = e.target.closest('[data-f]'); if (f) { filtro = f.dataset.f; el.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', x === f)); limite = 150; pintarCola(); }
      const b = e.target.closest('[data-b]'); if (b) { bandaF = b.dataset.b; el.querySelectorAll('[data-b]').forEach(x => x.setAttribute('aria-pressed', x === b)); limite = 150; pintarCola(); }
      const r = e.target.closest('.cola-fila'); if (r) seleccionar(r.dataset.id);
      if (e.target.closest('[data-mas]')) { limite += 150; pintarCola(); }
      if (e.target.closest('[data-cerrar]')) raiz.classList.remove('con-ficha');
      if (e.target.closest('[data-zoom]')) { const i = D.porId.get(sel); if (i) mapa?.enfocar(i, 16); }
    }, { signal: ac.signal });
    el.querySelector('#buscar').addEventListener('input', e => { texto = e.target.value; limite = 150; pintarCola(); });
    el.querySelector('#cola-lista').addEventListener('keydown', e => {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const bs = [...el.querySelectorAll('.cola-fila')], i = bs.indexOf(document.activeElement);
      const s = bs[Math.max(0, Math.min(bs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (s) { e.preventDefault(); s.focus(); seleccionar(s.dataset.id); }
    });
    pintarCola();
    if (!sel && !piloto) sel = lista()[0]?.id || null;
    pintarFicha();
    if (id && sel) raiz.classList.add('con-ficha');
    if (sel) setTimeout(() => mapa?.seleccionar(sel, { volar: !!id }), 50);
  },
  ir(id) { if (id && id !== sel && D.porId.has(id)) seleccionar(id); },
  salir() { ac?.abort(); mapa?.mapa.remove(); mapa = null; },
};
