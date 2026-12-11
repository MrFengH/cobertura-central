# Scripts de Google Earth Engine

Antes de empezar, el proyecto de Google Cloud `alerta-deforestacion-517322` debe estar registrado en Earth Engine para uso no comercial.

## 1. Validación de 50 alertas (`1_validacion_alertas.js`)

1. Abre https://code.earthengine.google.com. Arriba a la derecha, confirma que el proyecto activo es `alerta-deforestacion-517322`.
2. Pulsa **NEW → File**, ponle de nombre `validacion` y pega todo el contenido del archivo.
3. Pulsa **Run**. Espera de 1 a 2 minutos mientras se calcula la muestra.
4. Para cada alerta compara el mapa **Antes** (izquierda) con el mapa **Después** (derecha), mirando dentro del círculo amarillo:
   - **Cambio visible:** donde antes había bosque ahora hay suelo pardo, un claro o una quema.
   - **Sin cambio visible:** las dos imágenes se ven iguales.
   - **No evaluable:** hay nubes, falta una imagen o no se distingue.
5. Cada respuesta se escribe en la **Consola** y el script pasa sola a la siguiente alerta. **No pulses Run otra vez** hasta terminar, porque se pierden las respuestas.
6. Al terminar, pulsa **Ver resumen y CSV en la Consola**. Copia el bloque CSV y pégalo en un archivo `validacion_50.csv`, o envíaselo a Claude directamente.

Si aparece un error, copia el texto de la Consola y envíalo.

## 2. Resumen regional (`2_resumen_regional.js`)

1. Crea otro archivo nuevo, pega el script y pulsa **Run**. En el mapa aparecen todas las alertas del período.
2. Abre la pestaña **Tasks**, a la derecha, y pulsa **RUN** en las tres tareas: `cc_ha_por_distrito`, `cc_cuadricula_2km` y `cc_serie_semanal`.
3. Cuando terminen, los CSV quedan en tu Google Drive, en la carpeta `CoberturaCentral`. Descárgalos y pásalos para cargarlos al panel: el mapa de calor y el gráfico semanal.

## Notas de método

- **Fuente:** alertas integradas de Global Forest Watch, que combinan GLAD-L, GLAD-S2, RADD y DIST-ALERT. Cada píxel guarda la confianza y la fecha codificadas en un solo número: el primer dígito es la confianza (2 nominal, 3 alta, 4 máxima) y el resto son los días desde el 31-12-2014.
- **Filtros:** del 1 de febrero al 30 de abril de 2026 y cobertura arbórea de al menos 30 %. La validación incluye todos los niveles de confianza: en Los Santos casi no hay alertas de confianza alta en el período, y así además se compara el acierto por nivel. El resumen regional usa solo confianza alta o máxima, igual que el ranking. A diferencia del piloto, que usó la cobertura de 2010, aquí se usa la del año 2000 (Hansen/UMD), porque Earth Engine no tiene la capa de 2010.
- **Muestra:** aleatoria y estratificada por provincia: 13, 13, 12 y 12 alertas. A diferencia de los 8 casos del piloto, que se eligieron a propósito, esta muestra sí permite estimar qué proporción de alertas se confirma.
- **Imágenes:** Sentinel-2 L2A (COPERNICUS/S2_SR_HARMONIZED). La imagen "antes" es la más cercana entre 122 y 30 días antes de la alerta, porque la fecha de alerta suele llegar con retraso respecto al corte real. La imagen "después" es la más cercana dentro de los 92 días siguientes. Se exige al menos 80 % del recorte despejado y 95 % del punto mismo. Un píxel cuenta como despejado si la capa SCL lo marca como vegetación, suelo o agua, su banda azul (B2) es menor a 1200 y su probabilidad de nube (MSK_CLDPRB) es menor a 20.

## Resultados de la validación (10-12-2026)

El detalle está en `validacion_50.csv`. La revisión visual la hizo Claude (IA) con el script 1; conviene que alguien del equipo confirme al menos una parte de los casos.

| Grupo | Cambio visible | Sin cambio | No evaluable | % confirmadas |
|---|---:|---:|---:|---:|
| Veraguas | 8 | 4 | 1 | 67 % |
| Coclé | 8 | 1 | 4 | 89 % |
| Herrera | 5 | 6 | 1 | 45 % |
| Los Santos | 0 | 10 | 2 | 0 % |
| **Total** | **21** | **21** | **8** | **50 %** |
| Confianza alta | 7 | 0 | 0 | 100 % |
| Confianza nominal | 14 | 21 | 8 | 40 % |

% confirmadas = cambio visible entre las alertas evaluables.
