// Seguimiento: casos con responsable, estado, decisión, próximo paso, observaciones e historial de acciones.
import { D, modo, caso, todosLosCasos, abrirCaso, editarCaso, esc, fecha, fechaHora, num, ESTADOS_CASO, DECISIONES, urlIssue, exportarLocal, importarLocal, verificacionDe, NIVEL, banda } from '../datos.js';
import { ejes, comparador, activarComparadores, vacio } from '../componentes.js';

let raiz, ac, sel = null, filtroEstado = '';

function filas() {
  const locales = Object.values(todosLosCasos()).map(c => ({ c, item: D.porId.get(c.item) })).filter(x => x.item && (modo() === 'piloto') === (x.item.tipo === 'piloto'));
  const ids = new Set(locales.map(x => x.item.id));
  // Casos registrados como Issues por otros integrantes (leídos por la sincronización)
  const gh = Object.entries(D.casosGH).filter(([id]) => !ids.has(id) && D.porId.get(id)).map(([id, g]) => ({ c: null, gh: g, item: D.porId.get(id) }));
  const piloto = modo() === 'piloto' ? D.pilotoItems.filter(i => i.casoBase && !ids.has(i.id)).map(i => ({ c: null, base: true, item: i })) : [];
  return [...locales, ...gh, ...piloto].filter(x => !filtroEstado || (x.c?.estado || x.gh?.estado || 'Abierto') === filtroEstado)
    .sort((a, b) => (b.c?.historial[0]?.t || '').localeCompare(a.c?.historial[0]?.t || '') || (b.item.prioridad ?? 0) - (a.item.prioridad ?? 0));
}

function pintarLista() {
  const l = filas();
  raiz.querySelector('#s-n').textContent = `${num(l.length)} ${l.length === 1 ? 'caso' : 'casos'}`;
  raiz.querySelector('#s-lista').innerHTML = l.map(({ c, gh, base, item }) => `<li><button type="button" class="s-fila${item.id === sel ? ' activa' : ''}" data-id="${item.id}" aria-current="${item.id === sel}">
      <span class="s-num mono">${esc(c?.numero || (gh ? '#' + gh.issue : item.id))}</span>
      <span class="s-t">${esc(item.distrito)}, ${esc(item.provincia)}<small>${esc(c?.responsable || gh?.responsables?.join(', ') || (base ? 'Caso del piloto' : 'Sin responsable'))}</small></span>
      <span class="chip e-${(c?.estado || gh?.estado || 'Abierto').toLowerCase().replace(/\s/g, '-')}">${esc(c?.estado || gh?.estado || 'Abierto')}</span>
    </button></li>`).join('') || `<li>${vacio('Sin casos', 'Abre un caso desde una alerta cuando haga falta coordinar una acción: asignar un responsable, decidir y registrar el próximo paso.')}</li>`;
}

function pintarCaso() {
  const m = raiz.querySelector('#s-main');
  const item = D.porId.get(sel);
  if (!item) { m.innerHTML = vacio('Selecciona un caso', 'O abre uno nuevo desde el Centro de alertas o el mapa.'); return; }
  const c = caso(item.id), gh = D.casosGH[item.id];
  const v = verificacionDe(item);
  const pre = !c && item.casoBase ? { decision: DECISIONES.includes(item.casoBase.decision) ? item.casoBase.decision : 'Coordinar evaluación de campo', proximo: item.casoBase.proximo, notas: v?.nota || '' } : {};
  const val = c || { estado: 'Abierto', responsable: '', decision: 'Sin decisión', proximo: '', notas: '', ...pre };
  m.innerHTML = `<header class="s-cab">
      <button type="button" class="volver" data-volver>← Casos</button>
      <span class="mono tenue">${esc(c?.numero || 'Caso sin abrir')} · ${esc(item.id)}</span>
      <h1>${esc(item.distrito)}, ${esc(item.provincia)}</h1>
      <p class="tenue">${item.tipo === 'evento' ? `${num(item.ha, 1)} ha con alerta · ${item.celdas} celdas · detección ${fecha(item.fecha)}` : `${esc(item.origen)} · detección ${fecha(item.fecha)} · confianza ${NIVEL[item.confianza].toLowerCase()}`}</p>
    </header>
    ${ejes(item)}
    <div class="s-grid">
      <form id="s-form" class="s-form">
        ${!c ? `<p class="aviso-inline">${item.casoBase ? 'Caso del piloto 2026. Al guardar se crea una copia editable en este navegador; los datos originales del piloto no cambian.' : 'Este evento todavía no tiene caso. Al guardar se abre.'}</p>` : ''}
        <div class="campos">
          <label>Estado<select name="estado" aria-label="Estado del caso">${ESTADOS_CASO.map(e => `<option${e === val.estado ? ' selected' : ''}>${e}</option>`).join('')}</select></label>
          <label>Responsable<input name="responsable" maxlength="80" value="${esc(val.responsable)}" placeholder="Nombre o institución"></label>
          <label class="ancho">Decisión<select name="decision" aria-label="Decisión">${DECISIONES.map(e => `<option${e === val.decision ? ' selected' : ''}>${e}</option>`).join('')}</select></label>
          <label class="ancho">Próximo paso<input name="proximo" maxlength="200" value="${esc(val.proximo)}" placeholder="Qué hay que hacer y cuándo"></label>
          <label class="ancho">Observaciones<textarea name="notas" rows="4" maxlength="2000">${esc(val.notas)}</textarea></label>
        </div>
        <div class="s-acc"><button class="btn prim" type="submit">${c ? 'Guardar cambios' : 'Abrir caso'}</button>
          <a class="btn" href="#/verificacion/${item.id}">Ver evidencia</a></div>
      </form>
      <div class="s-lado">
        ${comparador(item)}
        <section class="s-gh"><h2>Coordinación en GitHub</h2>
          ${gh ? `<p><a href="${gh.url}" target="_blank" rel="noopener">Issue #${gh.issue}</a> · ${esc(gh.estado)}${gh.responsables?.length ? ' · ' + esc(gh.responsables.join(', ')) : ''} · ${gh.comentarios} comentarios · actualizado ${fecha(gh.actualizado)}</p>${gh.duplicados ? `<p class="error-inline">Hay Issues duplicados para este evento: ${gh.duplicados.map(n => '#' + n).join(', ')}. Ciérralos en GitHub.</p>` : ''}`
            : c ? `<p class="tenue">Para que el equipo vea este caso, publícalo como Issue. Se abre GitHub con el texto listo; inicias sesión allí y la aplicación no guarda credenciales. La sincronización diaria trae su estado.</p><a class="btn" href="${urlIssue(item, c)}" target="_blank" rel="noopener">Publicar como Issue</a>`
              : '<p class="tenue">Abre el caso para poder publicarlo.</p>'}
        </section>
        ${c ? `<section class="historial"><h2>Historial de acciones</h2><ol>${c.historial.map(h => `<li><time>${fechaHora(h.t)}</time>${esc(h.accion)}</li>`).join('')}</ol></section>` : ''}
      </div>
    </div>`;
  activarComparadores(m);
  m.querySelector('#s-form').addEventListener('submit', e => {
    e.preventDefault();
    const datos = Object.fromEntries(new FormData(e.target));
    for (const k in datos) datos[k] = datos[k].trim();
    if (!c) { const n = abrirCaso(item, datos); window.ccAviso(`${n.numero} abierto`); }
    else window.ccAviso(editarCaso(item.id, datos) ? 'Cambios guardados' : 'Sin cambios');
    pintarLista();
    pintarCaso();
  });
}

export default {
  montar(el, id) {
    raiz = el;
    ac = new AbortController();
    sel = id && D.porId.has(id) ? id : null;
    el.innerHTML = `<section class="seguimiento${sel ? ' con-caso' : ''}" aria-label="Seguimiento de casos">
      <aside class="s-lado-l">
        <div class="s-titulo"><h1>Seguimiento</h1><span class="tenue" id="s-n"></span></div>
        <select id="s-estado" aria-label="Filtrar por estado"><option value="">Todos los estados</option>${ESTADOS_CASO.map(e => `<option${e === filtroEstado ? ' selected' : ''}>${e}</option>`).join('')}</select>
        <ol class="s-lista" id="s-lista"></ol>
        <div class="s-datos"><button type="button" class="btn sm" data-exportar>Exportar mis datos</button>
          <label class="btn sm">Importar<input type="file" accept=".json,application/json" id="s-importar" hidden></label></div>
        <p class="tenue s-nota">Casos, revisiones y verificaciones se guardan en este navegador. Exporta un respaldo o publica el caso en GitHub para compartirlo.</p>
      </aside>
      <div class="s-main" id="s-main"></div>
    </section>`;
    el.querySelector('#s-estado').addEventListener('change', e => { filtroEstado = e.target.value; pintarLista(); }, { signal: ac.signal });
    el.querySelector('#s-importar').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      try { importarLocal(await f.text()); window.ccAviso('Datos importados'); pintarLista(); pintarCaso(); } catch (err) { window.ccAviso('No se pudo importar: ' + err.message); }
      e.target.value = '';
    }, { signal: ac.signal });
    el.addEventListener('click', e => {
      const f = e.target.closest('.s-fila'); if (f) location.hash = `#/seguimiento/${f.dataset.id}`;
      if (e.target.closest('[data-volver]')) { el.querySelector('.seguimiento').classList.remove('con-caso'); }
      if (e.target.closest('[data-exportar]')) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([exportarLocal()], { type: 'application/json' }));
        a.download = `cobertura-central-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    }, { signal: ac.signal });
    pintarLista();
    if (!sel && matchMedia('(min-width: 900px)').matches) sel = filas()[0]?.item.id || null;
    pintarCaso();
  },
  ir(id) { if (id && D.porId.has(id)) { sel = id; raiz.querySelector('.seguimiento').classList.add('con-caso'); pintarLista(); pintarCaso(); } },
  salir() { ac?.abort(); },
};
