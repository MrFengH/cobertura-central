# Cobertura Central: auditoría, viabilidad técnica y propuestas visuales

Fecha: 10 de diciembre de 2026. Fase 1 del rediseño. Ningún cambio de esta fase está publicado en GitHub.

---

## 1. Auditoría de la versión actual

### 1.1 Arquitectura

| Hallazgo | Consecuencia |
|---|---|
| Un único `Deforestacion_Provincias_Centrales.html` de unos 650 KB. Contiene CSS, JavaScript, todos los datos (tres líneas JSON de hasta 300 KB) y las imágenes del piloto en base64. | Cualquier cambio de datos obliga a editar el código. No se puede actualizar automáticamente ni revisar cambios con Git de forma legible. |
| Los datos son un corte fijo, del 1 de febrero al 30 de abril de 2026. No hay ningún proceso que los actualice. | El producto describe el pasado: funciona como un reporte histórico, no como un sistema de alerta. Este es el problema principal que señalaste. |
| Los scripts de `procesamiento/` tienen el período y la versión escritos a mano (`START`, `END`, `VERSION='v20261210'`), dependen de GDAL y de una carpeta `trabajo/` local, y se ejecutan a mano. | Se pueden reutilizar para la automatización (ver 3.1), pero hay que parametrizarlos. |
| Los casos se guardan en `localStorage`. | Cada navegador tiene su propia copia. El equipo no comparte estados ni historial. |
| El código todavía incluye un modo de datos simulados (`demo`) que se activa si faltan los datos del piloto. | Hay riesgo de mostrar datos inventados. Hay que eliminarlo o aislarlo. |

### 1.2 Interfaz

- **El mapa es un dibujo esquemático en `<canvas>`**: sin mapa base, sin zoom ni desplazamiento, sin agrupación de puntos y sin acceso por teclado (la lista lateral es la única alternativa accesible).
- **La jerarquía responde a un informe, no a una operación.** El primer nivel son cifras agregadas y un ranking. No existe una cola de trabajo con alertas por atender, ni un estado de "nueva / pendiente / revisada / descartada".
- **No se muestra el estado de la fuente de datos**: no hay fecha de sincronización, versión de la fuente ni historial de actualizaciones.
- **La verificación vive dentro del formulario del caso.** Ver las imágenes exige abrir un caso, y no hay comparación interactiva.
- **Hay solo dos vistas** (Mapa y alertas, Casos de seguimiento). El análisis, la verificación y la bandeja de alertas están mezclados en columnas laterales.
- **Estética de tarjetas redondeadas genéricas.** Los cambios de la iteración anterior fueron cosméticos y no tocaron estos problemas de estructura.

### 1.3 Rigor científico

| Problema | Dónde aparece | Corrección propuesta |
|---|---|---|
| "Hectáreas con alerta" se puede leer como deforestación confirmada. | Ranking y mapa de calor. | Etiqueta fija: "ha representadas por celdas con alerta; no equivalen a deforestación confirmada". |
| El porcentaje de cambios visibles se presentaba como "Alertas confirmadas". | Panel de validación. | Llamarlo "cambio visible en la muestra evaluable" y aclarar que no mide la precisión del sistema. |
| Se mezclan la confianza satelital, la prioridad y el resultado de verificación. El ranking ordena solo por hectáreas. | Lista de alertas y ranking. | Mostrar tres ejes separados en cada alerta: confianza satelital, prioridad operativa y resultado de verificación. |
| El criterio de prioridad prometido en la propuesta del grupo (hectáreas, confianza y cercanía a áreas protegidas) no está implementado. | — | Fórmula explícita (ver 3.4). |
| Solo existe la fecha de detección. | Toda la app. | Distinguir cuatro fechas: detección, adquisición de las imágenes, procesamiento y sincronización. |
| RC-P06 figura con confianza "máxima" en las teselas de GFW, pero el asset de Earth Engine muestra valores 2 y 3 en ese punto. | Piloto. | Documentarlo como diferencia de versión o de producto (`gfw_integrated_dist_alerts` frente a `gfw_integrated_alerts`). |
| La revisión de las 50 alertas fue visual y asistida por IA. | Validación. | Mantener la etiqueta "pendiente de confirmar por el equipo" hasta que alguien la revise. |

---

## 2. Referencias visuales

Estas referencias provienen de conocimiento previo de estas plataformas. No hice una navegación nueva en esta fase.

| Referencia | Qué se toma |
|---|---|
| **Global Forest Watch** (mapa) | Mapa como lienzo principal, capas a la izquierda y análisis a la derecha. La confianza de la alerta se representa por intensidad de color. |
| **MapBiomas Alerta** (Brasil) | La alerta validada es la unidad de trabajo. Cada una tiene una ficha con imágenes de antes y después, fechas y un informe. Separa la detección de la validación. |
| **Planet Explorer / Sentinel Hub EO Browser** | Comparador de imágenes con deslizador y fechas de adquisición visibles. |
| **Centros de operaciones (Esri Operations Dashboard, NOC)** | Cola de eventos ordenada por prioridad, estado del sistema siempre visible y alta densidad. |
| **Copernicus EMS, cartografía de emergencia** | Láminas con marco, leyenda, fuente y fecha: rigor cartográfico listo para imprimir. |
| **Clientes de correo y de tickets (bandejas de triage)** | Tres paneles (bandejas, lista, detalle) y acciones de estado con un clic. |

---

## 3. Viabilidad técnica de la Fase 2: actualización periódica

### 3.1 Pruebas hechas hoy (10 dic 2026)

| Recurso | Resultado | Implicación |
|---|---|---|
| Teselas GFW `tiles.globalforestwatch.org/gfw_integrated_dist_alerts/latest/...` | **Redirección 307 a `v20261210`**, sin clave | Detectar una versión nueva de la fuente cuesta una petición HTTP. `regional.py` ya decodifica estas teselas. |
| Teselas `v20261210/dynamic/12/...` con fechas nov–dic 2026 | **200, PNG**, sin clave | Se pueden consultar detecciones recientes con los scripts existentes. |
| GFW Data API (`data-api.globalforestwatch.org`) | Metadatos sin clave. Las **consultas devuelven 403 sin clave** | Para consultas SQL con puntos, fecha y confianza hace falta una clave gratuita, guardada como *secret* de GitHub. |
| Catálogo Sentinel-2 Earth Search (`earth-search.aws.element84.com/v1`) | **200**, sin clave | `imagery.py` ya genera recortes de antes y después desde aquí, así que se pueden automatizar. |

**Conclusión:** la actualización periódica es viable con GitHub Actions y GitHub Pages, sin servidor propio y sin credenciales obligatorias.

### 3.2 Diseño del flujo automatizado

```
GitHub Actions (cron diario, 06:00 Panamá) ──► scripts Python
  1. Resolver la versión vigente de la fuente (redirección de /latest)
  2. Si no cambió desde la última sincronización → registrar "sin cambios" y terminar
  3. Descargar las teselas del área para la ventana [última fecha procesada − 30 días, hoy]
  4. Extraer las detecciones (píxel, fecha, confianza) dentro de la máscara de bosque
  5. Deduplicar y agrupar → asignar prioridad → generar recortes Sentinel-2 de las nuevas
  6. Validar la salida → recién entonces reemplazar data/*.json y hacer commit
GitHub Pages ──► publica la página y los data/*.json actualizados
```

- **Identificar alertas nuevas.** Cada detección se identifica por su píxel (longitud y latitud redondeadas al centro de la celda) más la fecha de detección. Es la misma clave que usa hoy el panel (`alertKey`). Una detección es nueva si su clave no estaba en la base anterior.
- **Evitar duplicados.** GFW puede subir la confianza de una alerta en días posteriores (de nominal a alta). En ese caso se **actualiza** el registro existente: se guardan `primera_vez`, `ultima_vez` y el historial de confianza, sin crear un registro nuevo. La ventana de 30 días hacia atrás cubre esas revisiones tardías.
- **Agrupar detecciones cercanas.** Las celdas a menos de unos 100 m entre sí y con menos de 14 días de diferencia forman un "evento" (enlace simple con `scipy.cKDTree`, que ya usan los scripts). La bandeja muestra eventos, con su número de celdas, su superficie y su fecha más temprana. Los umbrales quedan documentados y se pueden ajustar.
- **Si falla la actualización, se conserva la última base válida.** El script escribe en una carpeta temporal y comprueba el esquema, los conteos y los rangos de coordenadas y fechas. Solo si todo pasa reemplaza `data/alertas.json`. Si algo falla, solo actualiza `data/sincronizacion.json` con el intento, el error y el estado "fallida", y la página muestra la última base válida con un aviso.
- **Historial de actualizaciones.** `data/historial.json` guarda una línea por ejecución: fecha, versión de la fuente, nuevas, actualizadas, estado y duración.
- **Las cuatro fechas** quedan separadas en los datos: detección (GFW), adquisición de las imágenes (escenas Sentinel-2), procesamiento (ejecución) y sincronización (commit publicado).
- **Límite conocido:** GitHub desactiva los workflows programados tras 60 días sin actividad en el repositorio. Los commits del propio workflow cuentan como actividad, pero si un día no hay cambios no se hace commit. El panel lo hará visible: si la última sincronización exitosa tiene más de 3 días, la fuente se marca como "desactualizada".

### 3.3 Estados de revisión y casos compartidos

GitHub Pages es estático: la página no puede escribir en el repositorio sin una credencial, y poner un token en la página lo expondría.

| Opción | Infraestructura | Recomendación |
|---|---|---|
| Estados (revisada, descartada) en `localStorage`, con exportar e importar en JSON | Ninguna | Base mínima |
| **"Abrir caso" crea un Issue de GitHub con un enlace prellenado** (`/issues/new?title=…&body=…`). El usuario inicia sesión en GitHub por su cuenta. | Ninguna, y no expone credenciales | **Recomendada:** el equipo comparte casos, responsables (asignados), estados (etiquetas) e historial (comentarios) |
| Base de datos (Supabase o Firebase) | Servicio externo y cuentas | Solo si el proyecto continúa después del curso |

### 3.4 Prioridad operativa: criterio explícito

`Prioridad (0–100) = 35 % confianza satelital + 25 % tamaño del evento + 20 % cercanía a área protegida + 20 % recencia`

| Criterio | Justificación |
|---|---|
| **Confianza satelital** (nominal 0, alta 0,5, máxima 1) | En la muestra aleatoria se observó cambio visible en 7 de 7 alertas de confianza alta y en 14 de 35 de confianza nominal. La muestra es pequeña y la revisión fue asistida por IA, así que se usa como indicio, no como calibración. |
| **Tamaño del evento** (hectáreas del grupo, escala logarítmica) | Las celdas aisladas suelen ser ruido o cambios pequeños. Los grupos grandes justifican una visita. |
| **Cercanía a área protegida** (0 si está a más de 5 km, 1 si está dentro) | Ya figuraba en la propuesta del grupo. Requiere la capa WDPA o SINAP de Panamá, que se descarga una vez y se guarda simplificada en el repositorio. |
| **Recencia** (decae a 0 en 60 días) | Una alerta temprana pierde valor si se atiende tarde. |

En los prototipos se usa una versión **provisional** (60 % confianza + 40 % hectáreas del distrito), porque el piloto no tiene datos de grupos ni de áreas protegidas. Los prototipos lo indican en pantalla.

### 3.5 Notificaciones

| Vía | Credenciales | Viabilidad |
|---|---|---|
| **Centro de notificaciones en la página**: "N alertas nuevas desde tu última visita", calculado con `historial.json` y `localStorage` | Ninguna | Sí |
| **Issue automático** creado por el workflow con `GITHUB_TOKEN` cuando hay alertas de prioridad alta. GitHub avisa por correo a quienes siguen el repositorio. | Solo el token propio del workflow, que nunca sale de Actions | **Sí, y es la recomendada para enviar correo** |
| Correo SMTP directo (por ejemplo, una contraseña de aplicación de Gmail en *Secrets*) | Una credencial guardada en *Secrets* cifrados, nunca en la página | Viable, pero requiere crear y custodiar la credencial |

### 3.6 Mapa

**Recomendación: Leaflet.** Es más simple que MapLibre: pesa unos 40 KB, usa teselas raster y tiene el complemento `Leaflet.markercluster`. MapLibre exige teselas vectoriales y un estilo, algo que este proyecto no necesita.

- **Capas base:** imagen satelital (Esri World Imagery, con atribución), topográfica (OpenTopoMap) y OSM.
- **Capas de datos:** límites distritales (los GeoJSON reales del piloto), alertas agrupadas, eventos y, opcionalmente, las propias teselas de alertas de GFW como capa ráster.
- **Sin conexión,** el mapa vuelve a mostrar el contorno de los distritos (el mismo SVG de los prototipos) con un aviso.

### 3.7 Arquitectura propuesta

```
index.html                 ← aplicación (cinco módulos)
css/app.css
js/                        ← módulos: datos, mapa, bandeja, verificacion, seguimiento, analisis
data/alertas.json          ← generado por Actions
data/sincronizacion.json   ← estado real de la fuente y última sincronización exitosa
data/historial.json
data/piloto/…              ← piloto histórico (modo independiente, sin cambios)
img/casos/*.jpg            ← recortes Sentinel-2 (fuera del HTML)
procesamiento/             ← scripts parametrizados (fechas y versión por argumentos)
.github/workflows/sincronizar.yml
tests/                     ← Playwright
```

---

## 4. Las tres propuestas visuales

Las tres son navegables y usan **solo datos reales**: los 32 distritos con sus hectáreas, las 58 alertas revisadas (8 del piloto y 50 de la muestra aleatoria) y las imágenes reales de RC-P06 en el comparador. Ninguna muestra detecciones nuevas, porque la sincronización todavía no existe, y las tres lo dicen en pantalla. Los módulos que aún no se construyen aparecen desactivados.

Para verlas: `node propuestas/servir.js` y abrir `http://localhost:8642/propuestas/`.

### A · Sala de operaciones (`A_sala_de_operaciones.html`)
Tema oscuro y denso, inspirado en centros de operaciones. La cola de alertas por prioridad está a la izquierda, el mapa en el centro y la ficha con el comparador a la derecha. Abajo hay un histograma semanal, y el estado de la fuente se ve siempre en la barra superior. Navegable: Monitoreo, Alertas (tabla) y Verificación.
- **A favor:** es la que más "se siente" como un sistema de alerta, y la densidad permite operar sin cambiar de pantalla.
- **En contra:** el tema oscuro se lava en un proyector de aula, y los reportes impresos necesitarían otro estilo.

### B · Atlas de campo (`B_atlas_de_campo.html`)
Tema claro con aspecto de papel y tipografía editorial con serifas. El mapa es una "lámina" cartográfica con marco, rótulo y convenciones, y a su lado hay un registro numerado de alertas. Navegable: Centro de monitoreo y Verificación.
- **A favor:** es la más rigurosa como documento, la mejor para imprimir y presentar, y explica bien qué significa cada cifra.
- **En contra:** se lee como una publicación. Es la que menos transmite "operación en curso" y la que peor encaja con el problema 1.

### C · Bandeja de triage (`C_bandeja_de_triage.html`)
Tema claro y neutro de herramienta de trabajo, con tres paneles: bandejas (Nuevas, Pendientes, Revisadas, Descartadas), lista y detalle con comparador, minimapa y los tres ejes separados. Las acciones mueven alertas entre bandejas de verdad, aunque el prototipo no guarda los cambios. La bandeja "Nuevas" está vacía y explica por qué.
- **A favor:** resuelve directamente el flujo de una alerta (llega, se revisa y se descarta o se convierte en caso), es legible en un proyector y escala bien a muchas alertas.
- **En contra:** el mapa queda en segundo plano en este módulo, así que necesita el Centro de monitoreo para dar el contexto espacial.

### Recomendación
**Usar C como base visual y de interacción, y adoptar la composición de A en el Centro de monitoreo:** mapa protagonista, cola y estado de la fuente visibles, todo con la paleta clara de C. De B tomaría el estilo de lámina para el reporte imprimible del módulo de Análisis. Así el sistema se ve operativo, se presenta bien en clase y en video, e imprime con rigor.

---

## 5. Lo que necesito de ti para seguir

1. **Elegir una dirección** (A, B, C o la combinación recomendada).
2. **Clave de la GFW Data API:** decidir si la creamos, o si usamos solo teselas sin clave (viable, pero más lento).
3. **Notificaciones:** confirmar que bastan los Issues automáticos de GitHub con aviso por correo, o si quieres SMTP con una credencial propia.
4. **Casos compartidos:** confirmar los Issues de GitHub como registro de casos.

Nada de esta fase se subió a GitHub.
