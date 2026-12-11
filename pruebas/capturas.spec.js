// Capturas de todas las vistas en escritorio, proyector (1280×720 y 1024×768) y móvil: npx playwright test capturas
const { test } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ev = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'eventos.json'), 'utf8')).eventos;
const conPar = (ev.find(e => e.evidencia && e.evidencia.completa) || ev[0]).id;
const TAMANOS = { escritorio: [1440, 900], proyector: [1280, 720], proyector_xga: [1024, 768], movil: [390, 844] };
const VISTAS = [
  ['1_monitoreo', `/#/monitoreo/${ev[0].id}`], ['2_alertas', '/#/alertas'], ['3_verificacion', `/#/verificacion/${conPar}`],
  ['4_seguimiento', `/#/seguimiento/${ev[0].id}`], ['5_analisis', '/#/analisis'],
];
const SALIDA = path.join(__dirname, 'capturas');

for (const [nombre, [w, h]] of Object.entries(TAMANOS)) {
  test(`capturas ${nombre}`, async ({ page }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(SALIDA, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    for (const [vista, url] of VISTAS) {
      await page.goto(url);
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(SALIDA, `${nombre}_${vista}.png`), fullPage: nombre === 'movil' || vista === '5_analisis' });
    }
    if (nombre === 'escritorio') {
      await page.goto('/');
      await page.locator('#tema').click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(SALIDA, 'escritorio_6_oscuro.png') });
      await page.locator('#tema').click();
      await page.getByRole('button', { name: 'Piloto 2026' }).click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(SALIDA, 'escritorio_7_piloto.png') });
      await page.goto('/#/analisis');
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(SALIDA, 'escritorio_8_piloto_analisis.png'), fullPage: true });
      await page.goto('/');
      await page.locator('#btn-notif').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SALIDA, 'escritorio_9_notificaciones.png') });
    }
  });
}
