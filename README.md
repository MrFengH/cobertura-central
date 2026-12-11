# Cobertura Central

Sistema de **alerta temprana de pérdida forestal** para Veraguas, Coclé, Herrera y Los Santos (Panamá), construido sobre datos satelitales públicos.

Aplicación: https://mrfengh.github.io/cobertura-central/

## Qué hace

1. **Sincroniza cada día** (GitHub Actions, 11:00 UTC) las alertas integradas de perturbación de Global Forest Watch para la región (GLAD-L, GLAD-S2, RADD y DIST-ALERT).
2. **Detecta lo nuevo.** Compara con la base anterior: solo cuenta como nueva una detección que antes no existía. La primera carga histórica nunca se presenta como nueva, y repetir la sincronización con los mismos datos no crea duplicados.
3. **Agrupa y prioriza.** Une las detecciones cercanas en *posibles eventos de pérdida forestal* y les asigna una prioridad operativa de 0 a 100. La prioridad combina confianza, tamaño, cercanía a un área protegida y recencia.
4. **Busca evidencia.** El flujo diario busca recortes Sentinel-2 antes y después para hasta **40 eventos** elegibles, incluso si GFW mantiene la misma versión. En una ejecución del 10 de diciembre de 2026, una tesela de GFW devolvió HTTP 502 y se conservó la última base válida. La siguiente corrida recuperó la sincronización con `v20261210`. [Fallo](https://github.com/MrFengH/cobertura-central/actions/runs/48695798964) · [Recuperación](https://github.com/MrFengH/cobertura-central/actions/runs/48696015779)
5. **Notifica.** Muestra un centro de notificaciones en la aplicación. Además puede abrir un Issue de GitHub por corrida cuando aparecen eventos de prioridad alta; GitHub lo envía por correo a quienes siguen el repositorio.
6. **Apoya la respuesta.** Ofrece bandejas de triaje, verificación visual, casos de seguimiento con responsable y decisión, y un reporte imprimible.

## Los cinco módulos

| Módulo | Para qué sirve |
|---|---|
| **Monitoreo** | Mapa con las detecciones de GFW, los límites distritales y las áreas protegidas, junto a una cola de eventos por prioridad. El mapa base satelital de Esri sirve de referencia y puede estar desactualizado. |
| **Alertas** | Bandejas *Nuevas*, *Pendientes*, *Revisadas* y *Descartadas*, con filtros y atajos de teclado (↑↓, R, D, V). |
| **Verificación** | Comparador antes/después de Sentinel-2. Para registrar *cambio visible* o *sin cambio visible*, deben cargar los dos recortes o el revisor debe documentar una fuente externa. *No evaluable* está disponible en todos los casos. |
| **Seguimiento** | Casos con estado, responsable, decisión, próximo paso e historial. Un caso puede publicarse como Issue de GitHub. |
| **Análisis** | Reporte del período: detecciones por semana y confianza, provincias, distritos, prioridades, verificación e historial de sincronizaciones. Se puede imprimir o guardar en PDF. |

El interruptor **Actual / Piloto 2026** cambia a los datos congelados del piloto (feb–abr 2026). Ese modo incluye la validación de 50 alertas aleatorias y los 8 casos dirigidos.

## Qué significa cada cosa

| Término | Significado |
|---|---|
| Detección satelital | Una celda de unos 38 m en la que GFW detectó perturbación de la cobertura arbórea. |
| Posible evento | Grupo de detecciones a menos de 100 m y 14 días entre sí que suma al menos 0,5 ha, o que tiene confianza máxima. |
| Confianza satelital | La que asigna GFW: nominal, alta o máxima. **No la calcula este sistema.** |
| Prioridad operativa | Criterio propio para decidir qué revisar primero. No es una probabilidad de deforestación. |
| Resultado de verificación | Lo que un revisor ve en las imágenes. |
| Caso de seguimiento | Una acción coordinada sobre un evento. |

Las hectáreas con alerta **no son deforestación confirmada**. El detalle del método, los criterios y las limitaciones está en [docs/METODO.md](docs/METODO.md).

## Estructura

| Carpeta | Contenido |
|---|---|
| `index.html`, `css/`, `js/`, `vendor/leaflet/` | Aplicación web estática, sin dependencias externas de JavaScript. |
| `data/` | Datos publicados por la sincronización: `eventos.json`, `resumen.json`, `sincronizacion.json`, `historial.json`, `casos.json`, límites y áreas protegidas. El estado interno está en `data/estado/`. |
| `data/piloto/` | Datos congelados del piloto, su informe PDF, su GeoJSON y sus imágenes. |
| `evidencias/` | Recortes Sentinel-2 generados automáticamente. |
| `sync/` | Motor de sincronización en Python y sus pruebas. |
| `.github/workflows/sincronizar.yml` | Automatización diaria. |
| `earth_engine/` | Scripts de la validación de 50 alertas y su CSV. |
| `procesamiento/` | Scripts originales del piloto. |
| `pruebas/` | Pruebas funcionales de Playwright y capturas. |
| `legado/` | Panel original de una sola página, conservado como referencia. |
| `docs/` | Método, y la auditoría y las propuestas visuales del rediseño. |

## Uso local

```powershell
npm install
npm run servir            # http://localhost:8642
```

Para sincronizar manualmente se necesita Python 3.12 o superior:

```powershell
py -m pip install -r sync/requirements.txt
py sync/test_sincronizacion.py
py sync/sincronizar.py            # usa --forzar para repetir aunque GFW no haya publicado una versión nueva
```

Para cargar evidencias en la base local sin consultar GFW:

```powershell
py sync/evidencias.py
py sync/evidencias.py --limite 100 --trabajadores 6 --max-escenas 36
```

Sin `--limite` se recorren todos los eventos elegibles. Por defecto se usan 4 trabajadores y hasta 24 lecturas nuevas por lado. Se pueden configurar de 1 a 12 trabajadores y de 1 a 60 lecturas. El comando actualiza `data/eventos.json` y guarda recortes en `evidencias/`. Para reanudar, vuelve a ejecutar el mismo comando. Los avances se guardan cada 10 eventos y la caché local queda en `.cache-sentinel/`. `--sin-espera` permite adelantar un reintento por día para eventos incompletos. La sincronización diaria mantiene su propio tope de 40.

Para las pruebas funcionales y las capturas (escritorio, proyector y móvil):

```powershell
npx playwright install chromium
npm test
```

## Credenciales

La página no contiene tokens. Los Issues se abren con un enlace prellenado y cada persona inicia sesión en GitHub. El workflow solo usa el `GITHUB_TOKEN` temporal que GitHub le entrega. Las fuentes (teselas de GFW, STAC de Sentinel-2 y servicio WDPA) no requieren clave.

## Fuentes

- Alertas integradas de perturbación (GLAD-L, GLAD-S2, RADD y DIST-ALERT), CC BY 4.0. [Ficha de la fuente integrada](https://datasets.wri.org/datasets/integrated-disturbance-alerts)
- Sentinel-2 L2A: Copernicus, mediante Earth Search (Element 84).
- Áreas protegidas: WDPA (UNEP-WCMC e IUCN), con uso no comercial y atribución.
- Límites distritales: geoBoundaries.
- Mapas base: Esri World Imagery, OpenTopoMap y OpenStreetMap.
