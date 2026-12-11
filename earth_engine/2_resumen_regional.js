// =====================================================================
// Cobertura Central · 2. Resumen regional con Google Earth Engine
// ---------------------------------------------------------------------
// Pega este archivo en un script NUEVO de code.earthengine.google.com y pulsa Run.
// Muestra en el mapa todas las alertas del período y prepara tres tablas:
//   1. hectáreas con alerta por distrito (para comparar con el ranking del panel)
//   2. cuadrícula de ~2 km con las hectáreas de cada celda (mapa de calor)
//   3. hectáreas con alerta por semana y provincia (evolución en el tiempo)
// Las tablas se calculan en la pestaña "Tasks" (arriba a la derecha):
// pulsa RUN en cada una y se guardan como CSV en tu Google Drive,
// en la carpeta "CoberturaCentral". Tardan entre 5 y 30 minutos.
// =====================================================================

var ALERTAS_ID = 'projects/forma-250/assets/gfw_integrated_alerts/default_latest';
var INICIO = '2026-02-01';
var FIN = '2026-04-30';
var CONFIANZA_MIN = 3;
var COBERTURA_MIN = 30;
var CELDA = 0.02;  // grados (~2,2 km)

var PROVINCIAS = ['Veraguas', 'Coclé', 'Herrera', 'Los Santos'];
var NOMBRES = {
  'Veraguas': ['Santa Fé', 'San Francisco', 'La Mesa', 'Santiago', 'Atalaya', 'Calobre', 'Soná',
               'Río de Jesús', 'Las Palmas', 'Cañazas', 'Mariato', 'Montijo'],
  'Coclé': ['Aguadulce', 'Antón', 'La Pintada', 'Natá', 'Olá', 'Penonomé'],
  'Herrera': ['Chitré', 'Parita', 'Pesé', 'Los Pozos', 'Ocú', 'Las Minas', 'Santa María'],
  'Los Santos': ['Pedasí', 'Pocrí', 'Tonosí', 'Las Tablas', 'Guararé', 'Macaracas', 'Los Santos']
};
var ORIGEN_DIAS = ee.Date('2014-12-31');
var OESTE = -81.95, SUR = 7.0;

// ---------- Distritos con un número 1..32 ----------
var lista = [];
PROVINCIAS.forEach(function (p) { NOMBRES[p].forEach(function (d) { lista.push([p, d]); }); });
var adm2 = ee.FeatureCollection('WM/geoLab/geoBoundaries/600/ADM2')
  .filter(ee.Filter.eq('shapeGroup', 'PAN'))
  .filterBounds(ee.Geometry.Rectangle([OESTE, SUR, -79.85, 9.2]));
var distritos = ee.FeatureCollection(lista.map(function (pd, i) {
  return adm2.filter(ee.Filter.eq('shapeName', pd[1])).map(function (f) {
    return f.set({provincia: pd[0], distrito: pd[1], indice: i + 1});
  });
})).flatten();
var region = distritos.geometry();
var indiceImg = distritos.reduceToImage(['indice'], ee.Reducer.first()).toInt();

// ---------- Alertas ----------
var info = ee.data.getAsset(ALERTAS_ID);
var raw = String(info.type).toUpperCase().indexOf('COLLECTION') >= 0
  ? ee.ImageCollection(ALERTAS_ID).mosaic() : ee.Image(ALERTAS_ID);
var v = raw.select(0).toInt();
var conf = v.divide(10000).floor();
var dias = v.mod(10000);
var d0 = ee.Date(INICIO).difference(ORIGEN_DIAS, 'day');
var d1 = ee.Date(FIN).difference(ORIGEN_DIAS, 'day');
var bosque = ee.Image('UMD/hansen/global_forest_change_2023_v1_11').select('treecover2000').gte(COBERTURA_MIN);
var valida = v.gt(0).and(conf.gte(CONFIANZA_MIN))
  .and(dias.gte(ee.Image.constant(d0))).and(dias.lte(ee.Image.constant(d1))).and(bosque);
var ha = ee.Image.pixelArea().divide(10000).updateMask(valida).rename('ha');

print('Distritos encontrados (deben ser 32):', distritos.size());

// ---------- Mapa ----------
Map.setOptions('SATELLITE');
Map.centerObject(region, 9);
Map.addLayer(ee.Image().paint(distritos, 0, 1), {palette: ['ffffff']}, 'Distritos');
Map.addLayer(conf.updateMask(valida), {min: 3, max: 4, palette: ['ff9800', 'e53935']}, 'Alertas (alta / máxima)');

// Suma "ha" agrupando por un código entero (una sola pasada sobre los píxeles).
function sumarPor(codigo, nombre) {
  var r = ha.addBands(codigo.rename(nombre)).reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: nombre}),
    geometry: region, scale: 10, maxPixels: 1e11, tileScale: 16
  });
  return ee.List(r.get('groups'));
}

// 1. Por distrito
var porDistrito = ee.FeatureCollection(sumarPor(indiceImg, 'indice').map(function (g) {
  g = ee.Dictionary(g);
  var d = distritos.filter(ee.Filter.eq('indice', g.get('indice'))).first();
  return ee.Feature(null, {provincia: d.get('provincia'), distrito: d.get('distrito'), ha_alerta: g.get('sum')});
}));

// 2. Cuadrícula (~2 km): código = columna * 1000 + fila
var lonlat = ee.Image.pixelLonLat();
var col = lonlat.select('longitude').subtract(OESTE).divide(CELDA).floor();
var fila = lonlat.select('latitude').subtract(SUR).divide(CELDA).floor();
var celdaImg = col.multiply(1000).add(fila).toInt().updateMask(indiceImg.gt(0));
var cuadricula = ee.FeatureCollection(sumarPor(celdaImg, 'celda').map(function (g) {
  g = ee.Dictionary(g);
  var c = ee.Number(g.get('celda'));
  return ee.Feature(null, {
    lon: c.divide(1000).floor().add(0.5).multiply(CELDA).add(OESTE),
    lat: c.mod(1000).add(0.5).multiply(CELDA).add(SUR),
    ha_alerta: g.get('sum')
  });
}));

// 3. Por semana y provincia: código = provincia * 100 + semana
var semana = dias.subtract(ee.Image.constant(d0)).divide(7).floor();
var provImg = indiceImg.remap(ee.List.sequence(1, lista.length),
  lista.map(function (pd) { return PROVINCIAS.indexOf(pd[0]) + 1; }));
var serie = ee.FeatureCollection(sumarPor(provImg.multiply(100).add(semana).toInt(), 'codigo').map(function (g) {
  g = ee.Dictionary(g);
  var c = ee.Number(g.get('codigo'));
  return ee.Feature(null, {
    provincia: ee.List(PROVINCIAS).get(c.divide(100).floor().subtract(1)),
    semana_inicio: ee.Date(INICIO).advance(c.mod(100).multiply(7), 'day').format('YYYY-MM-dd'),
    ha_alerta: g.get('sum')
  });
}));

Export.table.toDrive({collection: porDistrito, description: 'cc_ha_por_distrito', folder: 'CoberturaCentral', fileFormat: 'CSV',
  selectors: ['provincia', 'distrito', 'ha_alerta']});
Export.table.toDrive({collection: cuadricula, description: 'cc_cuadricula_2km', folder: 'CoberturaCentral', fileFormat: 'CSV',
  selectors: ['lon', 'lat', 'ha_alerta']});
Export.table.toDrive({collection: serie, description: 'cc_serie_semanal', folder: 'CoberturaCentral', fileFormat: 'CSV',
  selectors: ['provincia', 'semana_inicio', 'ha_alerta']});

print('Listo. Abre la pestaña "Tasks" y pulsa RUN en las tres tareas.');
