// Pruebas funcionales: cada botón visible debe hacer algo real con los datos publicados.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const leer = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const EVENTOS = leer('eventos.json').eventos;
const RESUMEN = leer('resumen.json');
const HISTORIAL = leer('historial.json');

function vigilarErrores(page) {
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/tile|arcgisonline|opentopomap|openstreetmap|globalforestwatch/i.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  return errores;
}

test('Centro de monitoreo: mapa, cola por prioridad y ficha conectados', async ({ page }) => {
  const errores = vigilarErrores(page);
  await page.goto('/');
  await expect(page.locator('#estado-texto')).toContainText('Sincronizado');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  const filas = page.locator('.cola-fila');
  await expect(filas.first()).toBeVisible();
  // La cola empieza por el evento de mayor prioridad publicado
  const max = Math.max(...EVENTOS.map(e => e.prioridad));
  await expect(filas.first().locator('.cola-p')).toHaveText(String(max));
  // Elegir otro evento actualiza la ficha, la URL y el marcador seleccionado
  const segunda = filas.nth(1);
  const id = await segunda.getAttribute('data-id');
  await segunda.click();
  await expect(page).toHaveURL(new RegExp(`#/monitoreo/${id}`));
  await expect(page.locator('#ficha .mono').first()).toContainText(id);
  await expect(page.locator('.pin.sel')).toHaveCount(1);
  // Los tres ejes se muestran separados
  await expect(page.locator('#ficha .ejes small')).toHaveText(['Confianza satelital', 'Prioridad operativa', 'Verificación']);
  // Filtro por prioridad alta
  await page.getByRole('button', { name: 'Alta', exact: true }).click();
  const altas = EVENTOS.filter(e => e.prioridad >= 60).length;
  await expect(page.locator('#cola-n')).toContainText(new Intl.NumberFormat('es-PA').format(altas));
  // "Nuevas": la carga inicial no se presenta como nueva
  await page.getByRole('button', { name: 'Nuevas', exact: true }).click();
  await expect(page.locator('.cola')).toContainText('La carga inicial no cuenta como nueva');
  // Capas del mapa: el control existe con las capas reales
  await page.locator('.leaflet-control-layers').hover();
  await expect(page.locator('.leaflet-control-layers-overlays')).toContainText('Detecciones GFW');
  await expect(page.locator('.leaflet-control-layers-overlays')).toContainText('Áreas protegidas');
  await expect(page.locator('.leaflet-control-attribution')).toContainText('Mapa base de referencia, puede estar desactualizado');
  expect(errores).toEqual([]);
});

test('Selección directa en el mapa abre la ventana de información', async ({ page }) => {
  const ev = EVENTOS[0];
  await page.goto(`/#/monitoreo/${ev.id}`);
  const pin = page.locator('.pin.sel');
  await expect(pin).toBeVisible();
  await pin.click();
  await expect(page.locator('.leaflet-popup .pop')).toContainText(ev.distrito);
  await page.locator('.leaflet-popup').getByRole('link', { name: 'Verificar' }).click();
  await expect(page).toHaveURL(new RegExp(`#/verificacion/${ev.id}`));
});

test('Centro de alertas: mover entre bandejas, atajos y persistencia', async ({ page }) => {
  const errores = vigilarErrores(page);
  await page.goto('/#/alertas');
  const cuenta = async k => Number((await page.locator(`[data-bandeja="${k}"] .cuenta-b`).innerText()).replace(/\D/g, ''));
  expect(await cuenta('nueva') + await cuenta('pendiente') + await cuenta('revisada') + await cuenta('descartada')).toBe(EVENTOS.length);
  await page.locator('[data-bandeja="pendiente"]').click();
  const primero = await page.locator('.fila').first().getAttribute('data-id');
  await page.locator('.fila').first().click();
  await page.getByRole('button', { name: 'Marcar revisada' }).click();
  await expect(page.locator('#aviso')).toContainText(primero);
  await expect.poll(() => cuenta('revisada')).toBe(1);
  // Atajo de teclado D = descartar el seleccionado
  await page.locator('body').press('d');
  await expect.poll(() => cuenta('descartada')).toBe(1);
  // Persiste al recargar
  await page.reload();
  await expect.poll(() => cuenta('revisada')).toBe(1);
  await page.locator('[data-bandeja="revisada"]').click();
  await expect(page.locator('.fila').first()).toHaveAttribute('data-id', primero);
  // Filtro: solo cerca de áreas protegidas
  await page.locator('[data-bandeja="pendiente"]').click();
  await page.locator('#ap').check();
  const cerca = EVENTOS.filter(e => e.area_protegida && e.area_protegida.distancia_m <= 5000).length;
  await expect.poll(async () => Number((await page.locator('#lista-n').innerText()).replace(/\D/g, ''))).toBeLessThanOrEqual(cerca);
  expect(Number((await page.locator('#lista-n').innerText()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(cerca - 2);
  expect(errores).toEqual([]);
});

test('Verificación: deslizador y registro del resultado', async ({ page }) => {
  const ev = EVENTOS.find(e => e.evidencia && e.evidencia.completa);
  test.skip(!ev, 'No hay evidencias completas en esta base');
  await page.goto(`/#/verificacion/${ev.id}`);
  const comp = page.locator('.comparador.grande');
  await expect(comp.locator('img')).toHaveCount(2);
  await comp.locator('input[type=range]').fill('20');
  await expect(comp.locator('.lado-despues')).toHaveAttribute('style', /inset\(0px 0px 0px 20%\)|inset\(0 0 0 20%\)/);
  await page.getByLabel('Cambio visible', { exact: true }).check();
  await page.getByLabel('Observación').fill('Prueba automatizada: claro visible en la imagen posterior.');
  await page.getByRole('button', { name: 'Guardar verificación' }).click();
  await expect(page.locator('.v-panel .ejes')).toContainText('Cambio visible');
  await page.reload();
  await expect(page.getByLabel('Cambio visible', { exact: true })).toBeChecked();
});

test('Verificación: estados de búsqueda y fuente externa documentada', async ({ page }) => {
  const base = leer('eventos.json');
  const par = base.eventos.find(e => e.evidencia?.completa);
  const [pendiente, sinEscenas, error, parcial] = base.eventos.filter(e => e.id !== par.id).slice(0, 4);
  pendiente.evidencia = null;
  sinEscenas.evidencia = { estado: 'sin_escenas_aptas', lados: { antes: 'sin_escenas_aptas', despues: 'sin_escenas_aptas' } };
  error.evidencia = { estado: 'error_descarga', lados: { antes: 'error_descarga', despues: 'sin_escenas_aptas' } };
  parcial.evidencia = { antes: par.evidencia.antes, estado: 'parcial', lados: { antes: 'disponible', despues: 'sin_escenas_aptas' } };
  await page.route('**/data/eventos.json', r => r.fulfill({ json: { ...base, eventos: [pendiente, sinEscenas, error, parcial, par] } }));
  await page.goto(`/#/verificacion/${pendiente.id}`);
  await expect(page.locator('#v-grupos button span')).toHaveText(['1', '1', '1', '1', '1']);
  await expect(page.locator('.sin-evidencia.grande')).toContainText('Búsqueda pendiente');
  for (const [evento, texto] of [[sinEscenas, 'Sin escenas aptas'], [error, 'Error al consultar o descargar'], [parcial, 'Evidencia parcial']]) {
    await page.goto(`/#/verificacion/${evento.id}`);
    await expect(page.locator('.sin-evidencia.grande')).toContainText(texto);
  }
  await expect(page.locator('.sin-evidencia.grande img')).toHaveCount(1);
  const cambio = page.getByLabel('Cambio visible', { exact: true });
  await expect(cambio).toBeDisabled();
  await expect(page.getByLabel('Sin cambio visible', { exact: true })).toBeDisabled();
  await page.getByLabel('No evaluable', { exact: true }).check();
  await page.getByRole('button', { name: 'Guardar verificación' }).click();
  await expect(page.locator('.v-panel .ejes')).toContainText('No evaluable');
  const fuente = page.getByLabel('Fuente externa');
  await fuente.fill('   ');
  await expect(cambio).toBeDisabled();
  await fuente.fill('Informe de inspección de campo, 9 dic 2026, ficha 14.');
  await cambio.check();
  await page.getByRole('button', { name: 'Guardar verificación' }).click();
  await page.reload();
  await expect(cambio).toBeChecked();
  await expect(fuente).toHaveValue('Informe de inspección de campo, 9 dic 2026, ficha 14.');
});

test('Verificación: un recorte que falla al cargar impide registrar un cambio por el par', async ({ page }) => {
  const par = EVENTOS.find(e => e.evidencia?.completa);
  await page.route(`**/${par.evidencia.despues.imagen}`, route => route.abort());
  await page.goto(`/#/verificacion/${par.id}`);
  await expect(page.locator('.comparador.grande img')).toHaveCount(2);
  await expect(page.getByLabel('Cambio visible', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('No evaluable', { exact: true })).toBeEnabled();
});

test('Seguimiento: abrir caso, editar, historial y enlace a GitHub sin credenciales', async ({ page }) => {
  const ev = EVENTOS[2];
  await page.goto(`/#/alertas/${ev.id}`);
  await page.getByRole('button', { name: 'Abrir caso' }).click();
  await expect(page).toHaveURL(new RegExp(`#/seguimiento/${ev.id}`));
  await expect(page.locator('.s-cab')).toContainText('CASO-001');
  await page.getByLabel('Responsable').fill('Equipo de prueba');
  await page.getByLabel('Estado del caso').selectOption('En seguimiento');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.locator('.historial')).toContainText('Responsable: Equipo de prueba');
  await expect(page.locator('.historial')).toContainText('Estado: En seguimiento');
  const enlace = page.getByRole('link', { name: 'Publicar como Issue' });
  const href = await enlace.getAttribute('href');
  expect(href).toContain('github.com/MrFengH/cobertura-central/issues/new');
  expect(decodeURIComponent(href.replace(/\+/g, ' '))).toContain(`cc:caso ${ev.id}`);
  expect(href).not.toMatch(/token|access_token/i);
  // Exportación del respaldo local
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar mis datos' }).click()]);
  const contenido = JSON.parse(fs.readFileSync(await descarga.path(), 'utf8'));
  expect(Object.keys(contenido.casos)).toContain(ev.id);
});

test('Análisis: cifras coherentes con los datos publicados e historial', async ({ page }) => {
  await page.goto('/#/analisis');
  const det = RESUMEN.provincias.reduce((a, p) => a + p.detecciones, 0);
  await expect(page.locator('.a-cifras')).toContainText(new Intl.NumberFormat('es-PA').format(det));
  await expect(page.locator('.a-cifras')).toContainText(new Intl.NumberFormat('es-PA').format(EVENTOS.length));
  await expect(page.locator('.a-advertencia')).toContainText('No equivalen a deforestación confirmada');
  await expect(page.locator('.a-sec').filter({ hasText: 'Historial de sincronizaciones' }).locator('tbody tr')).toHaveCount(HISTORIAL.length);
  await expect(page.getByRole('button', { name: 'Imprimir o guardar PDF' })).toBeVisible();
});

test('Modo piloto histórico: datos congelados e independientes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Piloto 2026' }).click();
  await expect(page.locator('#estado-texto')).toContainText('Piloto histórico');
  await expect(page.locator('#cola-n')).toContainText('58 de 58');
  await page.goto('/#/analisis');
  await expect(page.locator('.analisis')).toContainText('21 de 42');
  await page.goto('/#/verificacion/RC-P06');
  await expect(page.locator('.comparador.grande img')).toHaveCount(2);
  await expect(page.locator('.v-base')).toContainText('Cambio visible');
  await page.goto('/#/seguimiento');
  await expect(page.locator('.s-fila')).toHaveCount(8);
  await page.getByRole('button', { name: 'Actual' }).click();
  await expect(page.locator('#estado-texto')).toContainText('Sincronizado');
});

test('Fallo de sincronización (respuesta simulada en la prueba): avisa y conserva la base', async ({ page }) => {
  const real = leer('sincronizacion.json');
  const simulado = { ...real, ultimo_intento: { id: 'S-PRUEBA', fin: new Date().toISOString(), estado: 'fallida', error: 'RuntimeError: Cobertura incompleta (simulado)' } };
  const hist = [{ id: 'S-PRUEBA', inicio: new Date().toISOString(), fin: new Date().toISOString(), estado: 'fallida', error: 'RuntimeError: Cobertura incompleta (simulado)' }, ...HISTORIAL];
  await page.route('**/data/sincronizacion.json', r => r.fulfill({ json: simulado }));
  await page.route('**/data/historial.json', r => r.fulfill({ json: hist }));
  await page.goto('/');
  await expect(page.locator('#estado-texto')).toHaveText('Última sincronización fallida');
  await expect(page.locator('.cola-fila').first()).toBeVisible();
  await page.locator('#btn-notif').click();
  await expect(page.locator('#notif')).toContainText('Sincronización fallida');
  await expect(page.locator('#notif')).toContainText('Se conserva la última base válida');
});

test('Sin cartografía (sin conexión): la bandeja sigue funcionando', async ({ page }) => {
  await page.route('**/vendor/leaflet/leaflet.js', r => r.abort());
  await page.goto('/');
  await expect(page.locator('.mapa-error')).toContainText('No se pudo cargar la cartografía');
  await page.goto('/#/alertas');
  await expect(page.locator('.fila').first()).toBeVisible();
});

test('Tema oscuro opcional y persistente', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tema').click();
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'oscuro');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'oscuro');
});
