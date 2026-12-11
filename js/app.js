// Armazón: carga, barra superior, centro de notificaciones, modo (actual / piloto), tema y rutas.
import { D, cargar, items, modo, pref, estadoFuente, bandejaDe, fechaHora, num, esc, hace, marcarSyncVista, alCambiar } from './datos.js';
import monitoreo from './vistas/monitoreo.js';
import alertas from './vistas/alertas.js';
import verificacion from './vistas/verificacion.js';
import seguimiento from './vistas/seguimiento.js';
import analisis from './vistas/analisis.js';

const VISTAS = { monitoreo, alertas, verificacion, seguimiento, analisis };
const $ = s => document.querySelector(s);
const salida = $('#vista');
let actual = null;

function aviso(texto) {
  const t = $('#aviso');
  t.textContent = texto;
  t.classList.add('ver');
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => t.classList.remove('ver'), 2600);
}
window.ccAviso = aviso;

function ruta() {
  const [, vista = 'monitoreo', id = null] = (location.hash || '#/monitoreo').split('/');
  return { vista: VISTAS[vista] ? vista : 'monitoreo', id: id && decodeURIComponent(id) };
}

function render() {
  const { vista, id } = ruta();
  document.querySelectorAll('.nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === vista));
  document.body.dataset.vista = vista;
  if (actual?.nombre !== vista) {
    actual?.salir?.();
    salida.classList.remove('entra');
    void salida.offsetWidth;
    salida.classList.add('entra');
    actual = { nombre: vista, ...VISTAS[vista] };
    actual.montar(salida, id);
  } else {
    actual.ir?.(id);
  }
  barra();
}

function barra() {
  const f = estadoFuente();
  const p = modo() === 'piloto';
  $('#estado').className = 'estado n-' + (p ? 'piloto' : f.nivel);
  $('#estado-texto').textContent = p ? 'Piloto histórico · feb–abr 2026' : f.texto;
  $('#estado').title = p ? 'Datos congelados del piloto. No se actualizan.' : f.detalle;
  const nuevas = p ? 0 : items().filter(i => bandejaDe(i) === 'nueva').length;
  const b = $('#n-nuevas');
  b.textContent = nuevas;
  b.hidden = !nuevas;
  document.querySelectorAll('[data-modo]').forEach(x => x.setAttribute('aria-pressed', x.dataset.modo === modo()));
  notificaciones();
}

// ---------- centro de notificaciones ----------
function entradas() {
  const lista = [];
  const vistoAntes = D.syncVistaAntes;
  const nuevasDesdeVisita = D.actual.filter(i => i.origen === 'nueva' && (!vistoAntes || i.primeraSync > vistoAntes));
  if (nuevasDesdeVisita.length) {
    const altas = nuevasDesdeVisita.filter(i => i.prioridad >= 60).length;
    lista.push({ tipo: 'nuevas', t: D.sinc.ultima_exitosa?.fin, titulo: `${nuevasDesdeVisita.length} eventos nuevos desde tu última visita`, texto: `${altas} con prioridad alta`, enlace: '#/alertas' });
  }
  for (const h of D.historial.slice(0, 12)) {
    if (h.estado === 'fallida') lista.push({ tipo: 'error', t: h.fin, titulo: 'Sincronización fallida', texto: `${h.error || ''} Se conserva la última base válida.` });
    else if (h.estado === 'sin_cambios') lista.push({ tipo: 'info', t: h.fin, titulo: 'Sin versión nueva de GFW', texto: h.mensaje || '' });
    else if (h.estado === 'exitosa') lista.push({
      tipo: h.eventos_nuevos ? 'nuevas' : 'ok', t: h.fin,
      titulo: h.tipo === 'carga_inicial' ? 'Carga histórica inicial' : `${num(h.eventos_nuevos)} eventos nuevos`,
      texto: h.tipo === 'carga_inicial'
        ? `${num(h.detecciones_totales)} detecciones del ${h.ventana.desde} al ${h.ventana.hasta}, agrupadas en ${num(h.eventos_totales)} posibles eventos. No se marcan como nuevas.`
        : `${num(h.nuevas)} detecciones nuevas, ${num(h.actualizadas)} con confianza actualizada · GFW ${h.version_fuente}`,
    });
  }
  return lista;
}

function notificaciones() {
  const lista = entradas();
  const ultima = pref('ultimaLecturaNotif');
  const sinLeer = lista.filter(e => e.t && (!ultima || e.t > ultima)).length;
  const n = $('#n-notif');
  n.textContent = sinLeer;
  n.hidden = !sinLeer;
  $('#notif-lista').innerHTML = lista.length ? lista.map(e => `<li class="n-${e.tipo}${e.t && (!ultima || e.t > ultima) ? ' sin-leer' : ''}">
      <i aria-hidden="true"></i><div><strong>${esc(e.titulo)}</strong><p>${esc(e.texto)}</p><small>${e.t ? fechaHora(e.t) + ' · ' + hace(e.t) : ''}</small>
      ${e.enlace ? `<a href="${e.enlace}">Abrir la bandeja</a>` : ''}</div></li>`).join('')
    : '<li class="n-info"><div><strong>Sin notificaciones</strong><p>Aquí aparecerán las sincronizaciones, los eventos nuevos y los fallos.</p></div></li>';
}

function popover(boton, panel) {
  boton.addEventListener('click', e => {
    e.stopPropagation();
    const abrir = panel.hidden;
    document.querySelectorAll('.popover').forEach(p => { p.hidden = true; });
    document.querySelectorAll('[aria-expanded]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    panel.hidden = !abrir;
    boton.setAttribute('aria-expanded', String(abrir));
    if (abrir && panel.id === 'notif') { pref('ultimaLecturaNotif', new Date().toISOString()); setTimeout(notificaciones, 1200); }
  });
}

function tema(t) {
  document.documentElement.dataset.tema = t;
  $('#tema').setAttribute('aria-label', t === 'oscuro' ? 'Usar tema claro' : 'Usar tema oscuro');
  $('#tema').setAttribute('aria-pressed', String(t === 'oscuro'));
}

async function iniciar() {
  tema(pref('tema') || 'claro');
  $('#tema').addEventListener('click', () => { const t = document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro'; pref('tema', t); tema(t); });
  popover($('#btn-notif'), $('#notif'));
  popover($('#estado'), $('#estado-panel'));
  document.addEventListener('click', e => { if (!e.target.closest('.popover')) document.querySelectorAll('.popover').forEach(p => { p.hidden = true; }); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.popover').forEach(p => { p.hidden = true; }); });
  document.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.modo === modo()) return;
    pref('modo', b.dataset.modo);
    actual?.salir?.();
    actual = null;
    render();
    aviso(b.dataset.modo === 'piloto' ? 'Modo piloto histórico: datos congelados de feb–abr 2026' : 'Monitoreo actual');
  }));
  try {
    await cargar();
  } catch (e) {
    salida.innerHTML = `<div class="vacio"><strong>No se pudieron cargar los datos.</strong><p>${esc(e.message)}. Si abriste el archivo directamente desde el disco, sírvelo con un servidor local (ver README).</p></div>`;
    return;
  }
  const s = D.sinc;
  $('#estado-panel').innerHTML = `<h3>Estado de la fuente</h3><dl>
    <dt>Fuente</dt><dd>${esc(s.fuente?.nombre || '—')}</dd>
    <dt>Versión</dt><dd class="mono">${esc(s.ultima_exitosa?.version_fuente || '—')}</dd>
    <dt>Última sincronización exitosa</dt><dd>${fechaHora(s.ultima_exitosa?.fin)}</dd>
    <dt>Último intento</dt><dd>${fechaHora(s.ultimo_intento?.fin)} · ${esc(s.ultimo_intento?.estado || '—')}</dd>
    <dt>Detección más reciente</dt><dd>${esc(s.ultima_exitosa?.deteccion_mas_reciente || '—')}</dd>
    <dt>Ventana leída</dt><dd>${esc(s.ultima_exitosa?.ventana?.desde || '')} → ${esc(s.ultima_exitosa?.ventana?.hasta || '')}</dd></dl>
    <p>GFW publica las detecciones con unos días de retraso respecto a la fecha de la imagen. La sincronización corre cada día a las 06:00 (hora de Panamá) con GitHub Actions.</p>
    <a href="#/analisis">Historial de sincronizaciones</a>`;
  window.addEventListener('hashchange', render);
  alCambiar(() => barra());
  render();
  marcarSyncVista();
}
iniciar();
