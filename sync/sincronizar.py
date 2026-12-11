"""Sincronización periódica de Cobertura Central.

  py sync/sincronizar.py            # sincroniza contra GFW (lo ejecuta GitHub Actions cada día)
  py sync/sincronizar.py --forzar   # vuelve a procesar aunque la versión de GFW no haya cambiado

Qué hace, en orden:
 1. Resuelve la versión vigente de las alertas integradas de GFW.
 2. Lee las detecciones de la región desde la última fecha procesada menos SOLAPE días
    (la primera vez: los últimos VENTANA_INICIAL días = carga histórica inicial).
 3. Deduplica por píxel y fecha. Una detección conocida cuya confianza sube se actualiza, no se duplica.
 4. Agrupa detecciones cercanas en posibles eventos de pérdida forestal y calcula su prioridad operativa.
 5. Valida y publica la base de GFW o conserva la última base válida si la fuente falla.
 6. Busca evidencias Sentinel-2 en la base disponible, incluso si GFW no cambió o falló.
"""
import argparse, hashlib, json, math, os, sys, time, traceback
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import Point, box, shape
from shapely.ops import unary_union
from shapely.affinity import affine_transform

sys.path.insert(0, str(Path(__file__).parent))
import gfw  # noqa: E402
import evidencias as evidencia_s2  # noqa: E402

RAIZ = Path(os.environ.get('CC_RAIZ', Path(__file__).resolve().parent.parent))
DATOS = RAIZ / 'data'
VENTANA_INICIAL = 60   # días de la carga histórica inicial
SOLAPE = 30            # días que se vuelven a leer: GFW puede publicar o revisar detecciones con retraso
RETENCION = 180        # días que se conservan en la base operativa
DIST_EVENTO = 100      # m entre celdas del mismo evento
DIAS_EVENTO = 14       # días máximos entre celdas del mismo evento
HA_EVENTO = 0.5        # superficie mínima de un posible evento (umbral de 0,5 ha de la definición de bosque de la FAO)
EVIDENCIAS_POR_CORRIDA = int(os.environ.get('CC_EVIDENCIAS', 40))
HISTORIAL_MAX = 300
ESQUEMA = 1

# Metros aproximados en la región (≈ 8° N); error < 0,5 % a esta escala.
M_LON, M_LAT = 111320 * math.cos(math.radians(8.2)), 110574
a_metros = lambda g: affine_transform(g, [M_LON, 0, 0, M_LAT, 0, 0])

PESOS = {'confianza': .35, 'tamano': .25, 'area_protegida': .20, 'recencia': .20}


def ahora():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def leer_json(nombre, defecto=None):
    p = DATOS / nombre
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else defecto


def escribir_atomico(archivos):
    """Escribe todos los archivos en temporales y los reemplaza juntos al final."""
    temporales = []
    for nombre, contenido in archivos.items():
        tmp = DATOS / (nombre + '.tmp')
        tmp.write_text(json.dumps(contenido, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        temporales.append((tmp, DATOS / nombre))
    for tmp, final in temporales:
        os.replace(tmp, final)


# ---------- geografía ----------
class Geografia:
    def __init__(self):
        dist = json.loads((DATOS / 'distritos.geojson').read_text(encoding='utf-8'))['features']
        self.distritos = [(f['properties']['distrito'], f['properties']['provincia'], shape(f['geometry']).buffer(0)) for f in dist]
        self.arbol = STRtree([g for *_, g in self.distritos])
        self.region = unary_union([g for *_, g in self.distritos])
        ap = json.loads((DATOS / 'areas_protegidas.geojson').read_text(encoding='utf-8'))['features']
        self.ap = [(f['properties']['name'], f['properties']['desig'], a_metros(shape(f['geometry']).buffer(0))) for f in ap]
        self.arbol_ap = STRtree([g for *_, g in self.ap])

    def teselas(self):
        w, s, e, n = self.region.bounds
        x0, y0 = gfw.tesela_de(w, n)
        x1, y1 = gfw.tesela_de(e, s)
        return [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)
                if box(*gfw.caja_tesela(x, y)).intersects(self.region)]

    def distrito(self, lon, lat):
        p = Point(lon, lat)
        for i in self.arbol.query(p, predicate='within'):
            return self.distritos[i][:2]
        return None

    def area_protegida(self, lon, lat):
        """(nombre, designación, distancia en m) del área protegida más cercana a menos de 10 km."""
        p = Point(lon * M_LON, lat * M_LAT)
        mejor = None
        for i in self.arbol_ap.query(p.buffer(10000)):
            nombre, desig, g = self.ap[i]
            d = 0.0 if g.contains(p) else g.distance(p)
            if mejor is None or d < mejor[2]:
                mejor = (nombre, desig, round(d))
        return mejor


# ---------- detecciones ----------
def clave(p):
    return f"{p['x']}.{p['y']}.{p['f']}.{p['c']}.{p['fecha']}"


def fusionar(previas, leidas, geo, id_sync, carga_inicial):
    """Deduplica por píxel y fecha. Devuelve el diccionario fusionado y las estadísticas."""
    base = {d['id']: d for d in previas}
    nuevas = actualizadas = fuera = 0
    for p in leidas:
        k = clave(p)
        if k in base:
            d = base[k]
            if p['confianza'] > d['confianza']:  # GFW sube la confianza al acumular observaciones
                d['confianza'] = p['confianza']
                d['actualizada_en'] = id_sync
                actualizadas += 1
            continue
        ubic = geo.distrito(p['lon'], p['lat'])
        if not ubic:
            fuera += 1
            continue
        base[k] = {'id': k, 'lon': round(p['lon'], 6), 'lat': round(p['lat'], 6), 'fecha': p['fecha'],
                   'confianza': p['confianza'], 'ha': round(p['ha'], 4), 'distrito': ubic[0], 'provincia': ubic[1],
                   'primera_sync': id_sync, 'origen': 'carga_inicial' if carga_inicial else 'nueva'}
        nuevas += 1
    return base, {'nuevas': nuevas, 'actualizadas': actualizadas, 'fuera_de_region': fuera}


def agrupar(dets):
    """Enlace simple: celdas a ≤ DIST_EVENTO m y ≤ DIAS_EVENTO días forman un evento."""
    n = len(dets)
    if not n:
        return []
    xy = np.array([[d['lon'] * M_LON, d['lat'] * M_LAT] for d in dets])
    dia = np.array([date.fromisoformat(d['fecha']).toordinal() for d in dets])
    padre = list(range(n))

    def raiz(i):
        while padre[i] != i:
            padre[i] = padre[padre[i]]
            i = padre[i]
        return i
    for i, j in cKDTree(xy).query_pairs(DIST_EVENTO):
        if abs(dia[i] - dia[j]) <= DIAS_EVENTO:
            a, b = raiz(i), raiz(j)
            if a != b:
                padre[max(a, b)] = min(a, b)
    grupos = {}
    for i in range(n):
        grupos.setdefault(raiz(i), []).append(i)
    return list(grupos.values())


def prioridad(conf_max, ha, ap, fecha_ultima, hoy):
    """Prioridad operativa 0-100 con criterios explícitos (ver docs/METODO.md)."""
    c = {
        'confianza': (conf_max - 2) / 2,
        # 1 celda (0,14 ha) = 0; 10 ha o más = 1, en escala logarítmica
        'tamano': min(1.0, max(0.0, math.log(ha / .14) / math.log(10 / .14))) if ha > 0 else 0,
        # dentro = 1; decae linealmente hasta 0 a 5 km del límite
        'area_protegida': 0.0 if not ap else max(0.0, 1 - ap[2] / 5000),
        # una alerta de hoy = 1; de hace 60 días o más = 0
        'recencia': max(0.0, 1 - (hoy - date.fromisoformat(fecha_ultima)).days / 60),
    }
    total = round(100 * sum(PESOS[k] * v for k, v in c.items()))
    return total, {k: round(v, 3) for k, v in c.items()}


def construir_eventos(base, geo, previos, id_sync, hoy):
    dets = sorted(base.values(), key=lambda d: (d['fecha'], d['id']))
    previos = {e['id']: e for e in previos}
    eventos = []
    for g in agrupar(dets):
        miembros = [dets[i] for i in g]
        # Identificador estable: la detección más temprana del evento (las nuevas casi siempre son posteriores).
        semilla = min(miembros, key=lambda d: (d['fecha'], d['id']))['id']
        eid = 'EV-' + hashlib.sha1(semilla.encode()).hexdigest()[:8].upper()
        ha = sum(d['ha'] for d in miembros)
        peso = np.array([d['ha'] for d in miembros])
        lon = float(np.average([d['lon'] for d in miembros], weights=peso))
        lat = float(np.average([d['lat'] for d in miembros], weights=peso))
        conf = max(d['confianza'] for d in miembros)
        fechas = sorted(d['fecha'] for d in miembros)
        ap = geo.area_protegida(lon, lat)
        pr, comp = prioridad(conf, ha, ap, fechas[-1], hoy)
        nuevas = sum(d['primera_sync'] == id_sync and d['origen'] == 'nueva' for d in miembros)
        ubic = geo.distrito(lon, lat) or (miembros[0]['distrito'], miembros[0]['provincia'])
        ant = previos.get(eid, {})
        eventos.append({
            'id': eid, 'lon': round(lon, 6), 'lat': round(lat, 6), 'distrito': ubic[0], 'provincia': ubic[1],
            'celdas': len(miembros), 'ha': round(ha, 2), 'confianza_max': conf,
            'confianzas': {str(k): sum(d['confianza'] == k for d in miembros) for k in (2, 3, 4)},
            'fecha_inicio': fechas[0], 'fecha_ultima': fechas[-1],
            'area_protegida': {'nombre': ap[0], 'designacion': ap[1], 'distancia_m': ap[2]} if ap else None,
            'prioridad': pr, 'componentes': comp,
            'primera_sync': ant.get('primera_sync', id_sync),
            'origen': ant.get('origen') or ('nueva' if nuevas else 'carga_inicial'),
            'detecciones_nuevas': nuevas, 'ultima_sync_con_cambios': id_sync if nuevas else ant.get('ultima_sync_con_cambios'),
            'evidencia': ant.get('evidencia'),
            'bbox': [round(min(d['lon'] for d in miembros), 6), round(min(d['lat'] for d in miembros), 6),
                     round(max(d['lon'] for d in miembros), 6), round(max(d['lat'] for d in miembros), 6)],
        })
    eventos.sort(key=lambda e: (-e['prioridad'], e['id']))
    return eventos


def validar(dets, eventos, desde_retencion, hoy):
    ids = [d['id'] for d in dets]
    assert len(ids) == len(set(ids)), 'detecciones duplicadas'
    eids = [e['id'] for e in eventos]
    assert len(eids) == len(set(eids)), 'eventos duplicados'
    for d in dets:
        assert -82.2 < d['lon'] < -79.7 and 6.9 < d['lat'] < 9.3, f"coordenada fuera de la región: {d['id']}"
        assert desde_retencion <= d['fecha'] <= hoy.isoformat(), f"fecha fuera de rango: {d['id']}"
        assert d['confianza'] in (2, 3, 4)
    assert sum(e['celdas'] for e in eventos) == len(dets), 'celdas sin evento'


def compactar(dets):
    """Formato columnar para la web: unas 5 veces más liviano que una lista de objetos."""
    return {
        'columnas': ['id', 'lon', 'lat', 'fecha', 'confianza', 'ha', 'distrito', 'provincia', 'primera_sync', 'origen', 'actualizada_en'],
        'filas': [[d['id'], d['lon'], d['lat'], d['fecha'], d['confianza'], d['ha'], d['distrito'], d['provincia'],
                   d['primera_sync'], d['origen'], d.get('actualizada_en')] for d in dets],
    }


def resumir(dets, eventos, id_sync, desde_vista):
    """Agregados para el módulo de análisis (la web no carga las 25 000 detecciones)."""
    semanas, distritos, provincias = {}, {}, {}
    en_evento = {}
    for e in eventos:
        k = (e['provincia'], e['distrito'])
        distritos.setdefault(k, {'provincia': k[0], 'distrito': k[1], 'detecciones': 0, 'ha': 0.0, 'eventos': 0, 'ha_confianza_alta': 0.0})
        distritos[k]['eventos'] += 1
    for d in dets:
        if d['fecha'] < desde_vista:
            continue
        lunes = date.fromisoformat(d['fecha']) - timedelta(days=date.fromisoformat(d['fecha']).weekday())
        s = semanas.setdefault(lunes.isoformat(), {'semana': lunes.isoformat(), 'c2': 0, 'c3': 0, 'c4': 0, 'ha': 0.0})
        s['c' + str(d['confianza'])] += 1
        s['ha'] += d['ha']
        k = (d['provincia'], d['distrito'])
        r = distritos.setdefault(k, {'provincia': k[0], 'distrito': k[1], 'detecciones': 0, 'ha': 0.0, 'eventos': 0, 'ha_confianza_alta': 0.0})
        r['detecciones'] += 1
        r['ha'] += d['ha']
        if d['confianza'] >= 3:
            r['ha_confianza_alta'] += d['ha']
        p = provincias.setdefault(d['provincia'], {'provincia': d['provincia'], 'detecciones': 0, 'ha': 0.0})
        p['detecciones'] += 1
        p['ha'] += d['ha']
    red = lambda rows: [{k: round(v, 2) if isinstance(v, float) else v for k, v in r.items()} for r in rows]
    return {'esquema': ESQUEMA, 'sync': id_sync, 'desde': desde_vista,
            'nota': 'ha representadas por celdas de unos 38 m con alerta; no equivalen a deforestación confirmada',
            'semanas': red(sorted(semanas.values(), key=lambda r: r['semana'])),
            'distritos': red(sorted(distritos.values(), key=lambda r: -r['ha'])),
            'provincias': red(sorted(provincias.values(), key=lambda r: -r['ha']))}


def descompactar(obj):
    if not obj:
        return []
    cols = obj['columnas']
    return [{k: v for k, v in zip(cols, fila) if v is not None} for fila in obj['filas']]


# ---------- corrida ----------
def sincronizar(forzar=False, hoy=None, leer=None, version=None, evidencias=True, log=print):
    with evidencia_s2.bloquear(RAIZ) as cache:
        return _sincronizar(forzar, hoy or evidencia_s2.hoy_panama(), leer, version, evidencias, log, cache)


def _sincronizar(forzar, hoy, leer, version, evidencias, log, cache):
    inicio = time.time()
    id_sync = 'S' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%f')[:-3] + 'Z'
    estado = leer_json('sincronizacion.json', {}) or {}
    historial = leer_json('historial.json', []) or []
    registro = {'id': id_sync, 'inicio': ahora(), 'estado': 'en_curso'}
    try:
        version = version or gfw.version_vigente()
        registro['version_fuente'] = version
        ultima = estado.get('ultima_exitosa')
        if ultima and ultima.get('version_fuente') == version and not forzar:
            registro.update(estado='sin_cambios', mensaje=f'GFW sigue en {version}; no se volvió a procesar.')
            log(registro['mensaje'])
        else:
            geo = Geografia()
            previas = descompactar(leer_json('estado/detecciones.json'))
            carga_inicial = not previas and not ultima
            if carga_inicial:
                desde = (hoy - timedelta(days=VENTANA_INICIAL)).isoformat()
            else:
                desde = (date.fromisoformat(ultima['ventana']['hasta']) - timedelta(days=SOLAPE)).isoformat()
            hasta = hoy.isoformat()
            teselas = geo.teselas()
            log(f'{id_sync}: {"carga inicial" if carga_inicial else "actualización"} {desde} → {hasta}, {len(teselas)} teselas de {version}')
            pixeles, descartes = (leer or gfw.leer_region)(version, teselas, desde, hasta)
            base, stats = fusionar(previas, pixeles, geo, id_sync, carga_inicial)
            retencion = (hoy - timedelta(days=RETENCION)).isoformat()
            dets = [d for d in base.values() if d['fecha'] >= retencion]
            grupos = construir_eventos({d['id']: d for d in dets}, geo, (leer_json('eventos.json') or {}).get('eventos', []), id_sync, hoy)
            validar(dets, grupos, retencion, hoy)
            # Posible evento de pérdida forestal: grupo de al menos 0,5 ha o con alguna celda de confianza máxima.
            # El resto son detecciones aisladas: se cuentan y se ven en la capa de GFW, pero no entran a la bandeja.
            eventos = [e for e in grupos if e['ha'] >= HA_EVENTO or e['confianza_max'] == 4]
            aisladas = [e for e in grupos if not (e['ha'] >= HA_EVENTO or e['confianza_max'] == 4)]
            ev_nuevos = [e for e in eventos if e['detecciones_nuevas'] and e['primera_sync'] == id_sync]
            fechas = [d['fecha'] for d in dets]
            registro.update(
                estado='exitosa', tipo='carga_inicial' if carga_inicial else 'incremental',
                ventana={'desde': desde, 'hasta': hasta}, teselas=len(teselas),
                pixeles_leidos=len(pixeles), pixeles_descartados=descartes, **stats,
                detecciones_totales=len(dets), eventos_totales=len(eventos),
                grupos_aislados=len(aisladas), detecciones_aisladas=sum(e['celdas'] for e in aisladas),
                eventos_nuevos=len(ev_nuevos), eventos_nuevos_prioridad_alta=sum(e['prioridad'] >= 60 for e in ev_nuevos),
                deteccion_mas_reciente=max(fechas) if fechas else None,
            )
            (DATOS / 'estado').mkdir(exist_ok=True)
            escribir_atomico({
                'estado/detecciones.json': {'esquema': ESQUEMA, 'sync': id_sync, **compactar(dets)},
                'resumen.json': resumir(dets, eventos, id_sync, desde_vista=(hoy - timedelta(days=VENTANA_INICIAL)).isoformat()),
                'eventos.json': {'esquema': ESQUEMA, 'sync': id_sync, 'version_fuente': version, 'parametros': {
                    'distancia_m': DIST_EVENTO, 'dias': DIAS_EVENTO, 'ha_minima': HA_EVENTO, 'pesos_prioridad': PESOS,
                    'cobertura_arborea_min': 30, 'zoom_teselas': gfw.Z, 'retencion_dias': RETENCION}, 'eventos': eventos},
            })
            log(f"  {stats['nuevas']} detecciones nuevas, {stats['actualizadas']} actualizadas, {len(eventos)} eventos ({len(ev_nuevos)} nuevos)")
        registro['fin'] = ahora()
        registro['duracion_s'] = round(time.time() - inicio, 1)
        if registro['estado'] == 'exitosa':
            estado['ultima_exitosa'] = {k: registro.get(k) for k in ('id', 'fin', 'version_fuente', 'ventana', 'tipo', 'deteccion_mas_reciente', 'eventos_nuevos')}
        estado['ultimo_intento'] = {k: registro.get(k) for k in ('id', 'fin', 'estado', 'version_fuente', 'mensaje')}
        return_code = 0
    except Exception as e:
        registro.update(estado='fallida', fin=ahora(), duracion_s=round(time.time() - inicio, 1),
                        error=f'{type(e).__name__}: {e}'[:500])
        estado['ultimo_intento'] = {k: registro.get(k) for k in ('id', 'fin', 'estado', 'version_fuente', 'error')}
        log('FALLÓ: ' + registro['error'])
        log(traceback.format_exc(limit=3))
        return_code = 1
    if evidencias:
        try:
            stats = evidencia_s2.actualizar(RAIZ, cache, hoy, limite=EVIDENCIAS_POR_CORRIDA,
                                            nueva_sync=id_sync if registro['estado'] == 'exitosa' else None, log=log)
            registro['evidencias_generadas'] = stats['imagenes']
            registro['evidencias'] = stats
        except Exception as e:
            registro['evidencias'] = {'error': f'{type(e).__name__}: {e}'[:500]}
            log('FALLÓ Sentinel-2: ' + registro['evidencias']['error'])
            log(traceback.format_exc(limit=3))
            return_code = 1
        registro.update(fin=ahora(), duracion_s=round(time.time() - inicio, 1))
    estado.update(esquema=ESQUEMA, fuente={'nombre': 'Global Forest Watch · alertas integradas de perturbación (GFW DIST)',
                                           'url': gfw.FUENTE, 'version_vigente': registro.get('version_fuente')})
    historial = [registro] + historial[:HISTORIAL_MAX - 1]
    escribir_atomico({'sincronizacion.json': estado, 'historial.json': historial})
    return return_code, registro


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--forzar', action='store_true')
    ap.add_argument('--sin-evidencias', action='store_true')
    a = ap.parse_args()
    codigo, _ = sincronizar(forzar=a.forzar, evidencias=not a.sin_evidencias)
    sys.exit(codigo)
