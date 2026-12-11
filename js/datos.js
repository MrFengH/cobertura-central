// Carga de datos publicados por la sincronización, normalización y estado local del usuario.
// Conceptos que se mantienen separados en toda la app:
//   detección satelital (celda de GFW) · posible evento (grupo de detecciones) · confianza satelital (de GFW)
//   prioridad operativa (nuestra fórmula) · resultado de verificación (visual) · caso de seguimiento (gestión)

export const NIVEL = { 2: 'Nominal', 3: 'Alta', 4: 'Máxima' };
export const BANDAS = [['alta', 'Alta', 60], ['media', 'Media', 35], ['baja', 'Baja', 0]];
export const banda = p => p == null ? null : (BANDAS.find(([, , min]) => p >= min) || BANDAS[2]);
export const RESULTADOS = ['Cambio visible', 'Sin cambio visible', 'No evaluable'];
export const ESTADOS_CASO = ['Abierto', 'En revisión', 'En seguimiento', 'Remitido', 'Cerrado'];
export const DECISIONES = ['Sin decisión', 'Continuar monitoreo', 'Coordinar evaluación de campo', 'Remitir a la autoridad competente', 'Cerrar sin acción'];

const fFecha = new Intl.DateTimeFormat('es-PA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fCorta = new Intl.DateTimeFormat('es-PA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fHora = new Intl.DateTimeFormat('es-PA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Panama' });
export const fecha = v => v ? fFecha.format(new Date(v.length <= 10 ? v + 'T00:00:00Z' : v)) : '—';
export const fechaCorta = v => v ? fCorta.format(new Date(v + 'T00:00:00Z')) : '—';
export const fechaHora = v => v ? fHora.format(new Date(v)) : '—';
export const num = (v, d = 0) => v == null ? '—' : new Intl.NumberFormat('es-PA', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
export const coord = (lat, lon) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
export const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const hace = iso => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 6e4);
  if (m < 60) return `hace ${m} min`;
  if (m < 60 * 48) return `hace ${Math.round(m / 60)} h`;
  return `hace ${Math.round(m / 1440)} días`;
};

async function json(ruta, opcional = false) {
  try {
    const r = await fetch(ruta, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${ruta}: HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    if (opcional) return null;
    throw e;
  }
}

// ---------- normalización ----------
function deEvento(e) {
  return {
    id: e.id, tipo: 'evento', lon: e.lon, lat: e.lat, distrito: e.distrito, provincia: e.provincia,
    fecha: e.fecha_inicio, fechaUltima: e.fecha_ultima, confianza: e.confianza_max, confianzas: e.confianzas,
    ha: e.ha, celdas: e.celdas, prioridad: e.prioridad, componentes: e.componentes, ap: e.area_protegida,
    origen: e.origen, primeraSync: e.primera_sync, nuevasEnSync: e.detecciones_nuevas, syncCambios: e.ultima_sync_con_cambios,
    bbox: e.bbox,
    evidencia: e.evidencia && {
      antes: e.evidencia.antes, despues: e.evidencia.despues, completa: e.evidencia.completa,
      intentos: e.evidencia.intentos, ultimoIntento: e.evidencia.ultimo_intento, generada: e.evidencia.generada,
      estado: e.evidencia.estado, lados: e.evidencia.lados, error: e.evidencia.error,
    },
    verificacionBase: null,
  };
}

export const parCompleto = i => !!(i?.evidencia?.antes?.imagen && i?.evidencia?.despues?.imagen);
export function estadoEvidencia(i) {
  if (parCompleto(i)) return 'completa';
  if (i.evidencia?.antes?.imagen || i.evidencia?.despues?.imagen) return 'parcial';
  if (i.tipo === 'piloto') return 'sin_escenas_aptas';
  return i.evidencia?.estado || (i.evidencia?.error ? 'error_descarga' :
    i.evidencia?.intentos ? 'sin_escenas_aptas' : 'pendiente');
}

function dePiloto(r, origen) {
  const a = r.alert;
  const lado = x => x && typeof x === 'object' ? { fecha: x.date, escena: x.scene, despejado: x.clear, centro_despejado: x.center_clear, imagen: x.imagen, stac: x.url }
    : x ? { fecha: x } : null;
  const antes = lado(r.before), despues = lado(r.after);
  return {
    id: r.id, tipo: 'piloto', lon: a.lon, lat: a.lat, distrito: a.district, provincia: a.province,
    fecha: a.date, fechaUltima: a.date, confianza: a.level, ha: null, celdas: 1, prioridad: null, componentes: null, ap: null,
    origen, evidencia: (antes || despues) ? { antes, despues, completa: !!(antes?.imagen && despues?.imagen) } : null,
    verificacionBase: { resultado: r.result, nota: r.notes, por: origen === 'Muestra aleatoria' ? 'Revisión visual asistida por IA (Earth Engine), pendiente de confirmar por el equipo' : 'Revisión del piloto (Python + Sentinel-2)' },
    casoBase: r.decision ? { decision: r.decision, proximo: r.next } : null,
  };
}

// ---------- estado local (este navegador) ----------
const CLAVE = 'cobertura-central.v2';
const vacio = () => ({ items: {}, casos: {}, ultimaVisita: null, syncVista: null, tema: null, modo: 'actual' });
let local = (() => { try { return { ...vacio(), ...JSON.parse(localStorage.getItem(CLAVE) || '{}') }; } catch { return vacio(); } })();
const oyentes = new Set();
export const alCambiar = fn => oyentes.add(fn);
export function guardarLocal() {
  try { localStorage.setItem(CLAVE, JSON.stringify(local)); } catch { /* almacenamiento lleno o bloqueado */ }
  oyentes.forEach(fn => fn());
}
export const pref = (k, v) => { if (v === undefined) return local[k]; local[k] = v; guardarLocal(); };

export function estadoItem(id) {
  return local.items[id] || { bandeja: null, verificacion: null, historial: [] };
}
function registrar(id, accion, cambios) {
  const s = local.items[id] = { ...estadoItem(id), ...cambios };
  s.historial = [{ t: new Date().toISOString(), accion }, ...(s.historial || [])].slice(0, 50);
  guardarLocal();
}
export function moverA(id, bandeja) {
  const nombres = { revisada: 'Marcada como revisada', descartada: 'Descartada', pendiente: 'Devuelta a pendientes' };
  registrar(id, nombres[bandeja], { bandeja });
}
export function verificar(id, resultado, nota, fuente, parCargado) {
  fuente = fuente?.trim();
  if (!RESULTADOS.includes(resultado)) throw new Error('Elige un resultado de verificación.');
  if (resultado !== 'No evaluable' && !(parCompleto(D.porId.get(id)) && parCargado) && !fuente) {
    throw new Error('Carga el par Sentinel-2 o documenta una fuente externa para registrar este resultado.');
  }
  registrar(id, `Verificación: ${resultado}`, {
    verificacion: { resultado, nota, ...(fuente ? { fuente } : {}), t: new Date().toISOString() },
    bandeja: estadoItem(id).bandeja || 'revisada',
  });
}

export function caso(id) { return local.casos[id] || null; }
export function todosLosCasos() { return local.casos; }
export function abrirCaso(item, datos = {}) {
  if (local.casos[item.id]) return local.casos[item.id];
  const n = Object.keys(local.casos).length + 1;
  local.casos[item.id] = {
    numero: `CASO-${String(n).padStart(3, '0')}`, item: item.id, creado: new Date().toISOString(),
    estado: 'Abierto', responsable: '', decision: 'Sin decisión', proximo: '', notas: '',
    historial: [{ t: new Date().toISOString(), accion: 'Caso abierto' }], ...datos,
  };
  if (!estadoItem(item.id).bandeja) local.items[item.id] = { ...estadoItem(item.id), bandeja: 'revisada' };
  guardarLocal();
  return local.casos[item.id];
}
export function editarCaso(id, cambios) {
  const c = local.casos[id];
  const cambiados = Object.entries(cambios).filter(([k, v]) => c[k] !== v);
  if (!cambiados.length) return false;
  const etiquetas = { estado: 'Estado', responsable: 'Responsable', decision: 'Decisión', proximo: 'Próximo paso', notas: 'Observaciones' };
  for (const [k, v] of cambiados) c.historial.unshift({ t: new Date().toISOString(), accion: `${etiquetas[k] || k}: ${String(v).slice(0, 80) || '—'}` });
  Object.assign(c, cambios);
  guardarLocal();
  return true;
}
export function exportarLocal() { return JSON.stringify({ exportado: new Date().toISOString(), ...local }, null, 1); }
export function importarLocal(texto) {
  const d = JSON.parse(texto);
  if (!d || typeof d.items !== 'object' || typeof d.casos !== 'object') throw new Error('El archivo no es una exportación de Cobertura Central.');
  local = { ...vacio(), ...d };
  guardarLocal();
}

// ---------- carga ----------
export const D = { listo: false };

export async function cargar() {
  const [sinc, historial, eventos, resumen, distritos, ap, piloto, casosGH] = await Promise.all([
    json('data/sincronizacion.json', true), json('data/historial.json', true), json('data/eventos.json', true),
    json('data/resumen.json', true), json('data/distritos.geojson'), json('data/areas_protegidas.geojson', true),
    json('data/piloto/piloto.json'), json('data/casos.json', true),
  ]);
  Object.assign(D, {
    listo: true, sinc: sinc || {}, historial: historial || [], resumen, distritos, ap, piloto, eventosMeta: eventos,
    casosGH: casosGH?.casos || {},
    actual: (eventos?.eventos || []).map(deEvento),
    pilotoItems: [
      ...piloto.casos_dirigidos.map(r => dePiloto(r, 'Caso dirigido del piloto')),
      ...piloto.muestra_aleatoria.map(r => dePiloto(r, 'Muestra aleatoria')),
    ],
  });
  D.porId = new Map([...D.actual, ...D.pilotoItems].map(i => [i.id, i]));
  // Visitas: lo nuevo "desde tu última visita" se calcula contra la última sincronización que este navegador ya vio
  D.syncVistaAntes = local.syncVista;
  return D;
}
export const marcarSyncVista = () => { const id = D.sinc?.ultima_exitosa?.id; if (id && local.syncVista !== id) { local.syncVista = id; local.ultimaVisita = new Date().toISOString(); guardarLocal(); } };

export const modo = () => local.modo === 'piloto' ? 'piloto' : 'actual';
export const items = () => modo() === 'piloto' ? D.pilotoItems : D.actual;

// Bandeja efectiva de un ítem: el estado local manda; si no hay, "nueva" solo si llegó en una sincronización incremental
export function bandejaDe(item) {
  const s = estadoItem(item.id);
  if (s.bandeja) return s.bandeja;
  if (item.tipo === 'piloto') {
    const r = item.verificacionBase?.resultado;
    return r === 'Cambio visible' ? 'revisada' : r === 'Sin cambio visible' ? 'descartada' : 'pendiente';
  }
  return item.origen === 'nueva' ? 'nueva' : 'pendiente';
}
export const verificacionDe = item => estadoItem(item.id).verificacion || (item.verificacionBase && { resultado: item.verificacionBase.resultado, nota: item.verificacionBase.nota, por: item.verificacionBase.por, base: true }) || null;

// Estado de la fuente: frescura real de la última sincronización exitosa
export function estadoFuente() {
  const s = D.sinc || {};
  const ok = s.ultima_exitosa, intento = s.ultimo_intento;
  if (!ok) return { nivel: 'sin', texto: 'Sin sincronizaciones', detalle: 'Todavía no hay datos de monitoreo publicados.' };
  const horas = (Date.now() - Date.parse(ok.fin)) / 36e5;
  if (intento?.estado === 'fallida') return { nivel: 'error', texto: 'Última sincronización fallida', detalle: `${fechaHora(intento.fin)}: ${intento.error || ''}. Se muestra la última base válida (${fechaHora(ok.fin)}).` };
  if (horas > 72) return { nivel: 'aviso', texto: `Datos desactualizados · ${hace(ok.fin)}`, detalle: 'La sincronización diaria no corre desde hace más de 3 días.' };
  return { nivel: 'ok', texto: `Sincronizado ${hace(ok.fin)}`, detalle: `Fuente GFW ${ok.version_fuente} · detección más reciente ${fecha(ok.deteccion_mas_reciente)}` };
}

// Enlace para abrir el caso como Issue de GitHub (el usuario inicia sesión por su cuenta: la página no guarda tokens)
export const REPO = 'MrFengH/cobertura-central';
export function urlIssue(item, c) {
  const app = location.origin + location.pathname;
  const cuerpo = [
    `<!-- cc:caso ${item.id} -->`,
    `**${item.tipo === 'evento' ? 'Posible evento de pérdida forestal' : 'Alerta del piloto'} ${item.id}** · ${item.distrito}, ${item.provincia}`,
    '', `- Coordenadas: ${coord(item.lat, item.lon)}`, `- Primera detección: ${item.fecha}`,
    item.ha != null ? `- Superficie con alerta: ${item.ha} ha (${item.celdas} celdas; no es deforestación confirmada)` : '',
    `- Confianza satelital máxima: ${NIVEL[item.confianza]}`, item.prioridad != null ? `- Prioridad operativa: ${item.prioridad}/100` : '',
    c?.responsable ? `- Responsable: ${c.responsable}` : '', c?.proximo ? `- Próximo paso: ${c.proximo}` : '',
    '', `Abrir en la aplicación: ${app}#/seguimiento/${item.id}`,
  ].filter(x => x !== '').join('\n');
  return `https://github.com/${REPO}/issues/new?` + new URLSearchParams({ title: `${c?.numero || 'Caso'} · ${item.distrito} · ${item.id}`, body: cuerpo, labels: 'caso' });
}
