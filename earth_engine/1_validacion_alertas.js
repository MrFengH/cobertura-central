// =====================================================================
// Cobertura Central · 1. Validación de alertas con Google Earth Engine
// ---------------------------------------------------------------------
// Pega TODO este archivo en https://code.earthengine.google.com y pulsa Run.
// El script toma una muestra aleatoria de 50 alertas en Veraguas, Coclé,
// Herrera y Los Santos y muestra, para cada una, una imagen Sentinel-2
// anterior y otra posterior a la alerta. Tú decides si se ve un cambio.
//
// IMPORTANTE: no vuelvas a pulsar Run a mitad de la revisión: se pierden
// las respuestas. Cada respuesta queda también escrita en la Consola.
// =====================================================================

// ---------- Parámetros (los mismos del piloto) ----------
var ALERTAS_ID = 'projects/forma-250/assets/gfw_integrated_alerts/default_latest';
var INICIO = '2026-02-01';
var FIN = '2026-04-30';
// Se incluyen todos los niveles (2 nominal, 3 alta, 4 máxima): en Los Santos casi no hay alertas
// de confianza alta en el período, y así se puede comparar el acierto según la confianza.
var CONFIANZA_MIN = 2;
var COBERTURA_MIN = 30;         // % de cobertura arbórea (Hansen, año 2000)
var PUNTOS = [13, 13, 12, 12];  // alertas por provincia, en el orden de PROVINCIAS (total 50)
var SEMILLA = 2026;             // cambia el número para obtener otra muestra

var PROVINCIAS = ['Veraguas', 'Coclé', 'Herrera', 'Los Santos'];
var NOMBRES = {
  'Veraguas': ['Santa Fé', 'San Francisco', 'La Mesa', 'Santiago', 'Atalaya', 'Calobre', 'Soná',
               'Río de Jesús', 'Las Palmas', 'Cañazas', 'Mariato', 'Montijo'],
  'Coclé': ['Aguadulce', 'Antón', 'La Pintada', 'Natá', 'Olá', 'Penonomé'],
  'Herrera': ['Chitré', 'Parita', 'Pesé', 'Los Pozos', 'Ocú', 'Las Minas', 'Santa María'],
  'Los Santos': ['Pedasí', 'Pocrí', 'Tonosí', 'Las Tablas', 'Guararé', 'Macaracas', 'Los Santos']
};
var CONFIANZA = {2: 'Nominal', 3: 'Alta', 4: 'Máxima'};
var ORIGEN_DIAS = ee.Date('2014-12-31');  // las alertas cuentan los días desde esta fecha

// ---------- Distritos (geoBoundaries ADM2, igual que el piloto) ----------
var zona = ee.Geometry.Rectangle([-81.95, 7.0, -79.85, 9.2]);
var adm2 = ee.FeatureCollection('WM/geoLab/geoBoundaries/600/ADM2')
  .filter(ee.Filter.eq('shapeGroup', 'PAN')).filterBounds(zona);
var distritos = ee.FeatureCollection(PROVINCIAS.map(function (p, i) {
  return adm2.filter(ee.Filter.inList('shapeName', NOMBRES[p])).map(function (f) {
    return f.simplify(100).set({provincia: p, clase: i + 1, distrito: f.get('shapeName')});
  });
})).flatten();
var claseImg = distritos.reduceToImage(['clase'], ee.Reducer.first()).toInt().rename('clase');

// ---------- Decodificar alertas: 1er dígito = confianza, resto = días desde 2014-12-31 ----------
function prepararAlertas(raw) {
  var v = raw.select(0).toInt();
  var conf = v.divide(10000).floor();
  var dias = v.mod(10000);
  var d0 = ee.Date(INICIO).difference(ORIGEN_DIAS, 'day');
  var d1 = ee.Date(FIN).difference(ORIGEN_DIAS, 'day');
  var bosque = ee.Image('UMD/hansen/global_forest_change_2023_v1_11')
    .select('treecover2000').gte(COBERTURA_MIN);
  var valida = v.gt(0).and(conf.gte(CONFIANZA_MIN))
    .and(dias.gte(ee.Image.constant(d0))).and(dias.lte(ee.Image.constant(d1))).and(bosque);
  return conf.rename('confianza').addBands(dias.rename('dias')).updateMask(valida).toInt();
}

// ---------- Interfaz ----------
var mapaAntes = ui.Map(), mapaDespues = ui.Map();
ui.Map.Linker([mapaAntes, mapaDespues]);
[mapaAntes, mapaDespues].forEach(function (m) {
  m.setOptions('SATELLITE');
  m.setControlVisibility({all: false, layerList: true, zoomControl: true, scaleControl: true});
});
var etiquetaAntes = ui.Label('Antes', {position: 'top-left', fontWeight: 'bold'});
var etiquetaDespues = ui.Label('Después', {position: 'top-left', fontWeight: 'bold'});
mapaAntes.add(etiquetaAntes);
mapaDespues.add(etiquetaDespues);

var panel = ui.Panel({style: {width: '360px', padding: '8px'}});
var titulo = ui.Label('Cobertura Central · Validación', {fontSize: '18px', fontWeight: 'bold'});
var estado = ui.Label('Verificando el conjunto de alertas…');
var ficha = ui.Label('', {whiteSpace: 'pre', fontSize: '13px'});
var progreso = ui.Label('');
var ayuda = ui.Label('Mira el círculo amarillo en las dos imágenes. Si en "Después" aparece suelo pardo, ' +
  'claro o quema donde antes había bosque, marca "Cambio visible". Si las dos imágenes se ven iguales, ' +
  '"Sin cambio visible". Si hay nubes o no se distingue, "No evaluable".', {fontSize: '12px', color: '#555'});
panel.add(titulo).add(estado).add(ficha);

var btnSi = ui.Button('✔ Cambio visible', function () { responder('Cambio visible'); });
var btnNo = ui.Button('✘ Sin cambio visible', function () { responder('Sin cambio visible'); });
var btnNE = ui.Button('? No evaluable', function () { responder('No evaluable'); });
var btnAnt = ui.Button('◀ Anterior', function () { mostrar(actual - 1); });
var btnSig = ui.Button('Siguiente ▶', function () { mostrar(actual + 1); });
var btnResumen = ui.Button('Ver resumen y CSV en la Consola', function () { resumen(); });
panel.add(ui.Panel([btnSi, btnNo, btnNE], ui.Panel.Layout.flow('horizontal', true)));
panel.add(ui.Panel([btnAnt, btnSig], ui.Panel.Layout.flow('horizontal')));
panel.add(progreso).add(btnResumen).add(ayuda);

ui.root.clear();
ui.root.setLayout(ui.Panel.Layout.flow('horizontal'));
ui.root.add(panel);
ui.root.add(ui.SplitPanel({firstPanel: mapaAntes, secondPanel: mapaDespues, style: {stretch: 'both'}}));

// ---------- Lógica ----------
var alertas = [];      // lista de la muestra (en el navegador)
var respuestas = {};   // id -> resultado
var escenas = {};      // id -> {antes, despues}
var actual = 0;
var capaAlertas = null;

function escena(punto, fecha, lado) {
  var f = ee.Date(fecha);
  var caja = punto.buffer(320).bounds();
  var col = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(punto);
  // 'antes' al menos 30 días antes: la fecha de alerta suele llegar con retraso respecto al corte real
  col = lado === 'antes' ? col.filterDate(f.advance(-122, 'day'), f.advance(-30, 'day'))
                         : col.filterDate(f.advance(1, 'day'), f.advance(92, 'day'));
  // % de píxeles despejados en el recorte (SCL 4 vegetación, 5 suelo, 6 agua, sin nube)
  col = col.map(function (img) {
    var scl = img.select('SCL');
    // SCL a veces marca nubes como vegetación o suelo: se exige además azul bajo y poca probabilidad de nube
    var claro = scl.eq(4).or(scl.eq(5)).or(scl.eq(6))
      .and(img.select('B2').lt(1200)).and(img.select('MSK_CLDPRB').lt(20)).rename('SCL');
    var pct = claro.reduceRegion({reducer: ee.Reducer.mean(), geometry: caja, scale: 20}).get('SCL');
    var centro = claro.reduceRegion({reducer: ee.Reducer.mean(), geometry: punto.buffer(60), scale: 10}).get('SCL');
    return img.set({despejado: pct, centro: centro});
  }).filter(ee.Filter.gte('despejado', 0.8)).filter(ee.Filter.gte('centro', 0.95))  // el punto mismo sin nubes
    .sort('system:time_start', lado !== 'antes');  // la escena despejada más cercana a la alerta
  return col;
}

function mostrar(i) {
  if (!alertas.length) return;
  actual = (i + alertas.length) % alertas.length;
  var a = alertas[actual];
  var punto = ee.Geometry.Point([a.lon, a.lat]);
  ficha.setValue(a.id + '  (' + (actual + 1) + ' de ' + alertas.length + ')\n' +
    a.distrito + ', ' + a.provincia + '\n' +
    'Fecha de alerta: ' + a.fecha + ' · Confianza ' + CONFIANZA[a.confianza].toLowerCase() + '\n' +
    'Coordenadas: ' + a.lat.toFixed(6) + ', ' + a.lon.toFixed(6) + '\n' +
    'Tu respuesta: ' + (respuestas[a.id] || '—'));
  actualizarProgreso();

  var circulo = ee.Image().paint(ee.FeatureCollection([ee.Feature(punto.buffer(35))]), 0, 2)
    .visualize({palette: ['ffd54f']});
  var recorte = ee.Image().paint(ee.FeatureCollection([ee.Feature(punto.buffer(320).bounds())]), 0, 1)
    .visualize({palette: ['ffffff']});
  var vis = {bands: ['B4', 'B3', 'B2'], min: 0, max: 2500, gamma: 1.1};

  [['antes', mapaAntes, etiquetaAntes], ['despues', mapaDespues, etiquetaDespues]].forEach(function (par) {
    var lado = par[0], mapa = par[1], etiqueta = par[2];
    var nombre = lado === 'antes' ? 'Antes' : 'Después';
    mapa.layers().reset();
    mapa.setCenter(a.lon, a.lat, 16);
    etiqueta.setValue(nombre + ': buscando imagen…');
    var col = escena(punto, a.fecha, lado === 'antes' ? 'antes' : 'despues');
    var img = ee.Image(col.first());
    var info = ee.Algorithms.If(col.size().gt(0), ee.Dictionary({
      escena: img.get('system:index'),
      fecha: img.date().format('YYYY-MM-dd'),
      despejado: ee.Number(img.get('despejado')).multiply(100).round()
    }), null);
    ee.Dictionary({info: info}).evaluate(function (r, err) {
      if (actual !== alertas.indexOf(a)) return;  // el usuario ya pasó a otra alerta
      if (err || !r || !r.info) {
        etiqueta.setValue(nombre + ': sin imagen despejada');
        mapa.addLayer(recorte, {}, 'Recorte 640 m');
        mapa.addLayer(circulo, {}, 'Alerta');
        return;
      }
      escenas[a.id] = escenas[a.id] || {};
      escenas[a.id][lado] = r.info;
      etiqueta.setValue(nombre + ': ' + r.info.fecha + ' · ' + r.info.despejado + ' % despejado');
      mapa.addLayer(img, vis, 'Sentinel-2 ' + r.info.fecha);
      if (lado === 'despues' && capaAlertas) {
        mapa.addLayer(capaAlertas, {min: 3, max: 4, palette: ['ff9800', 'e53935']}, 'Píxeles con alerta', false, 0.6);
      }
      mapa.addLayer(recorte, {}, 'Recorte 640 m');
      mapa.addLayer(circulo, {}, 'Alerta');
    });
  });
}

function filaCSV(a) {
  var e = escenas[a.id] || {}, an = e.antes || {}, de = e.despues || {};
  return [a.id, a.provincia, a.distrito, a.lat.toFixed(6), a.lon.toFixed(6), a.fecha, a.confianza,
    respuestas[a.id] || 'Sin revisar', an.escena || '', an.fecha || '', an.despejado === undefined ? '' : an.despejado,
    de.escena || '', de.fecha || '', de.despejado === undefined ? '' : de.despejado].join(',');
}
var ENCABEZADO = 'id,provincia,distrito,lat,lon,fecha_alerta,confianza,resultado,' +
  'escena_antes,fecha_antes,despejado_antes,escena_despues,fecha_despues,despejado_despues';

function responder(resultado) {
  if (!alertas.length) return;
  var a = alertas[actual];
  respuestas[a.id] = resultado;
  print(filaCSV(a));
  mostrar(actual + 1);
}

function actualizarProgreso() {
  var n = Object.keys(respuestas).length;
  progreso.setValue('Revisadas: ' + n + ' de ' + alertas.length);
}

function resumen() {
  var lineas = [ENCABEZADO].concat(alertas.map(filaCSV));
  var conteo = {};
  alertas.forEach(function (a) {
    var r = respuestas[a.id] || 'Sin revisar';
    conteo[r] = (conteo[r] || 0) + 1;
  });
  var si = conteo['Cambio visible'] || 0, no = conteo['Sin cambio visible'] || 0;
  print('Resumen', conteo);
  if (si + no) print('Alertas confirmadas: ' + Math.round(100 * si / (si + no)) + ' % (' + si + ' de ' + (si + no) + ' evaluables)');
  print('CSV para copiar (selecciona todo el bloque):\n' + lineas.join('\n'));
}

function iniciar(raw) {
  var alertasImg = prepararAlertas(raw);
  capaAlertas = alertasImg.select('confianza');
  print('Distritos encontrados (deben ser 32):', distritos.size());
  estado.setValue('Calculando la muestra de 50 alertas… (puede tardar 1-2 minutos)');
  var muestra = alertasImg.addBands(claseImg).stratifiedSample({
    numPoints: 0, classBand: 'clase', region: zona, scale: 30,
    classValues: [1, 2, 3, 4], classPoints: PUNTOS.map(function (n) { return n * 2; }), seed: SEMILLA, geometries: true, tileScale: 16
  }).map(function (f) {
    var cerca = distritos.filterBounds(f.geometry().buffer(300));  // margen para puntos en el borde
    var c = f.geometry().coordinates();
    return f.set({
      distrito: ee.Algorithms.If(cerca.size().gt(0), cerca.first().get('distrito'), 'Sin asignar'),
      provincia: ee.List(PROVINCIAS).get(ee.Number(f.get('clase')).subtract(1)),
      fecha: ORIGEN_DIAS.advance(f.get('dias'), 'day').format('YYYY-MM-dd'),
      lon: c.get(0), lat: c.get(1)
    });
  }).randomColumn('azar', SEMILLA);  // se piden el doble y luego se eligen al azar
  muestra.evaluate(function (fc, err) {
    if (err || !fc) {
      estado.setValue('Error al calcular la muestra: ' + err + '. Copia este mensaje y envíaselo a Claude.');
      return;
    }
    var todas = fc.features.map(function (f) { return f.properties; })
      .sort(function (x, y) { return x.azar - y.azar; });
    alertas = [];
    PROVINCIAS.forEach(function (p, i) {
      alertas = alertas.concat(todas.filter(function (a) { return a.provincia === p; }).slice(0, PUNTOS[i]));
    });
    print('Alertas en la muestra por provincia', PROVINCIAS.map(function (p) { return p + ': ' + alertas.filter(function (x) { return x.provincia === p; }).length; }).join(', '));
    alertas = alertas.sort(function (x, y) {
        return PROVINCIAS.indexOf(x.provincia) - PROVINCIAS.indexOf(y.provincia) || (x.fecha < y.fecha ? -1 : 1);
      });
    alertas.forEach(function (a, i) { a.id = 'RC-G' + (i < 9 ? '0' : '') + (i + 1); });
    if (!alertas.length) {
      estado.setValue('No se encontraron alertas con estos filtros. Envía a Claude lo que aparece en la Consola.');
      return;
    }
    estado.setValue('Muestra lista: ' + alertas.length + ' alertas.');
    print(ENCABEZADO);
    mostrar(0);
  });
}

ee.data.getAsset(ALERTAS_ID, function (info, err) {
  if (!info) {
    estado.setValue('No se encontró el conjunto de alertas "' + ALERTAS_ID + '". Envía este mensaje a Claude. ' + (err || ''));
    return;
  }
  var tipo = String(info.type).toUpperCase();
  var raw = tipo.indexOf('COLLECTION') >= 0 ? ee.ImageCollection(ALERTAS_ID).mosaic() : ee.Image(ALERTAS_ID);
  print('Conjunto de alertas:', ALERTAS_ID, 'Tipo: ' + info.type, 'Bandas:', raw.bandNames());
  iniciar(raw);
});
