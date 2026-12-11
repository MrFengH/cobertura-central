// Cartografía con Leaflet: capas base, límites, áreas protegidas, detecciones de GFW y eventos agrupados.
import { D, NIVEL, banda, esc, fecha, num, verificacionDe, modo } from './datos.js';

const BASES = {
  'Imagen satelital de referencia': ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 18, attribution: 'Mapa base de referencia, puede estar desactualizado · Imágenes © Esri, Maxar, Earthstar Geographics' }],
  'Topográfico': ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    { maxZoom: 16, attribution: '© OpenStreetMap, SRTM · estilo © OpenTopoMap (CC-BY-SA)' }],
  'Calles': ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }],
};

const REGION = [[7.15, -81.95], [9.1, -79.95]];

export function colorItem(item) {
  if (item.prioridad != null) return 'p-' + banda(item.prioridad)[0];
  const r = verificacionDe(item)?.resultado;
  return r === 'Cambio visible' ? 'v-cambio' : r === 'Sin cambio visible' ? 'v-sin' : 'v-na';
}

function icono(item, sel) {
  const r = item.ha != null ? Math.round(Math.min(26, 12 + Math.sqrt(item.ha) * 2.2)) : 14;
  const t = sel ? r + 8 : r;
  return L.divIcon({
    className: '', iconSize: [t, t], iconAnchor: [t / 2, t / 2],
    html: `<span class="pin ${colorItem(item)}${sel ? ' sel' : ''}${item.origen === 'nueva' ? ' nueva' : ''}" style="--d:${t}px"></span>`,
  });
}

export function popupHTML(item) {
  const v = verificacionDe(item);
  return `<div class="pop">
    <span class="mono tenue">${esc(item.id)}</span>
    <strong>${esc(item.distrito)}, ${esc(item.provincia)}</strong>
    <dl>
      ${item.prioridad != null ? `<dt>Prioridad operativa</dt><dd>${item.prioridad} · ${banda(item.prioridad)[1]}</dd>` : ''}
      <dt>Confianza satelital</dt><dd>${NIVEL[item.confianza]}</dd>
      ${item.ha != null ? `<dt>Superficie con alerta</dt><dd>${num(item.ha, 1)} ha · ${item.celdas} celdas</dd>` : ''}
      <dt>Detección</dt><dd>${fecha(item.fecha)}${item.fechaUltima !== item.fecha ? ' – ' + fecha(item.fechaUltima) : ''}</dd>
      <dt>Verificación</dt><dd>${v ? esc(v.resultado) : 'Sin verificar'}</dd>
    </dl>
    <div class="pop-acc"><a class="btn sm prim" href="#/verificacion/${item.id}">Verificar</a><a class="btn sm" href="#/alertas/${item.id}">En la bandeja</a></div>
  </div>`;
}

export function crearMapa(el, { alSeleccionar, compacto = false } = {}) {
  if (!window.L) {
    el.innerHTML = '<div class="mapa-error"><strong>No se pudo cargar la cartografía.</strong> Revisa la conexión y recarga la página. Los datos de alertas siguen disponibles en la bandeja.</div>';
    return null;
  }
  const mapa = L.map(el, { zoomControl: !compacto, attributionControl: !compacto, preferCanvas: true, minZoom: 7, maxBounds: [[5.8, -84], [10.4, -77.5]] })
    .fitBounds(REGION);
  const base = Object.fromEntries(Object.entries(BASES).map(([k, [u, o]]) => [k, L.tileLayer(u, o)]));
  base['Imagen satelital de referencia'].addTo(mapa);

  const distritos = L.geoJSON(D.distritos, {
    style: { color: '#ffffff', weight: 1, opacity: .75, fill: false, dashArray: compacto ? null : '3 3' },
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.distrito}, ${f.properties.provincia}`, { sticky: true, className: 'tip' }),
  }).addTo(mapa);
  const ap = D.ap ? L.geoJSON(D.ap, {
    style: { color: '#7fd18b', weight: 1.4, fillColor: '#7fd18b', fillOpacity: .12 },
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.name} · ${f.properties.desig}`, { sticky: true, className: 'tip' }),
  }) : null;
  if (ap && !compacto) ap.addTo(mapa);

  // Detecciones tal como las publica GFW (mismos parámetros que la sincronización)
  const version = D.sinc?.ultima_exitosa?.version_fuente || 'latest';
  const hasta = D.sinc?.ultima_exitosa?.ventana?.hasta || new Date().toISOString().slice(0, 10);
  const desde = D.resumen?.desde || '2026-10-11';
  const gfw = L.tileLayer(`https://tiles.globalforestwatch.org/gfw_integrated_dist_alerts/${version}/dynamic/{z}/{x}/{y}.png?` +
    new URLSearchParams({ start_date: desde, end_date: hasta, alert_confidence: 'low', tree_cover_density_threshold: 30, render_type: 'true_color' }),
  { maxNativeZoom: 14, maxZoom: 18, opacity: .9, attribution: 'Alertas © GFW / UMD GLAD / WUR', zIndex: 5 });
  if (!compacto) gfw.addTo(mapa);

  const grupo = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 38, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 12,
    iconCreateFunction: c => {
      const ms = c.getAllChildMarkers();
      const alta = ms.some(m => m.item.prioridad >= 60);
      return L.divIcon({ className: '', iconSize: [34, 34], html: `<span class="grupo${alta ? ' con-alta' : ''}">${ms.length}</span>` });
    },
  }).addTo(mapa);

  if (!compacto) {
    L.control.layers(base, {
      'Detecciones GFW (60 días)': gfw, 'Posibles eventos': grupo, 'Límites distritales': distritos,
      ...(ap ? { 'Áreas protegidas (WDPA)': ap } : {}),
    }, { position: 'topright' }).addTo(mapa);
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(mapa);
  }

  let marcadores = new Map(), seleccion = null;
  const api = {
    mapa,
    pintar(lista, sel) {
      grupo.clearLayers();
      marcadores = new Map();
      for (const it of lista) {
        const m = L.marker([it.lat, it.lon], { icon: icono(it, it.id === sel), keyboard: true, title: `${it.id} · ${it.distrito}`, riseOnHover: true });
        m.item = it;
        if (!compacto) m.bindPopup(() => popupHTML(it), { maxWidth: 290, autoPanPadding: [40, 40] });
        m.on('click', () => alSeleccionar?.(it));
        marcadores.set(it.id, m);
      }
      grupo.addLayers([...marcadores.values()]);
      seleccion = sel;
    },
    seleccionar(id, { volar = true } = {}) {
      if (seleccion && marcadores.get(seleccion)) marcadores.get(seleccion).setIcon(icono(marcadores.get(seleccion).item, false));
      seleccion = id;
      const m = marcadores.get(id);
      if (!m) return;
      m.setIcon(icono(m.item, true));
      if (volar) {
        api.volado = true;
        // Un filtro puede eliminar el marcador mientras se mueve el mapa.
        const punto = m.getLatLng();
        if (!mapa.hasLayer(m)) mapa.setView(punto, Math.max(mapa.getZoom(), 12));
        else if (!mapa.getBounds().contains(punto)) mapa.panTo(punto);
      }
    },
    enfocar(item, zoom = 15) { mapa.setView([item.lat, item.lon], zoom); },
    capas: { gfw, distritos, ap, grupo },
  };
  // Leaflet necesita recalcular el tamaño cuando el contenedor cambia por la grilla o el modo
  // y encuadrar la región cuando el contenedor ya tiene su tamaño real
  let primera = !compacto;
  const ro = new ResizeObserver(() => { if (!el.isConnected || !mapa._mapPane) { ro.disconnect(); return; } mapa.invalidateSize(); if (primera && el.clientWidth > 50) { primera = false; if (!seleccion || !api.volado) mapa.fitBounds(REGION); } });
  ro.observe(el);
  return api;
}

export const leyendaHTML = () => modo() === 'piloto'
  ? `<span><i class="pin-l v-cambio"></i>Cambio visible</span><span><i class="pin-l v-sin"></i>Sin cambio</span><span><i class="pin-l v-na"></i>No evaluable</span>`
  : `<span class="ley-t">Prioridad operativa</span><span><i class="pin-l p-alta"></i>Alta</span><span><i class="pin-l p-media"></i>Media</span><span><i class="pin-l p-baja"></i>Baja</span><span class="ley-sep"><i class="ley-gfw"></i>Detección GFW</span><span><i class="ley-ap"></i>Área protegida</span>`;
