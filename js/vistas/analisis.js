// Análisis y reportes: estadísticas del período, ranking, prioridades, verificación e historial. Imprimible.
import { D, modo, items, banda, bandejaDe, verificacionDe, esc, fecha, fechaHora, num, NIVEL, BANDAS } from '../datos.js';
import { graficoSemanas, leyendaConfianza, vacio } from '../componentes.js';

let ac;

function barras(filas, clave, etiqueta, { max = 15, decimales = 1, unidad = 'ha' } = {}) {
  const tope = Math.max(...filas.map(f => f[clave]), 1);
  return `<table class="ranking"><tbody>${filas.slice(0, max).map((f, i) => `<tr>
    <td class="num tenue">${i + 1}</td><th>${esc(etiqueta(f))}</th>
    <td class="r-barra"><span style="width:${(100 * f[clave] / tope).toFixed(1)}%"></span></td>
    <td class="num">${num(f[clave], decimales)} ${unidad}</td></tr>`).join('')}</tbody></table>`;
}

function validacion(lista) {
  const cuenta = r => lista.filter(i => verificacionDe(i)?.resultado === r).length;
  const si = cuenta('Cambio visible'), no = cuenta('Sin cambio visible'), na = cuenta('No evaluable');
  return { si, no, na, total: si + no + na, pct: si + no ? Math.round(100 * si / (si + no)) : null };
}

function seccionActual() {
  const r = D.resumen, s = D.sinc?.ultima_exitosa;
  if (!r) return vacio('Sin datos de monitoreo', 'Todavía no hay una sincronización exitosa.');
  const tot = r.provincias.reduce((a, p) => ({ d: a.d + p.detecciones, ha: a.ha + p.ha }), { d: 0, ha: 0 });
  const ev = D.actual;
  const porBanda = BANDAS.map(([k, n]) => [n, ev.filter(i => banda(i.prioridad)[0] === k).length]);
  const enAP = ev.filter(i => i.ap?.distancia_m === 0).length, cercaAP = ev.filter(i => i.ap && i.ap.distancia_m > 0 && i.ap.distancia_m <= 5000).length;
  const h0 = D.historial.find(h => h.estado === 'exitosa');
  const v = validacion(ev);
  const bandejas = ['nueva', 'pendiente', 'revisada', 'descartada'].map(b => ev.filter(i => bandejaDe(i) === b).length);
  return `
  <header class="a-cab">
    <h1>Monitoreo del ${fecha(r.desde)} al ${fecha(s?.ventana?.hasta)}</h1>
    <p class="a-lead">Veraguas, Coclé, Herrera y Los Santos. Alertas integradas de Global Forest Watch (versión ${esc(s?.version_fuente)}), cobertura arbórea ≥ 30 %, celdas de unos 38 m.
      Última detección publicada: ${fecha(s?.deteccion_mas_reciente)}. Sincronizado el ${fechaHora(s?.fin)}</p>
  </header>
  <div class="a-cifras">
    <div><b>${num(tot.d)}</b><span>detecciones satelitales</span></div>
    <div><b>${num(tot.ha)}</b><span>ha representadas por celdas con alerta</span></div>
    <div><b>${num(ev.length)}</b><span>posibles eventos (≥ 0,5 ha o confianza máxima)</span></div>
    <div><b>${num(h0?.detecciones_aisladas)}</b><span>detecciones aisladas fuera de eventos</span></div>
  </div>
  <p class="a-advertencia">Las hectáreas con alerta indican dónde los satélites detectaron perturbación de la cobertura. No equivalen a deforestación confirmada: incluyen cambios temporales, incendios, cultivos y falsos positivos.</p>

  <section class="a-sec"><h2>Detecciones por semana y confianza satelital</h2>${leyendaConfianza()}
    ${graficoSemanas(r.semanas, { alto: 220, ancho: 1000 })}
    <p class="tenue">La última semana suele estar incompleta: GFW publica con retraso.</p></section>

  <div class="a-dos">
    <section class="a-sec"><h2>Provincias</h2>
      <table class="tabla"><thead><tr><th>Provincia</th><th class="num">Detecciones</th><th class="num">ha con alerta</th><th class="num">Eventos</th></tr></thead>
      <tbody>${r.provincias.map(p => `<tr><th>${esc(p.provincia)}</th><td class="num">${num(p.detecciones)}</td><td class="num">${num(p.ha, 1)}</td><td class="num">${num(ev.filter(i => i.provincia === p.provincia).length)}</td></tr>`).join('')}</tbody></table></section>
    <section class="a-sec"><h2>Prioridad operativa de los eventos</h2>
      <table class="tabla"><tbody>${porBanda.map(([n, c]) => `<tr><th>${n}</th><td class="num">${num(c)}</td></tr>`).join('')}
        <tr><th>Dentro de un área protegida</th><td class="num">${num(enAP)}</td></tr><tr><th>A menos de 5 km de una</th><td class="num">${num(cercaAP)}</td></tr></tbody></table>
      <p class="tenue">Prioridad = 35 % confianza + 25 % tamaño + 20 % área protegida + 20 % recencia. Ver docs/METODO.md.</p></section>
  </div>

  <section class="a-sec"><h2>Distritos con más superficie con alerta</h2>${barras(r.distritos, 'ha', f => `${f.distrito} (${f.provincia})`)}</section>

  <div class="a-dos">
    <section class="a-sec"><h2>Estado de la revisión</h2>
      <table class="tabla"><tbody>${['Nuevas', 'Pendientes', 'Revisadas', 'Descartadas'].map((n, k) => `<tr><th>${n}</th><td class="num">${num(bandejas[k])}</td></tr>`).join('')}</tbody></table>
      <p class="tenue">Registrado en este navegador.</p></section>
    <section class="a-sec"><h2>Verificación visual</h2>
      ${v.total ? `<p><b>${v.si}</b> con cambio visible, <b>${v.no}</b> sin cambio y <b>${v.na}</b> no evaluables, de ${v.total} eventos verificados.</p>
      <p class="tenue">Es el resultado de los sitios verificados, elegidos por prioridad: no es una muestra aleatoria y no mide la precisión del sistema.</p>`
      : '<p class="tenue">Aún no hay eventos verificados en este navegador.</p>'}</section>
  </div>
  ${historialSync()}`;
}

function historialSync() {
  return `<section class="a-sec"><h2>Historial de sincronizaciones</h2>
    <table class="tabla"><thead><tr><th>Inicio</th><th>Resultado</th><th>Tipo</th><th class="num">Detecciones nuevas</th><th class="num">Actualizadas</th><th class="num">Eventos nuevos</th><th class="num">Evidencias</th><th>Fuente</th><th class="num">Duración</th></tr></thead>
    <tbody>${D.historial.map(h => `<tr class="h-${h.estado}"><td>${fechaHora(h.inicio)}</td><td>${{ exitosa: 'Exitosa', sin_cambios: 'Sin versión nueva', fallida: 'Fallida', en_curso: 'Interrumpida' }[h.estado] || esc(h.estado)}${h.error ? `<small>${esc(h.error)}</small>` : ''}</td>
      <td>${h.tipo === 'carga_inicial' ? 'Carga inicial' : h.tipo === 'incremental' ? 'Incremental' : '—'}</td><td class="num">${num(h.nuevas)}</td><td class="num">${num(h.actualizadas)}</td>
      <td class="num">${num(h.eventos_nuevos)}</td><td class="num">${num(h.evidencias_generadas)}</td><td class="mono">${esc(h.version_fuente || '')}</td><td class="num">${h.duracion_s != null ? num(h.duracion_s) + ' s' : ''}</td></tr>`).join('')}</tbody></table>
    <p class="tenue">En la carga inicial ninguna detección se marca como nueva; desde la segunda sincronización, solo las que no estaban antes.</p></section>`;
}

function seccionPiloto() {
  const P = D.piloto;
  const dist = D.distritos.features.map(f => f.properties).sort((a, b) => b.piloto_ha - a.piloto_ha);
  const prov = {};
  for (const d of dist) prov[d.provincia] = (prov[d.provincia] || 0) + d.piloto_ha;
  const mu = D.pilotoItems.filter(i => i.origen === 'Muestra aleatoria'), di = D.pilotoItems.filter(i => i.origen !== 'Muestra aleatoria');
  const vm = validacion(mu), vd = validacion(di);
  const porConf = [3, 2].map(n => [n, validacion(mu.filter(i => i.confianza === n))]);
  const porProv = ['Veraguas', 'Coclé', 'Herrera', 'Los Santos'].map(p => [p, validacion(mu.filter(i => i.provincia === p))]);
  return `<header class="a-cab">
    <h1>Piloto histórico: 1 de febrero al 30 de abril de 2026</h1>
    <p class="a-lead">Datos congelados; no se actualizan con la sincronización.</p>
    <p class="a-lead">${esc(P.metodo)}</p></header>
  <p class="a-advertencia">Las hectáreas del piloto (confianza alta o máxima, cobertura arbórea de 2010 ≥ 30 %) no son deforestación confirmada.</p>
  <div class="a-dos">
    <section class="a-sec"><h2>Superficie con alerta por provincia</h2>
      <table class="tabla"><tbody>${Object.entries(prov).sort((a, b) => b[1] - a[1]).map(([p, ha]) => `<tr><th>${esc(p)}</th><td class="num">${num(ha, 1)} ha</td></tr>`).join('')}</tbody></table></section>
    <section class="a-sec"><h2>Validación de una muestra aleatoria de 50 alertas</h2>
      <p><b>${vm.si} de ${vm.si + vm.no}</b> alertas evaluables mostraron cambio visible (${vm.pct} %); ${vm.na} no fueron evaluables.</p>
      <table class="tabla"><thead><tr><th>Grupo</th><th class="num">Con cambio</th><th class="num">Sin cambio</th><th class="num">No evaluable</th></tr></thead><tbody>
      ${porConf.map(([n, v]) => `<tr><th>Confianza ${NIVEL[n].toLowerCase()}</th><td class="num">${v.si}</td><td class="num">${v.no}</td><td class="num">${v.na}</td></tr>`).join('')}
      ${porProv.map(([p, v]) => `<tr><th>${esc(p)}</th><td class="num">${v.si}</td><td class="num">${v.no}</td><td class="num">${v.na}</td></tr>`).join('')}</tbody></table>
      <p class="tenue">Revisión visual asistida por IA en Earth Engine, pendiente de confirmar por el equipo. Describe la muestra, no la precisión general del sistema. Casos dirigidos del piloto: ${vd.si} de ${vd.si + vd.no} con cambio visible (elegidos a propósito, no aleatorios).</p></section>
  </div>
  <section class="a-sec"><h2>Distritos con más superficie con alerta (piloto)</h2>${barras(dist, 'piloto_ha', f => `${f.distrito} (${f.provincia})`)}</section>
  <section class="a-sec"><h2>Documentos originales</h2><p><a href="data/piloto/Cobertura_Central_Informe_Piloto.pdf">Informe del piloto (PDF)</a> · <a href="data/piloto/Cobertura_Central_Piloto.geojson">GeoJSON del piloto</a> · <a href="earth_engine/validacion_50.csv">CSV de la validación</a> · <a href="legado/Deforestacion_Provincias_Centrales.html">Panel original</a></p></section>`;
}

export default {
  montar(el) {
    ac = new AbortController();
    el.innerHTML = `<article class="analisis" aria-label="Análisis y reportes">
      <div class="a-barra no-imprimir"><span class="tenue">${modo() === 'piloto' ? 'Modo piloto histórico' : 'Monitoreo actual'}</span>
        <button type="button" class="btn" data-imprimir>Imprimir o guardar PDF</button></div>
      ${modo() === 'piloto' ? seccionPiloto() : seccionActual()}
      <footer class="a-pie">Cobertura Central · generado el ${fechaHora(new Date().toISOString())} · Fuentes: GFW (UMD GLAD, WUR), Copernicus Sentinel-2 (Earth Search), WDPA (UNEP-WCMC e IUCN), geoBoundaries.</footer>
    </article>`;
    el.addEventListener('click', e => { if (e.target.closest('[data-imprimir]')) window.print(); }, { signal: ac.signal });
  },
  salir() { ac?.abort(); },
};
