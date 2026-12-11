"""Evidencias Sentinel-2 L2A (antes y después) desde el catálogo público Earth Search (sin clave).

Criterios, los mismos que se ajustaron en la validación con Earth Engine:
  * "antes": la escena despejada más cercana entre 122 y 30 días antes de la primera detección
    (las alertas llegan con retraso respecto al corte real; una imagen más cercana puede mostrar ya el cambio).
  * "después": la escena despejada más cercana dentro de los 92 días siguientes a la última detección.
  * Despejado = SCL vegetación/suelo/agua (4, 5, 6), probabilidad de nube < 20 % y banda azul < 0,12 de reflectancia,
    en al menos 80 % del recorte de 640 m y 95 % del centro (≈ 60 m).
"""
import datetime as dt, json, os, urllib.parse, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

STAC = 'https://earth-search.aws.element84.com/v1'
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_HTTP_TIMEOUT', '20')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '2')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')

ANCHO_M = 640
MAX_ESCENAS = 8


def _buscar(lon, lat, desde, hasta):
    q = {'collections': 'sentinel-2-l2a', 'bbox': f'{lon-.002:.5f},{lat-.002:.5f},{lon+.002:.5f},{lat+.002:.5f}',
         'datetime': f'{desde}T00:00:00Z/{hasta}T23:59:59Z', 'limit': 100,
         'query': json.dumps({'eo:cloud_cover': {'lt': 85}})}
    with urllib.request.urlopen(STAC + '/search?' + urllib.parse.urlencode(q), timeout=40) as r:
        return json.load(r)['features']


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
    # El activo 'cloud' a veces apunta a un JP2 en un bucket de pago por solicitud: solo se usa si es un COG público
    nube = _ventana(a['cloud']['href'], lon, lat, lado20) if a.get('cloud', {}).get('href', '').endswith('.tif') else None
    azul = _ventana(a['blue']['href'], lon, lat, lado20 * 2)
    ok = np.isin(scl[0], (4, 5, 6))
    if nube is not None:
        ok &= nube[0] < 20
    if azul is not None:
        ok &= (azul[0, ::2, ::2].astype(float) * 1e-4 - .1) < .12
    c = lado20 // 2
    return float(ok.mean()), float(ok[c - 2:c + 2, c - 2:c + 2].mean())


def _escena(lon, lat, desde, hasta, mas_reciente_primero):
    items = _buscar(lon, lat, desde, hasta)
    items.sort(key=lambda i: i['properties']['datetime'], reverse=mas_reciente_primero)
    for item in items[:MAX_ESCENAS]:
        r = _despejado(item, lon, lat)
        if r and r[0] >= .8 and r[1] >= .95:
            rgb = _ventana(item['assets']['visual']['href'], lon, lat, ANCHO_M // 10)
            if rgb is None:
                continue
            return item, r, Image.fromarray(np.moveaxis(rgb[:3], 0, -1).astype(np.uint8))
    return None


def generar(eventos, raiz, hoy, log=print):
    """Agrega evento['evidencia'] y guarda las imágenes en evidencias/. Devuelve cuántas escenas generó."""
    carpeta = Path(raiz) / 'evidencias'
    carpeta.mkdir(exist_ok=True)
    hechas = 0
    for e in eventos:
        ev = e.get('evidencia') or {}
        ev['intentos'] = ev.get('intentos', 0) + 1
        ev['ultimo_intento'] = hoy.isoformat()
        ini = dt.date.fromisoformat(e['fecha_inicio'])
        fin = dt.date.fromisoformat(e['fecha_ultima'])
        lados = {
            'antes': (ini - dt.timedelta(days=122), ini - dt.timedelta(days=30), True),
            'despues': (fin + dt.timedelta(days=1), min(fin + dt.timedelta(days=92), hoy), False),
        }
        for lado, (desde, hasta, reciente) in lados.items():
            if ev.get(lado) or desde > hasta:
                continue
            try:
                r = _escena(e['lon'], e['lat'], desde.isoformat(), hasta.isoformat(), reciente)
            except Exception as err:  # una escena que no se lee no debe tumbar la sincronización
                ev['error'] = f'{lado}: {type(err).__name__}: {err}'[:200]
                continue
            if not r:
                continue
            item, (claro, centro), img = r
            nombre = f"{e['id']}_{lado}.jpg"
            img.resize((320, 320), Image.Resampling.NEAREST).save(carpeta / nombre, quality=86, optimize=True)
            ev[lado] = {'escena': item['id'], 'fecha': item['properties']['datetime'][:10],
                        'despejado': round(claro * 100), 'centro_despejado': round(centro * 100),
                        'nube_escena': item['properties'].get('eo:cloud_cover'),
                        'imagen': f'evidencias/{nombre}', 'stac': f"{STAC}/collections/sentinel-2-l2a/items/{item['id']}"}
            hechas += 1
        ev['completa'] = bool(ev.get('antes') and ev.get('despues'))
        ev['generada'] = hoy.isoformat()
        e['evidencia'] = ev
        log(f"  evidencia {e['id']}: antes {(ev.get('antes') or {}).get('fecha', '—')}, después {(ev.get('despues') or {}).get('fecha', 'aún sin escena despejada')}")
    return hechas
