# Cobertura Central

Sistema piloto de seguimiento de alertas de deforestación en **Veraguas, Coclé, Herrera y Los Santos, Panamá**.

## 1. Problema y objetivo

Una alerta satelital señala un posible cambio en la vegetación. Para darle seguimiento, un equipo necesita ubicarla, decidir qué sitio revisar primero, comparar imágenes y dejar constancia de la decisión.

**Objetivo del sistema:** concentrar ese flujo en un panel. El mapa muestra dónde se detectaron las alertas, el ranking orienta la priorización y la ficha conserva la evidencia, el responsable y el próximo paso.

| Módulo | Qué permite hacer |
|---|---|
| **Mapa de alertas** | Consultar puntos con coordenadas, distrito, fecha y confianza. Filtrar por provincia, período y confianza. |
| **Ranking distrital** | Ordenar 32 distritos por la superficie representada por sus celdas con alerta. |
| **Seguimiento** | Abrir una ficha, registrar un responsable y editar el estado, el resultado visual, la decisión y el próximo paso. |
| **Mapa de calor distrital** | Colorear cada distrito según las hectáreas con alerta, de verde (menos) a café rojizo (más). |
| **Validación de alertas** | Ver cuántas alertas revisadas muestran un cambio visible, el porcentaje confirmado y el resultado por provincia. Se actualiza al editar los casos. |
| **Reporte del período** | Generar un reporte imprimible o en PDF con la superficie por provincia, los 10 distritos prioritarios, las alertas con coordenadas, fecha y confianza, y el resumen de validación. Respeta el filtro de provincia. |
| **Evidencia e informe** | Comparar imágenes anteriores y posteriores a la alerta, consultar las escenas originales e imprimir la ficha o guardarla como PDF. |

## 2. Qué incluye el ZIP

| Archivo o carpeta | Contenido |
|---|---|
| `Deforestacion_Provincias_Centrales.html` | Panel final y código fuente HTML, CSS y JavaScript. Incluye el mapa, los datos iniciales y las imágenes del piloto. |
| `Cobertura_Central_Piloto.geojson` | Archivo interoperable con 32 polígonos distritales y 8 puntos revisados. Incluye los valores del ranking y referencias a escenas Sentinel-2. |
| `Cobertura_Central_Informe_Piloto.pdf` | Ficha del caso RC-P06, resultados de los ocho casos y resumen del método. |
| `earth_engine/` | Scripts de Google Earth Engine para validar una muestra aleatoria de 50 alertas con imágenes Sentinel-2 y para exportar el resumen regional, los resultados de la validación (`validacion_50.csv`) e instrucciones de uso. |
| `procesamiento/` | Scripts de Python para descargar los límites, repetir el análisis distrital y preparar y verificar los recortes de Sentinel-2. |
| `README.md` | Esta guía. |

## 3. Cómo iniciar en Windows

1. Descarga el ZIP, haz clic derecho y selecciona **Extraer todo**.
2. Abre la carpeta **Cobertura_Central** y haz doble clic en el archivo HTML. Puedes abrirlo también desde Chrome o Edge con **Ctrl + O**.
3. Comprueba que aparezca la etiqueta **Piloto · Alertas satelitales**. El mapa, el ranking y las ocho revisiones vienen cargados.
4. Abre el PDF incluido si deseas consultar los resultados del corte original.

El panel y las imágenes incorporadas funcionan sin conexión. Para consultar las escenas originales, seguir enlaces de evidencia externos o volver a descargar datos satelitales, necesitas acceso a internet.

## 4. Cómo usar el sistema

### Consultar el mapa y el ranking

- En **Mapa y alertas**, elige una provincia o deja el filtro en **Todas**. Puedes acotar los puntos del mapa con fechas y nivel de confianza.
- Selecciona un punto en el mapa o pulsa **Ver** desde **Alertas visibles**. La tarjeta inferior muestra la ubicación, la fecha, la confianza y las coordenadas.
- El ranking está calculado para el período indicado debajo de la tabla. Cambia con el filtro de provincia. Los filtros de fecha y confianza actúan sobre los puntos visibles. Para recalcular el ranking con otro período o nivel de confianza, necesitas una nueva base procesada.

### Abrir o actualizar un caso

1. Selecciona una alerta y pulsa **Abrir caso**. Si ya tiene ficha, aparecerá **Ver caso**.
2. En **Casos de seguimiento**, consulta las imágenes de la ficha. El círculo marca el centro aproximado de la celda.
3. Registra el **responsable**, el **resultado visual**, la **decisión**, las **observaciones** y el **próximo paso**.
4. Usa el estado para indicar si el caso está **Pendiente**, **En revisión**, **En seguimiento** o **Cerrado**. El responsable se registra como texto en esta versión.
5. Pulsa **Guardar cambios**. Si quieres recuperar los valores anteriores al guardado, usa **Descartar cambios**.
6. Para aportar imágenes externas, abre **Agregar enlaces de imágenes** e indica una URL directa y la fecha de cada imagen. Puedes adjuntar una referencia general en **Enlace de evidencia**.

Una alerta identifica su caso mediante sus coordenadas y fecha. Al seleccionarla de nuevo, el panel vuelve a abrir la ficha vinculada. Las ediciones se guardan en el almacenamiento local del navegador. Para continuar con los registros que agregaste, usa el mismo navegador, perfil y ubicación del HTML. Los cambios del panel se imprimen desde la ficha y el PDF incluido conserva los resultados originales.

### Guardar una ficha como PDF

Pulsa **Imprimir ficha guardada** y después **Imprimir o guardar PDF**. En el cuadro de impresión de Chrome o Edge, elige **Guardar como PDF**.

### Importar otro archivo GeoJSON

Pulsa **Importar GeoJSON** y selecciona un archivo compatible. El mapa y el ranking toman los datos del archivo importado y los casos guardados siguen disponibles. **Cargar piloto** vuelve a mostrar el corte original.

El GeoJSON usa WGS 84 con coordenadas en orden **longitud, latitud**. Se espera una colección `FeatureCollection` con estos dos tipos de entidad.

| Valor de `tipo` | Geometría | Campos principales |
|---|---|---|
| `distrito` | `Polygon` o `MultiPolygon` | `provincia`, `distrito` y `ha_alerta` numérico. El archivo del piloto también incluye `celdas_alerta`, `desde`, `hasta` y `confianza_minima`. |
| `alerta` | `Point` | `provincia`, `distrito`, `fecha` en formato AAAA-MM-DD, `confianza` y `fuente`. Los niveles de confianza son 2 nominal, 3 alta y 4 máxima. |

## 5. Metodología del piloto

1. **Delimitación.** Se seleccionaron 32 distritos de las cuatro provincias a partir de geoBoundaries ADM2, con cartografía del Smithsonian Tropical Research Institute de 2012.
2. **Fuente y período.** Se analizaron **308 teselas públicas** de *Integrated Disturbance Alerts* de Global Forest Watch, versión `v20261210`, para el período del **1 de febrero al 30 de abril de 2026**.
3. **Filtros.** Se usaron el **zoom 12**, la confianza **alta o máxima** y un umbral de **30 % de cobertura arbórea de 2010**.
4. **Priorización.** Se asignó cada celda con alerta a un distrito según el centro de la celda. Se sumó por distrito la superficie aproximada que representa la cuadrícula remuestreada. El ranking expresa una magnitud para ordenar revisiones. La superficie de deforestación requeriría un método de estimación y validación específico.
5. **Revisión visual.** Se seleccionaron dos casos por provincia cerca de concentraciones de alertas. Para cada caso se cotejó la fecha y la confianza con las teselas de la fuente. Se compararon recortes de **640 × 640 m** de Sentinel-2 L2A, anteriores y posteriores a la alerta. El porcentaje despejado se calculó con la capa de clasificación de escena (SCL), contando los píxeles clasificados como vegetación, superficie sin vegetación o agua.
6. **Seguimiento.** Se guardaron los hallazgos y el próximo paso en la ficha. La revisión describe lo visible en dos fechas y deja pendiente la determinación de la causa.

### Resultados del corte

| Provincia | Distritos | Celdas con alerta | Casos revisados |
|---|---:|---:|---:|
| Veraguas | 12 | 59 192 | 2 |
| Coclé | 6 | 12 732 | 2 |
| Herrera | 7 | 12 370 | 2 |
| Los Santos | 7 | 6 094 | 2 |
| **Total** | **32** | **90 388** | **8** |

En seis casos se observó un cambio y en dos el par de imágenes no mostró una nueva apertura distinguible. Los ocho casos fueron seleccionados para una revisión exploratoria. Esos resultados corresponden a los sitios elegidos y no permiten calcular la precisión regional del sistema.

## 6. Demostración recomendada

1. Abre **Mapa y alertas** y muestra el ranking general.
2. Selecciona **Coclé** y abre **Ver caso RC-P06** en **Penonomé**.
3. Señala la fecha de alerta, **11 de marzo de 2026**, y las imágenes del **10 de febrero** y **17 de marzo**.
4. Muestra la abertura parda en la imagen posterior y explica cómo quedó registrada en la revisión visual.
5. Enseña el **próximo paso**, que propone comparar otra escena y evaluar la viabilidad de una visita. Pulsa **Imprimir ficha guardada** para cerrar el recorrido.

## 7. Repetir el procesamiento (opcional)

El panel se puede usar directamente. Los scripts permiten repetir la extracción del piloto y consultar los datos intermedios. Para ejecutarlos en Ubuntu o WSL, usa Python 3.10 o posterior, conexión a internet y las bibliotecas GDAL, NumPy, SciPy y Pillow. En Ubuntu, las dependencias se pueden instalar con `sudo apt install python3-gdal python3-numpy python3-scipy python3-pil`.

Desde la carpeta `procesamiento`, ejecuta:

```bash
/usr/bin/python3 preparar_limites.py
/usr/bin/python3 regional.py
/usr/bin/python3 imagery.py
/usr/bin/python3 verify_alerts.py
```

| Script | Resultado |
|---|---|
| `preparar_limites.py` | Descarga y verifica la cartografía de origen con su huella SHA-256. |
| `regional.py` | Descarga las teselas, asigna las celdas a distritos y guarda los registros de trabajo. |
| `imagery.py` | Selecciona los puntos, consulta las escenas y genera los recortes por caso. |
| `verify_alerts.py` | Consulta por día y compara la confianza de las alertas seleccionadas con el dato de origen. |

Los archivos intermedios se crean en `procesamiento/trabajo/`. Puedes cambiar esa ubicación con la variable `COBERTURA_WORKDIR`. El primer procesamiento descarga varios archivos y la consulta de escenas depende de la disponibilidad del catálogo. La clasificación de cada caso en el panel y el PDF corresponde a la revisión visual documentada.

## 8. Alcance y fuentes

Esta versión funciona en un navegador, con casos guardados localmente y un corte histórico precargado. Se verificó en Chromium la consulta, la edición, la importación del GeoJSON, la comparación de imágenes y la impresión. Una fase posterior podría centralizar los casos en una base compartida, añadir usuarios y roles y organizar evaluaciones de campo.

- **WRI / Global Forest Watch.** *Integrated Disturbance Alerts*, versión `v20261210`. [Ficha del conjunto de datos](https://datasets.wri.org/datasets/integrated-disturbance-alerts) · [Servicio de teselas](https://tiles.globalforestwatch.org/).
- **geoBoundaries.** Panamá ADM2, cartografía STRI de 2012 compilada por geoBoundaries. [Proyecto y datos](https://www.geoboundaries.org/) · [Referencia original de los límites distritales](https://www.arcgis.com/home/item.html?id=8f1c5499d3a8423888454cfee5b45586) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Copernicus Sentinel-2 L2A.** Recortes de imágenes del año 2026 consultados a través de Element 84 Earth Search. [Catálogo de escenas](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a).
