// Verificación: comparación Sentinel-2 antes/después y registro del resultado visual.
import { D, items, modo, verificar, verificacionDe, estadoItem, esc, fechaHora, num, RESULTADOS, estadoEvidencia, parCompleto } from '../datos.js';
import { ejes, comparador, activarComparadores, fechas, vacio } from '../componentes.js';
import { colorItem } from '../mapa.js';

let raiz, ac, sel = null, grupo = 'completa';

const GRUPOS = [
  ['completa', 'Par completo'], ['parcial', 'Una imagen'], ['pendiente', 'Búsqueda pendiente'],
  ['sin_escenas_aptas', 'Sin escenas aptas'], ['error_descarga', 'Error de descarga'],
];
function cola() {
  const l = items().filter(i => estadoEvidencia(i) === grupo);
  return l.sort((a, b) => (!!verificacionDe(a) - !!verificacionDe(b)) || (b.prioridad ?? 0) - (a.prioridad ?? 0) || b.fecha.localeCompare(a.fecha));
}

function pintarCola() {
  const l = cola();
  const n = k => items().filter(i => estadoEvidencia(i) === k).length;
  const grupos = modo() === 'piloto' ? [...GRUPOS.slice(0, 2), ['sin_escenas_aptas', 'Sin imágenes']] : GRUPOS;
  raiz.querySelector('#v-grupos').innerHTML = grupos
    .map(([k, t]) => `<button type="button" data-g="${k}" aria-pressed="${k === grupo}">${t} <span>${num(n(k))}</span></button>`).join('');
  raiz.querySelector('#v-cola').innerHTML = l.map(i => {
    const v = verificacionDe(i);
    return `<li><button type="button" class="v-item${i.id === sel ? ' activa' : ''}" data-id="${i.id}" aria-current="${i.id === sel}">
      <span class="cola-p ${colorItem(i)}">${i.prioridad ?? '—'}</span><span>${esc(i.distrito)}<small class="mono">${esc(i.id)}</small></span>
      <span class="v-res">${v ? esc(v.resultado) : '<em>Sin verificar</em>'}</span></button></li>`;
  }).join('') || `<li>${vacio('Nada en este grupo', 'No hay eventos en este grupo.')}</li>`;
}

function pintar() {
  const i = D.porId.get(sel);
  const m = raiz.querySelector('#v-main');
  if (!i) { m.innerHTML = vacio('Elige un evento para verificar', 'A la izquierda están los eventos con imágenes Sentinel-2 generadas automáticamente.'); return; }
  const v = verificacionDe(i), local = estadoItem(i.id).verificacion;
  const l = cola(), p = l.findIndex(x => x.id === i.id);
  m.innerHTML = `<div class="v-visor">
      <div class="v-barra"><a class="btn sm" href="#/verificacion/${l[p - 1]?.id || ''}" ${p > 0 ? '' : 'aria-disabled="true" tabindex="-1"'}>← Anterior</a>
        <span class="tenue">${p >= 0 ? `${p + 1} de ${l.length}` : ''}</span>
        <a class="btn sm" href="#/verificacion/${l[p + 1]?.id || ''}" ${p >= 0 && p < l.length - 1 ? '' : 'aria-disabled="true" tabindex="-1"'}>Siguiente →</a></div>
      ${comparador(i, { grande: true })}
      ${parCompleto(i) ? '<p class="v-nota">Recortes de 640 m de Sentinel-2 L2A en color natural. La mira marca el centro del evento. Desliza o usa ← → con el control enfocado.</p>' : ''}
    </div>
    <aside class="v-panel">
      <span class="mono tenue">${esc(i.id)}</span>
      <h1>${esc(i.distrito)}, ${esc(i.provincia)}</h1>
      ${ejes(i)}
      ${fechas(i)}
      <form class="v-form" id="v-form">
        <fieldset><legend>Resultado de la verificación visual</legend>
          ${RESULTADOS.map(r => `<label class="opcion"><input type="radio" name="r" value="${r}" ${v?.resultado === r ? 'checked' : ''} required><span>${r}</span></label>`).join('')}
        </fieldset>
        <label>Observación<textarea name="nota" rows="3" maxlength="800" placeholder="Qué se ve en cada imagen, limitaciones (nubes, sombras, estacionalidad)">${esc(local?.nota || '')}</textarea></label>
        <label>Fuente externa<input name="fuente" type="text" maxlength="800" placeholder="Referencia, fecha y enlace si existe" value="${esc(local?.fuente || '')}"></label>
        <p class="tenue" data-evidencia-aviso hidden>Para registrar cambio o ausencia de cambio, deben cargar ambos recortes o debes documentar una fuente externa.</p>
        <p class="tenue" data-error role="alert" hidden></p>
        <div class="v-acc"><button class="btn prim" type="submit">Guardar verificación</button><a class="btn" href="#/seguimiento/${i.id}">Seguimiento</a></div>
        ${i.verificacionBase ? `<p class="tenue v-base">Resultado del piloto: <b>${esc(i.verificacionBase.resultado)}</b>. ${esc(i.verificacionBase.por)}. ${esc(i.verificacionBase.nota || '')}</p>` : ''}
        ${local ? `<p class="tenue">Guardado en este navegador el ${fechaHora(local.t)}.</p>` : ''}
        <p class="tenue">El resultado visual describe este sitio; no mide la precisión del sistema.</p>
      </form>
    </aside>`;
  activarComparadores(m);
  const form = m.querySelector('#v-form');
  const fuente = form.elements.fuente;
  const imagenes = [...m.querySelectorAll('[data-comparador] img')];
  const parCargado = () => imagenes.length === 2 && imagenes.every(img => img.complete && img.naturalWidth > 0);
  function habilitarResultados() {
    const necesitaFuente = !parCargado();
    for (const radio of form.elements.r) {
      radio.disabled = radio.value !== 'No evaluable' && necesitaFuente && !fuente.value.trim();
    }
    form.querySelector('[data-evidencia-aviso]').hidden = !necesitaFuente;
  }
  for (const img of imagenes) {
    img.addEventListener('load', habilitarResultados);
    img.addEventListener('error', habilitarResultados);
  }
  fuente.addEventListener('input', habilitarResultados);
  habilitarResultados();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      verificar(i.id, f.get('r'), f.get('nota').trim(), fuente.value, parCargado());
    } catch (err) {
      const error = form.querySelector('[data-error]');
      error.textContent = err.message;
      error.hidden = false;
      return;
    }
    window.ccAviso(`${i.id}: ${f.get('r')}`);
    pintarCola();
    const sig = cola().find(x => x.id !== i.id && !verificacionDe(x));
    pintar();
    if (sig) raiz.querySelector('.v-acc').insertAdjacentHTML('beforeend', `<a class="btn" href="#/verificacion/${sig.id}">Siguiente sin verificar →</a>`);
  });
}

export default {
  montar(el, id) {
    raiz = el;
    ac = new AbortController();
    const it = id && D.porId.get(id);
    if (it) grupo = estadoEvidencia(it);
    else if (!cola().length) grupo = GRUPOS.find(([k]) => items().some(i => estadoEvidencia(i) === k))?.[0] || 'completa';
    sel = it ? id : null;
    el.innerHTML = `<section class="verificacion" aria-label="Verificación">
      <aside class="v-lado"><h1 class="v-tit">Verificación</h1><p class="tenue">${modo() === 'piloto' ? 'Piloto 2026: 8 casos con recortes y 50 revisados en Earth Engine.' : 'Evidencias generadas por la sincronización.'}</p>
        <div class="segmento sm" id="v-grupos" role="group" aria-label="Disponibilidad de imágenes"></div>
        <ol class="v-cola" id="v-cola"></ol></aside>
      <div class="v-main" id="v-main"></div>
    </section>`;
    el.addEventListener('click', e => {
      const g = e.target.closest('[data-g]'); if (g) { grupo = g.dataset.g; pintarCola(); }
      const b = e.target.closest('.v-item'); if (b) location.hash = `#/verificacion/${b.dataset.id}`;
      if (e.target.closest('[aria-disabled="true"]')) e.preventDefault();
    }, { signal: ac.signal });
    if (!sel) sel = cola()[0]?.id || null;
    pintarCola();
    pintar();
  },
  ir(id) {
    if (id && D.porId.has(id)) {
      sel = id;
      grupo = estadoEvidencia(D.porId.get(id));
      pintarCola();
      pintar();
    }
  },
  salir() { ac?.abort(); },
};
