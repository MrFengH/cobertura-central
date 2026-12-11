// Centro de alertas: bandeja operativa (nuevas, pendientes, revisadas, descartadas).
import { D, items, modo, banda, bandejaDe, moverA, verificacionDe, abrirCaso, caso, esc, fecha, fechaCorta, num, NIVEL, normalizar, estadoItem, fechaHora } from '../datos.js';
import { crearMapa, colorItem } from '../mapa.js';
import { ejes, comparador, activarComparadores, fechas, desglosePrioridad, etiquetaBandeja, vacio } from '../componentes.js';

const BANDEJAS = [['nueva', 'Nuevas'], ['pendiente', 'Pendientes'], ['revisada', 'Revisadas'], ['descartada', 'Descartadas']];
const ORDEN = { prioridad: (a, b) => (b.prioridad ?? -1) - (a.prioridad ?? -1) || b.fecha.localeCompare(a.fecha),
  fecha: (a, b) => b.fechaUltima.localeCompare(a.fechaUltima), superficie: (a, b) => (b.ha ?? 0) - (a.ha ?? 0) };
let raiz, ac, mini, sel = null, bandeja = null, orden = 'prioridad', prov = '', confMin = 2, soloAP = false, texto = '', limite = 200;

const enBandeja = b => items().filter(i => bandejaDe(i) === b);

function filtrada() {
  const q = normalizar(texto);
  return enBandeja(bandeja).filter(i => (!prov || i.provincia === prov) && i.confianza >= confMin
    && (!soloAP || (i.ap && i.ap.distancia_m <= 5000)) && (!q || normalizar(`${i.id} ${i.distrito}`).includes(q))).sort(ORDEN[orden]);
}

function pintarBandejas() {
  raiz.querySelector('#bandejas').innerHTML = BANDEJAS.map(([k, n]) => `<button type="button" class="bandeja" data-bandeja="${k}" aria-current="${k === bandeja}">
    <span>${n}</span><span class="cuenta-b">${num(enBandeja(k).length)}</span></button>`).join('');
}

function pintarLista() {
  const l = filtrada();
  raiz.querySelector('#lista-titulo').textContent = BANDEJAS.find(b => b[0] === bandeja)[1];
  raiz.querySelector('#lista-n').textContent = `${num(l.length)} ${l.length === 1 ? 'evento' : 'eventos'}`;
  const cont = raiz.querySelector('#filas');
  if (!l.length) {
    cont.innerHTML = bandeja === 'nueva'
      ? vacio('Sin alertas nuevas', modo() === 'piloto' ? 'El piloto es un corte cerrado: no recibe alertas nuevas.'
        : `Aquí llegan los posibles eventos que aparecen entre una sincronización y la siguiente. La carga inicial (${num(D.actual.length)} eventos del ${fecha(D.resumen?.desde)} en adelante) está en Pendientes.`)
      : vacio('Bandeja vacía', 'No hay eventos en este estado con los filtros actuales.');
    return [];
  }
  cont.innerHTML = l.slice(0, limite).map(i => {
    const b = banda(i.prioridad), v = verificacionDe(i);
    return `<button type="button" class="fila${i.id === sel ? ' activa' : ''}" data-id="${i.id}" aria-current="${i.id === sel}">
      <span class="fila-p ${colorItem(i)}">${b ? i.prioridad : '—'}</span>
      <span class="fila-t">${esc(i.distrito)}, ${esc(i.provincia)}${i.ap?.distancia_m === 0 ? '<i class="marca-ap" title="Dentro de un área protegida">AP</i>' : ''}</span>
      <span class="fila-s mono">${esc(i.id)}</span>
      <span class="fila-d">${i.ha != null ? num(i.ha, 1) + ' ha · ' : ''}<i class="conf c${i.confianza}"></i>${NIVEL[i.confianza]}${v ? ' · ' + esc(v.resultado) : ''}</span>
      <span class="fila-f">${fechaCorta(i.fecha)}</span>
    </button>`;
  }).join('') + (l.length > limite ? `<button type="button" class="mas" data-mas>Mostrar ${Math.min(200, l.length - limite)} más de ${num(l.length - limite)}</button>` : '');
  return l;
}

function pintarDetalle() {
  const d = raiz.querySelector('#detalle');
  const i = D.porId.get(sel);
  mini?.mapa.remove();
  mini = null;
  if (!i) { d.innerHTML = vacio('Ningún evento seleccionado', 'Elige un evento de la lista. Atajos: ↑ ↓ para moverte, R revisada, D descartar, V verificar.'); return; }
  const b = bandejaDe(i), c = caso(i.id) || D.casosGH[i.id];
  const hist = estadoItem(i.id).historial || [];
  d.innerHTML = `<header class="det-cab">
      <button type="button" class="volver" data-volver>← Volver a la bandeja</button>
      <span class="mono tenue">${esc(i.id)}</span>
      <h2>${esc(i.distrito)}, ${esc(i.provincia)}</h2>
      <div class="chips">${etiquetaBandeja(i)}</div>
      <div class="acciones">
        ${b !== 'revisada' ? '<button type="button" class="btn prim" data-mover="revisada" aria-keyshortcuts="R">Marcar revisada</button>' : ''}
        ${b !== 'descartada' ? '<button type="button" class="btn" data-mover="descartada" aria-keyshortcuts="D">Descartar</button>' : ''}
        ${b === 'revisada' || b === 'descartada' ? '<button type="button" class="btn" data-mover="pendiente">Devolver a pendientes</button>' : ''}
        <a class="btn" href="#/verificacion/${i.id}" aria-keyshortcuts="V">Verificar</a>
        ${c ? `<a class="btn" href="#/seguimiento/${i.id}">Ver caso</a>` : '<button type="button" class="btn" data-caso>Abrir caso</button>'}
      </div>
    </header>
    ${ejes(i)}
    <div class="det-grid">
      ${comparador(i)}
      <div class="mini" id="mini" role="img" aria-label="Ubicación del evento"></div>
      <div>${i.ha != null ? `<p class="dato-clave"><b>${num(i.ha, 1)} ha</b> con alerta · ${i.celdas} celdas${i.confianzas ? ` (${['2', '3', '4'].map(k => `${i.confianzas[k]} ${NIVEL[k].toLowerCase()}`).join(', ')})` : ''}</p>` : ''}
        ${fechas(i)}</div>
      ${i.componentes ? `<details class="desplegable"><summary>Desglose de la prioridad operativa</summary>${desglosePrioridad(i)}</details>` : ''}
      ${hist.length ? `<div class="historial"><h3>Historial en este navegador</h3><ol>${hist.slice(0, 6).map(h => `<li><time>${fechaHora(h.t)}</time>${esc(h.accion)}</li>`).join('')}</ol></div>` : ''}
    </div>`;
  activarComparadores(d);
  mini = crearMapa(d.querySelector('#mini'), { compacto: true });
  if (mini) { mini.pintar([i], i.id); mini.mapa.setView([i.lat, i.lon], 14); }
}

function seleccionar(id, foco = false) {
  sel = id;
  history.replaceState(null, '', `#/alertas/${id}`);
  raiz.querySelectorAll('.fila').forEach(f => { const a = f.dataset.id === id; f.classList.toggle('activa', a); f.setAttribute('aria-current', a); if (a && foco) f.focus(); });
  raiz.querySelector('.fila.activa')?.scrollIntoView({ block: 'nearest' });
  raiz.classList.add('con-detalle');
  pintarDetalle();
}

function mover(destino) {
  const i = D.porId.get(sel);
  if (!i) return;
  const fila = raiz.querySelector(`.fila[data-id="${sel}"]`);
  const l = filtrada(), pos = l.findIndex(x => x.id === sel);
  moverA(i.id, destino);
  window.ccAviso(`${i.id} → ${BANDEJAS.find(b => b[0] === destino)[1].toLowerCase()}`);
  const siguiente = (l[pos + 1] || l[pos - 1])?.id;
  const fin = () => { pintarBandejas(); pintarLista(); if (siguiente) seleccionar(siguiente, true); else { sel = null; pintarDetalle(); } };
  if (fila && !matchMedia('(prefers-reduced-motion: reduce)').matches) { fila.classList.add('sale'); setTimeout(fin, 180); } else fin();
}

export default {
  montar(el, id) {
    raiz = el;
    ac = new AbortController();
    const it = id && D.porId.get(id);
    bandeja = it ? bandejaDe(it) : (enBandeja('nueva').length ? 'nueva' : 'pendiente');
    sel = it ? id : null;
    const provs = [...new Set(items().map(i => i.provincia))].sort();
    el.innerHTML = `<section class="alertas" aria-label="Centro de alertas">
      <aside class="bandejas"><h1>Alertas</h1><nav id="bandejas" aria-label="Bandejas"></nav>
        <p class="nota-b">${modo() === 'piloto' ? 'Piloto: las bandejas reflejan el resultado de la revisión de 2026.' : 'El estado de revisión se guarda en este navegador. Para compartirlo, abre un caso.'}</p></aside>
      <div class="lista">
        <div class="lista-cab"><h2 id="lista-titulo"></h2><span class="tenue" id="lista-n"></span></div>
        <div class="lista-filtros">
          <input type="search" id="q" placeholder="Distrito o ID" aria-label="Buscar" value="${esc(texto)}">
          <select id="prov" aria-label="Provincia"><option value="">Todas las provincias</option>${provs.map(p => `<option${p === prov ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>
          <select id="conf" aria-label="Confianza satelital mínima"><option value="2">Toda confianza</option><option value="3"${confMin === 3 ? ' selected' : ''}>Alta o máxima</option><option value="4"${confMin === 4 ? ' selected' : ''}>Solo máxima</option></select>
          <label class="check"><input type="checkbox" id="ap"${soloAP ? ' checked' : ''}> A ≤ 5 km de un área protegida</label>
          <select id="orden" aria-label="Ordenar por"><option value="prioridad">Prioridad</option><option value="fecha"${orden === 'fecha' ? ' selected' : ''}>Más recientes</option><option value="superficie"${orden === 'superficie' ? ' selected' : ''}>Superficie</option></select>
        </div>
        <div class="filas" id="filas" role="listbox" aria-label="Eventos"></div>
      </div>
      <section class="detalle" id="detalle" aria-live="polite"></section>
    </section>`;
    const on = (sel_, ev, fn) => el.querySelector(sel_).addEventListener(ev, fn, { signal: ac.signal });
    const rehacer = () => { limite = 200; pintarLista(); };
    on('#q', 'input', e => { texto = e.target.value; rehacer(); });
    on('#prov', 'change', e => { prov = e.target.value; rehacer(); });
    on('#conf', 'change', e => { confMin = +e.target.value; rehacer(); });
    on('#ap', 'change', e => { soloAP = e.target.checked; rehacer(); });
    on('#orden', 'change', e => { orden = e.target.value; rehacer(); });
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-bandeja]'); if (b) { bandeja = b.dataset.bandeja; sel = null; limite = 200; pintarBandejas(); const l = pintarLista(); if (l[0] && matchMedia('(min-width: 1100px)').matches) seleccionar(l[0].id); else pintarDetalle(); }
      const f = e.target.closest('.fila'); if (f) seleccionar(f.dataset.id);
      const m = e.target.closest('[data-mover]'); if (m) mover(m.dataset.mover);
      if (e.target.closest('[data-mas]')) { limite += 200; pintarLista(); }
      if (e.target.closest('[data-caso]')) { const i = D.porId.get(sel); const c = abrirCaso(i); window.ccAviso(`${c.numero} abierto`); location.hash = `#/seguimiento/${i.id}`; }
      if (e.target.closest('[data-volver]')) raiz.classList.remove('con-detalle');
    }, { signal: ac.signal });
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
        const l = filtrada(), p = l.findIndex(x => x.id === sel), n = l[Math.max(0, Math.min(l.length - 1, p + (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1)))];
        if (n) { e.preventDefault(); seleccionar(n.id, true); }
      }
      if (!sel) return;
      if (e.key === 'r') mover('revisada');
      if (e.key === 'd') mover('descartada');
      if (e.key === 'v') location.hash = `#/verificacion/${sel}`;
    }, { signal: ac.signal });
    pintarBandejas();
    const l = pintarLista();
    if (!sel && l[0] && matchMedia('(min-width: 1100px)').matches) sel = l[0].id;
    if (sel) seleccionar(sel); else pintarDetalle();
  },
  ir(id) { if (id && id !== sel && D.porId.has(id)) { const b = bandejaDe(D.porId.get(id)); if (b !== bandeja) { bandeja = b; pintarBandejas(); pintarLista(); } seleccionar(id); } },
  salir() { ac?.abort(); mini?.mapa.remove(); mini = null; },
};
