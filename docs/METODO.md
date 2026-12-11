# Método, criterios y limitaciones

## 1. Fuente de detecciones

Las detecciones vienen de las **alertas integradas de perturbación de Global Forest Watch**, que combinan GLAD-L (Landsat), GLAD-S2 (Sentinel-2), RADD (radar Sentinel-1) y DIST-ALERT (OPERA). La capa integrada aporta alertas de perturbación de vegetación. [Ficha de la fuente integrada](https://datasets.wri.org/datasets/integrated-disturbance-alerts)

- Se leen las teselas públicas en zoom 12, donde cada píxel mide unos 38 m.
- Se usan dos capas: una filtrada por fecha, confianza y cobertura arbórea de al menos 30 %, que sirve de máscara, y otra codificada, de la que se obtienen la fecha y la confianza de cada píxel.
- La superficie de una celda es (38 m · cos lat)², unas 0,14 ha.
- GFW publica con unos días de retraso. En la primera sincronización (10 dic 2026) la detección más reciente era del 30 nov 2026.

## 2. Sincronización y detección de novedades

| Situación | Comportamiento |
|---|---|
| Primera carga | Lee los últimos 60 días y los marca como *carga inicial*. Ninguno se presenta como nuevo. |
| Corridas siguientes | Lee desde la última fecha sincronizada menos 30 días de solape, porque GFW añade alertas con fecha atrasada. |
| GFW no publicó una versión nueva | GFW queda como *sin cambios*. Se mantiene la base de detecciones y se buscan evidencias Sentinel-2 para los eventos elegibles. |
| Misma detección leída de nuevo | No se duplica. El identificador es `x.y.píxel.fecha`. |
| Sube la confianza de una detección | Se actualiza el registro y se cuenta como *actualizada*, no como nueva. |
| Falla una tesela o la red de GFW | GFW queda como *fallida* y se conserva la última base de detecciones válida. Sentinel-2 usa los eventos ya publicados. El workflow abre o comenta un único Issue `sync-fallida` y lo cierra al recuperarse. |
| Retención | Se descartan las detecciones de más de 180 días. |

**Verificado con datos reales:**

| Corrida | Resultado |
|---|---|
| Carga inicial (10 dic 2026) | 25 221 detecciones y 1505 eventos. |
| Segunda corrida | *Sin cambios*, porque GFW seguía en `v20261210`. |
| Tercera corrida forzada con los mismos datos | 0 detecciones nuevas, 0 actualizadas, y los mismos identificadores de evento. |

El 10 de diciembre de 2026 a las 21:08, hora de Panamá, falló la descarga de la tesela de GFW `12/1128/1963` con HTTP 502. La última base válida siguió disponible. La corrida siguiente terminó a las 21:12, recuperó la sincronización con `v20261210` y conservó 25 221 detecciones y 1505 eventos. El fallo y la recuperación figuran en el historial operativo. [Fallo real](https://github.com/MrFengH/cobertura-central/actions/runs/48695798964) · [Recuperación](https://github.com/MrFengH/cobertura-central/actions/runs/48696015779)

## 3. Posibles eventos

Las detecciones se unen en grupos si están a menos de **100 m** y a menos de **14 días** entre sí. Un grupo es un *posible evento* si suma **al menos 0,5 ha**, el área mínima de bosque de la FAO, o si alguna de sus detecciones tiene confianza máxima.

Las demás son *detecciones aisladas*: se cuentan en las estadísticas pero no entran en la bandeja, para no saturarla.

El identificador del evento (`EV-xxxxxxxx`) se deriva de su detección más antigua, así que se mantiene entre corridas.

## 4. Prioridad operativa (0–100)

| Componente | Peso | Cálculo | Por qué |
|---|---|---|---|
| Confianza satelital | 35 % | nominal 0, alta 0,5, máxima 1 | En el piloto, 7 de 7 alertas de confianza alta mostraron cambio visible, frente a 14 de 35 nominales. |
| Tamaño | 25 % | escala logarítmica: 0,14 ha da 0 y 10 ha o más da 1 | Un evento grande tiene más impacto y es más fácil de verificar con imágenes de 10 m. |
| Área protegida | 20 % | 1 dentro; baja linealmente hasta 0 a 5 km | La pérdida en un área protegida o su zona de amortiguamiento tiene implicaciones legales y ecológicas mayores. |
| Recencia | 20 % | 1 hoy; 0 a los 60 días | Una alerta temprana pierde utilidad con el tiempo. |

Bandas de prioridad: **alta** de 60 a 100, **media** de 35 a 59, **baja** por debajo de 35. Los pesos son un criterio del equipo, no una calibración estadística, y deben revisarse con los resultados de verificación.

## 5. Áreas protegidas

Se usa la **World Database on Protected Areas (WDPA)**, de UNEP-WCMC e IUCN, mediante su servicio ArcGIS público. Tiene 89 polígonos de Panamá, de los cuales 33 son terrestres o costeros dentro de la región o cerca de ella.

Limitaciones:
- La WDPA puede diferir de los límites oficiales del SINAP que publica MiAMBIENTE. Para uso oficial deben contrastarse con la capa del Ministerio de Ambiente.
- Su licencia permite el uso no comercial con atribución.
- La geometría está simplificada a unos 40 m.

## 6. Evidencia Sentinel-2

El flujo automático busca pares de imágenes para un máximo de **40 eventos por día**, primero los nuevos de esa corrida y luego los de mayor prioridad. La búsqueda se ejecuta con la base de eventos disponible y es independiente de la actualización de GFW. La carga masiva local usa la misma búsqueda y conserva los recortes existentes.

- Las escenas se buscan en el catálogo STAC público de Earth Search y se examinan desde la fecha más próxima a la ventana de interés. Cada intento puede leer hasta 24 candidatas nuevas por lado por defecto. La carga local permite hasta 60. Si falla la lectura de una escena se continúa con las demás. La caché reutiliza consultas mensuales del catálogo entre eventos vecinos y conserva los descartes de calidad para el mismo centro.
- **Imagen anterior:** de 122 a 30 días antes de la primera detección.
- **Imagen posterior:** hasta 92 días después de la última detección.
- Una escena se acepta si al menos el 80 % de una ventana de 640 m y el 95 % de su centro están despejados, según la clasificación, la banda azul y la probabilidad de nubes cuando existe un recorte público de esta última.
- La aplicación distingue búsqueda pendiente, búsqueda sin escenas aptas, error de consulta o descarga, evidencia parcial y par completo. La ficha muestra el motivo por cada lado cuando está registrado. Se enlaza a EO Browser y GFW para ampliar la búsqueda.
- Los eventos incompletos son elegibles cada 5 días, con un máximo de 8 búsquedas sin errores. Los errores de descarga quedan registrados y se pueden reintentar. Un lado cuya ventana todavía no abrió o para el que quedan candidatas por revisar se muestra como pendiente.

En la primera carga se obtuvieron 3 pares completos y 11 eventos con solo la imagen anterior. Por ejemplo, en EV-8E455582 (Mariato) se ve bosque el 9 ago 2026 y claros el 24 nov 2026.

## 7. Cuatro fechas distintas

La aplicación distingue cuatro fechas:
- detección satelital (primera y última);
- imagen anterior y posterior;
- procesamiento (la corrida que lo encontró);
- sincronización.

## 8. Verificación y validación del piloto

- El resultado de verificación lo registra una persona y describe ese sitio. **No mide la precisión del sistema.** Los eventos verificados no son aleatorios, porque se eligen por prioridad.
- Para registrar *cambio visible* o *sin cambio visible* deben cargar ambos recortes Sentinel-2, o el revisor debe documentar una fuente externa que sustente la comparación. La referencia queda guardada con el resultado. Se puede registrar *no evaluable* con cualquier disponibilidad de imágenes.
- La **validación del piloto** (feb–abr 2026) revisó 50 alertas aleatorias con Sentinel-2 en Google Earth Engine:
  - 21 de 42 evaluables mostraron cambio visible.
  - Por confianza: alta 7 de 7, nominal 14 de 35.
  - **La revisión visual fue asistida por IA y está pendiente de confirmación por el equipo.**
- Los 8 casos dirigidos del piloto se eligieron a propósito y no son una muestra.

## 9. Coordinación con GitHub Issues

- Cada caso puede publicarse como Issue mediante un enlace prellenado. El Issue lleva una marca oculta `<!-- cc:caso EV-… -->`.
- El workflow lee esos Issues y escribe `data/casos.json` con el estado (etiquetas `estado:*` o Issue cerrado), los responsables y los comentarios.
- Si dos Issues marcan el mismo evento, la aplicación avisa del duplicado.
- Las notificaciones automáticas se registran en `data/notificaciones.json`, de modo que un evento nunca se notifica dos veces.
- Los casos, revisiones y verificaciones hechos en la aplicación se guardan **en el navegador** (`localStorage`). Para compartirlos se usa el Issue o la exportación JSON. No hay un servidor con cuentas de usuario.

## 10. Limitaciones conocidas

- GitHub desactiva los workflows programados tras 60 días sin actividad en el repositorio público. Los commits diarios del propio workflow cuentan como actividad, pero conviene revisarlo.
- El cron de GitHub puede retrasarse en horas de alta demanda.
- La resolución de 38 m del zoom 12 agrega los píxeles de 10 m de GLAD-S2 y RADD.
- El mapa de detecciones (teselas de GFW), los mapas base y los enlaces externos requieren conexión. Si la cartografía no carga, la bandeja sigue funcionando.
- Esri World Imagery es un mapa base de referencia. Sus fechas de captura pueden variar entre lugares y las imágenes pueden quedar desactualizadas.
- Los distritos son los de geoBoundaries (32 en la región) y pueden no coincidir con divisiones administrativas recientes.
