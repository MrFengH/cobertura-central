"""Evidencias Sentinel-2 L2A (antes y después) desde el catálogo público Earth Search (sin clave).

Criterios, los mismos que se ajustaron en la validación con Earth Engine:
  * "antes": la escena despejada más cercana entre 122 y 30 días antes de la primera detección
    (las alertas llegan con retraso respecto al corte real; una imagen más cercana puede mostrar ya el cambio).
  * "después": la escena despejada más cercana dentro de los 92 días siguientes a la última detección.
  * Despejado = SCL vegetación/suelo/agua (4, 5, 6), probabilidad de nube < 20 % y banda azul < 0,12 de reflectancia,
    en al menos 80 % del recorte de 640 m y 95 % del centro (≈ 60 m).
"""
import datetime as dt, hashlib, json, math, os, tempfile, time, urllib.error, urllib.parse, urllib.request
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from threading import Lock
import numpy as np
from PIL import Image
from rasterio.errors import RasterioError
from shapely.geometry import box, shape

STAC = 'https://earth-search.aws.element84.com/v1'
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_HTTP_TIMEOUT', '20')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '2')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
os.environ.setdefault('CPL_VSIL_CURL_CACHE_SIZE', str(96 * 1024 ** 2))

ANCHO_M = 640
MAX_ESCENAS = 24
TOPE_ESCENAS = 60
_llaves_catalogo = defaultdict(Lock)


def _guardar(ruta, datos):
    with tempfile.NamedTemporaryFile(dir=ruta.parent, suffix='.tmp', mode='w', encoding='utf-8', delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(datos, f, ensure_ascii=False, separators=(',', ':'))
        except BaseException:
            f.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        tmp.replace(ruta)
    finally:
        tmp.unlink(missing_ok=True)


def _leer_catalogo(oeste, sur, desde, hasta, cache):
    margen = .00201
    q = {'collections': 'sentinel-2-l2a',
         'bbox': f'{oeste-margen:.5f},{sur-margen:.5f},{oeste+.25+margen:.5f},{sur+.25+margen:.5f}',
         'datetime': f'{desde}T00:00:00Z/{hasta}T23:59:59Z', 'limit': 100,
         'sortby': '+properties.datetime',
         'fields': '-links',
         'query': json.dumps({'eo:cloud_cover': {'lt': 85}})}
    url = STAC + '/search?' + urllib.parse.urlencode(q)
    ruta = cache / (hashlib.sha256(url.encode()).hexdigest() + '.json')
    if ruta.exists() and time.time() - ruta.stat().st_mtime < 12 * 3600:
        return json.loads(ruta.read_text(encoding='utf-8'))
    items = []
    visitadas = set()
    while url:
        if url in visitadas:
            raise ValueError('La paginación de Earth Search devolvió una página repetida.')
        visitadas.add(url)
        try:
            with urllib.request.urlopen(url, timeout=25) as r:
                pagina = json.load(r)
        except urllib.error.HTTPError as err:
            if err.code not in (429, 500, 502, 503, 504):
                raise
            espera = err.headers.get('Retry-After', '')
            time.sleep(min(int(espera), 40) if espera.isdecimal() else 2)
            with urllib.request.urlopen(url, timeout=25) as r:
                pagina = json.load(r)
        for item in pagina['features']:
            items.append({'id': item['id'], 'properties': item['properties'], 'geometry': item['geometry'],
                          'assets': {k: item['assets'][k] for k in ('scl', 'blue', 'cloud', 'visual') if k in item['assets']}})
        url = next((enlace['href'] for enlace in pagina.get('links', []) if enlace['rel'] == 'next'), None)
    _guardar(ruta, items)
    return items


@lru_cache(maxsize=256)
def _catalogo(oeste, sur, ini, fin, cache):
    items = _leer_catalogo(oeste, sur, ini, fin, cache)
    return [(i, shape(i['geometry'])) for i in items]


def _buscar(lon, lat, desde, hasta, reciente, cache):
    # Reutiliza el catálogo mensual entre eventos vecinos y aplica el área exacta de cada evento.
    sector = math.floor(lon * 4) / 4, math.floor(lat * 4) / 4
    huella = box(*(round(x, 5) for x in (lon - .002, lat - .002, lon + .002, lat + .002)))
    mes = dt.date.fromisoformat(desde).replace(day=1)
    meses = []
    while mes.isoformat() <= hasta:
        siguiente = (mes + dt.timedelta(days=32)).replace(day=1)
        meses.append((mes, siguiente - dt.timedelta(days=1)))
        mes = siguiente
    for ini, fin in reversed(meses) if reciente else meses:
        clave = (*sector, ini, fin, cache)
        with _llaves_catalogo[clave]:
            items = _catalogo(*clave)
        elegibles = [i for i, g in items if desde <= i['properties']['datetime'][:10] <= hasta and g.intersects(huella)]
        yield from sorted(elegibles, key=lambda i: i['properties']['datetime'], reverse=reciente)


def _ventana(href, lon, lat, pixeles):
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import Window
    with rasterio.open(href) as src:
        (x,), (y,) = transform('EPSG:4326', src.crs, [lon], [lat])
        fila, col = src.index(x, y)
        w = Window(col - pixeles // 2, fila - pixeles // 2, pixeles, pixeles)
        if w.col_off < 0 or w.row_off < 0 or w.col_off + pixeles > src.width or w.row_off + pixeles > src.height:
            return None
        return src.read(window=w)


def _despejado(item, lon, lat):
    a = item['assets']
    lado20 = ANCHO_M // 20
    scl = _ventana(a['scl']['href'], lon, lat, lado20)
    if scl is None:
        return None
    ok = np.isin(scl[0], (4, 5, 6))
    c = lado20 // 2
    centro = ok[c - 2:c + 2, c - 2:c + 2]
    if ok.mean() < .8 or centro.mean() < .95:
        return None
    # El activo 'cloud' a veces apunta a un JP2 en un bucket de pago por solicitud: solo se usa si es un COG público
    nube = _ventana(a['cloud']['href'], lon, lat, lado20) if a.get('cloud', {}).get('href', '').endswith('.tif') else None
    azul = _ventana(a['blue']['href'], lon, lat, lado20 * 2)
    if nube is not None:
        ok &= nube[0] < 20
    if azul is not None:
        ok &= (azul[0, ::2, ::2].astype(float) * 1e-4 - .1) < .12
    return float(ok.mean()), float(centro.mean())


def _escena(lon, lat, desde, hasta, reciente, max_escenas, cache, descartadas):
    items = _buscar(lon, lat, desde, hasta, reciente, cache)
    error = None
    leidas = 0
    for item in items:
        if item['id'] in descartadas:
            continue
        if leidas >= max_escenas:
            return None, ('error_descarga' if error else 'limite'), error
        leidas += 1
        try:
            r = _despejado(item, lon, lat)
            if not r or r[0] < .8 or r[1] < .95:
                descartadas.add(item['id'])
                continue
            rgb = _ventana(item['assets']['visual']['href'], lon, lat, ANCHO_M // 10)
            if rgb is not None:
                return (item, r, Image.fromarray(np.moveaxis(rgb[:3], 0, -1).astype(np.uint8))), 'disponible', None
            descartadas.add(item['id'])
        except (RasterioError, OSError, KeyError, ValueError) as err:
            error = f"{item['id']}: {type(err).__name__}: {err}"[:200]
    return None, ('error_descarga' if error else 'sin_escenas_aptas'), error


def procesar(e, carpeta, cache, hoy, max_escenas):
    """Busca los lados pendientes de un evento, conservando los recortes existentes."""
    ev = dict(e.get('evidencia') or {})
    ev['intentos'] = ev.get('intentos', 0) + 1
    ev['ultimo_intento'] = hoy.isoformat()
    ev.pop('error', None)
    ini = dt.date.fromisoformat(e['fecha_inicio'])
    fin = dt.date.fromisoformat(e['fecha_ultima'])
    lados = {
        'antes': (ini - dt.timedelta(days=122), ini - dt.timedelta(days=30), True),
        'despues': (fin + dt.timedelta(days=1), min(fin + dt.timedelta(days=92), hoy), False),
    }
    clave = f"v1:{e['id']}:{e['lon']}:{e['lat']}"
    ruta = cache / (hashlib.sha256(clave.encode()).hexdigest() + '.json')
    descartadas = set(json.loads(ruta.read_text(encoding='utf-8'))) if ruta.exists() else set()
    anteriores = len(descartadas)
    estados, errores = {}, {}
    hechas = 0
    for lado, (desde, hasta, reciente) in lados.items():
        if (ev.get(lado) or {}).get('imagen'):
            estados[lado] = 'disponible'
            continue
        if desde > hasta:
            estados[lado] = 'pendiente'
            continue
        try:
            r, estados[lado], error = _escena(e['lon'], e['lat'], desde.isoformat(), hasta.isoformat(),
                                             reciente, max_escenas, cache, descartadas)
        except (OSError, KeyError, ValueError) as err:
            r, estados[lado], error = None, 'error_descarga', f'{type(err).__name__}: {err}'[:200]
        if error:
            errores[lado] = error
        if not r:
            continue
        item, (claro, centro), img = r
        nombre = f"{e['id']}_{lado}.jpg"
        tmp = carpeta / (nombre + '.tmp')
        img.resize((320, 320), Image.Resampling.NEAREST).save(tmp, format='JPEG', quality=86, optimize=True)
        tmp.replace(carpeta / nombre)
        ev[lado] = {'escena': item['id'], 'fecha': item['properties']['datetime'][:10],
                    'despejado': round(claro * 100), 'centro_despejado': round(centro * 100),
                    'nube_escena': item['properties'].get('eo:cloud_cover'),
                    'imagen': f'evidencias/{nombre}', 'stac': f"{STAC}/collections/sentinel-2-l2a/items/{item['id']}"}
        hechas += 1
    if len(descartadas) != anteriores:
        _guardar(ruta, sorted(descartadas))
    disponibles = list(estados.values()).count('disponible')
    ev['completa'] = disponibles == 2
    ev['estado'] = ('completa' if ev['completa'] else 'parcial' if disponibles else
                    'error_descarga' if errores else 'pendiente' if 'pendiente' in estados.values() or 'limite' in estados.values()
                    else 'sin_escenas_aptas')
    ev['lados'] = estados
    if errores:
        ev['errores'] = errores
        ev['fallos'] = ev.get('fallos', 0) + 1
    else:
        ev.pop('errores', None)
    if hechas:
        ev['generada'] = hoy.isoformat()
    return ev, hechas
