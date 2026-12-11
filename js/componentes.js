// Piezas de interfaz compartidas por los módulos.
import { D, NIVEL, banda, esc, fecha, fechaHora, num, coord, verificacionDe, bandejaDe, caso, estadoEvidencia } from './datos.js';

export const BANDEJA_NOMBRE = { nueva: 'Nueva', pendiente: 'Pendiente', revisada: 'Revisada', descartada: 'Descartada' };

// Los tres ejes que nunca se mezclan
export function ejes(item) {
  const v = verificacionDe(item);
  const b = banda(item.prioridad);
  return `<div class="ejes">
    <div><small>Confianza satelital</small><b><i class="conf c${item.confianza}"></i>${NIVEL[item.confianza]}</b><span>según GFW</span></div>
    <div><small>Prioridad operativa</small>${b ? `<b><i class="prio p-${b[0]}"></i>${item.prioridad} · ${b[1]}</b><span>criterio de este sistema</span>` : '<b>No aplica</b><span>el piloto no la calculó</span>'}</div>
    <div><small>Verificación</small><b>${v ? esc(v.resultado) : 'Sin verificar'}</b><span>${v ? (v.base ? 'piloto' : 'en este navegador') : 'pendiente'}</span></div>
  </div>`;
}

export function desglosePrioridad(item) {
  if (!item.componentes) return '';
  const P = D.eventosMeta?.parametros?.pesos_prioridad || {};
  const filas = [
    ['confianza', 'Confianza satelital', `máxima del evento: ${NIVEL[item.confianza]}`],
    ['tamano', 'Tamaño', `${num(item.ha, 1)} ha con alerta (escala log., 10 ha = 1)`],
    ['area_protegida', 'Área protegida', item.ap ? (item.ap.distancia_m === 0 ? `dentro de ${esc(item.ap.nombre)}` : `${num(item.ap.distancia_m / 1000, 1)} km de ${esc(item.ap.nombre)}`) : 'a más de 10 km'],
    ['recencia', 'Recencia', `última detección ${fecha(item.fechaUltima)}`],
  ];
  return `<table class="desglose"><tbody>${filas.map(([k, n, d]) => `<tr><th>${n}<small>${d}</small></th>
    <td><span class="barra-p"><i style="width:${Math.round(item.componentes[k] * 100)}%"></i></span></td>
    <td class="num">${Math.round(item.componentes[k] * (P[k] || 0) * 100)}<small> / ${Math.round((P[k] || 0) * 100)}</small></td></tr>`).join('')}
    <tr class="total"><th>Prioridad operativa</th><td></td><td class="num">${item.prioridad}</td></tr></tbody></table>`;
}

export function comparador(item, { grande = false } = {}) {
  const ev = item.evidencia || {};
  const a = ev.antes?.imagen ? ev.antes : null, d = ev.despues?.imagen ? ev.despues : null;
  if (a && d) {
    return `<div class="comparador${grande ? ' grande' : ''}" data-comparador>
      <img src="${a.imagen}" alt="Sentinel-2 del ${fecha(a.fecha)}, antes de la detección" loading="lazy">
      <div class="lado-despues"><img src="${d.imagen}" alt="Sentinel-2 del ${fecha(d.fecha)}, después de la detección" loading="lazy"></div>
      <span class="et izq">${fecha(a.fecha)}</span><span class="et der">${fecha(d.fecha)}</span>
      <span class="mira" aria-hidden="true"></span>
      <input type="range" min="0" max="100" value="50" aria-label="Deslizar para comparar la imagen anterior y la posterior">
    </div>`;
  }
  const una = a || d;
  const motivo = item.tipo === 'piloto'
    ? (item.evidencia ? `Las imágenes de esta alerta se revisaron en Earth Engine (${fecha(item.evidencia.antes?.fecha)} y ${fecha(item.evidencia.despues?.fecha)}); el piloto no guardó los recortes.` : 'Sin imágenes en el piloto.')
    : motivoEvidencia(item);
  return `<div class="sin-evidencia${grande ? ' grande' : ''}">
    ${una ? `<figure><img src="${una.imagen}" alt="Sentinel-2 del ${fecha(una.fecha)}"><figcaption>${a ? 'Antes' : 'Después'} · ${fecha(una.fecha)}</figcaption></figure>` : ''}
    <p>${motivo}</p>
    <p class="enlaces-ext"><a href="https://apps.sentinel-hub.com/eo-browser/?zoom=15&lat=${item.lat}&lng=${item.lon}" target="_blank" rel="noopener">Buscar escenas en EO Browser</a> · <a href="https://www.globalforestwatch.org/map/?map=${encodeURIComponent(btoa(JSON.stringify({ center: { lat: item.lat, lng: item.lon }, zoom: 14 })))}" target="_blank" rel="noopener">Ver en Global Forest Watch</a></p>
  </div>`;
}

function motivoEvidencia(item) {
  const ev = item.evidencia || {};
  const titulos = {
    pendiente: 'Búsqueda pendiente.',
    sin_escenas_aptas: 'Sin escenas aptas en la búsqueda.',
    error_descarga: 'Error al consultar o descargar imágenes.',
    parcial: 'Evidencia parcial.',
  };
  const motivos = {
    pendiente: 'falta que se abra la ventana de búsqueda',
    limite: 'quedan escenas por examinar',
    sin_escenas_aptas: 'sin escenas aptas',
    error_descarga: 'error al consultar o descargar',
  };
  const detalles = [['antes', 'Anterior'], ['despues', 'Posterior']]
    .filter(([lado]) => motivos[ev.lados?.[lado]])
    .map(([lado, nombre]) => `${nombre}: ${motivos[ev.lados[lado]]}.`);
  if (ev.ultimoIntento) detalles.push(`Último intento: ${fecha(ev.ultimoIntento)}.`);
  return [titulos[estadoEvidencia(item)], ...detalles].join(' ');
}

export function activarComparadores(raiz) {
  raiz.querySelectorAll('[data-comparador]').forEach(c => {
    const r = c.querySelector('input'), lado = c.querySelector('.lado-despues');
    const set = () => { lado.style.clipPath = `inset(0 0 0 ${r.value}%)`; c.style.setProperty('--corte', r.value + '%'); };
    r.addEventListener('input', set);
    set();
  });
}

export function fechas(item) {
  const ev = item.evidencia || {};
  const sync = D.sinc?.ultima_exitosa;
  return `<dl class="fechas">
    <dt>Detección satelital</dt><dd>${fecha(item.fecha)}${item.fechaUltima && item.fechaUltima !== item.fecha ? ' → ' + fecha(item.fechaUltima) : ''}</dd>
    <dt>Imagen anterior</dt><dd>${ev.antes ? `${fecha(ev.antes.fecha)}${ev.antes.escena ? ` <a class="mono tenue" href="${ev.antes.stac}" target="_blank" rel="noopener">${esc(ev.antes.escena)}</a>` : ''}` : '—'}</dd>
    <dt>Imagen posterior</dt><dd>${ev.despues ? `${fecha(ev.despues.fecha)}${ev.despues.escena ? ` <a class="mono tenue" href="${ev.despues.stac}" target="_blank" rel="noopener">${esc(ev.despues.escena)}</a>` : ''}` : '—'}</dd>
    ${item.tipo === 'evento' ? `<dt>Procesamiento</dt><dd>${ev.generada ? fecha(ev.generada) : '—'}</dd>
    <dt>Sincronización</dt><dd>${sync ? fechaHora(sync.fin) : '—'}</dd>` : `<dt>Origen</dt><dd>${esc(item.origen)} · corte feb–abr 2026</dd>`}
    <dt>Coordenadas</dt><dd class="mono">${coord(item.lat, item.lon)}</dd>
  </dl>`;
}

export function etiquetaBandeja(item) {
  const b = bandejaDe(item);
  const c = caso(item.id) || D.casosGH[item.id];
  return `<span class="chip b-${b}">${BANDEJA_NOMBRE[b]}</span>${c ? `<span class="chip caso">${esc(c.numero || 'Issue #' + c.issue)}</span>` : ''}`;
}

export function vacio(titulo, texto) {
  return `<div class="vacio"><strong>${titulo}</strong><p>${texto}</p></div>`;
}

// Gráfico de barras apiladas por semana y confianza (SVG, accesible, con tooltip nativo)
export function graficoSemanas(semanas, { alto = 120, ancho = 600, ejes: conEjes = true } = {}) {
  if (!semanas?.length) return vacio('Sin datos', 'Todavía no hay detecciones sincronizadas.');
  const W = ancho, H = alto, m = { l: conEjes ? 34 : 4, r: 4, t: 6, b: conEjes ? 18 : 4 };
  const tot = s => s.c2 + s.c3 + s.c4, max = Math.max(...semanas.map(tot));
  const bw = (W - m.l - m.r) / semanas.length;
  const y = v => (H - m.t - m.b) * v / max;
  const ticks = [0, Math.round(max / 2), max];
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="grafico"${conEjes ? '' : ' preserveAspectRatio="none"'} role="img" aria-label="Detecciones por semana y confianza: ${semanas.map(s => `${s.semana}: ${tot(s)}`).join('; ')}">`;
  if (conEjes) svg += ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b - y(t)}" y2="${H - m.b - y(t)}" class="rejilla"/><text x="${m.l - 6}" y="${H - m.b - y(t) + 3}" class="eje" text-anchor="end">${num(t)}</text>`).join('');
  semanas.forEach((s, i) => {
    let base = H - m.b;
    const x = m.l + i * bw + 2;
    for (const k of ['c4', 'c3', 'c2']) {
      const h = y(s[k]);
      if (h > 0) svg += `<rect x="${x}" y="${base - h}" width="${bw - 4}" height="${Math.max(0, h - (base === H - m.b ? 0 : 2))}" class="s${k[1]}" rx="${base === H - m.b ? 0 : 2}"><title>Semana del ${fecha(s.semana)} · ${NIVEL[k[1]]}: ${num(s[k])} detecciones</title></rect>`;
      base -= h;
    }
    if (conEjes && (i % 2 === 0)) svg += `<text x="${x}" y="${H - 4}" class="eje">${new Date(s.semana + 'T00:00:00Z').toLocaleDateString('es-PA', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</text>`;
  });
  return svg + '</svg>';
}
export const leyendaConfianza = () => `<span class="ley-conf"><span><i class="conf c2"></i>Nominal</span><span><i class="conf c3"></i>Alta</span><span><i class="conf c4"></i>Máxima</span></span>`;
