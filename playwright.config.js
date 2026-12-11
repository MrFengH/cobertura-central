// Pruebas funcionales y capturas de Cobertura Central: npm test
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'pruebas',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:8643', locale: 'es-PA', timezoneId: 'America/Panama', viewport: { width: 1440, height: 900 } },
  webServer: { command: 'node herramientas/servir.js', url: 'http://127.0.0.1:8643/', env: { PORT: '8643' }, reuseExistingServer: false },
});
