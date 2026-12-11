"""Lectura de las alertas integradas de Global Forest Watch desde sus teselas públicas (sin clave).

Cada tesela se pide dos veces:
  * render_type=true_color respeta el período y la máscara de cobertura arbórea: define QUÉ píxeles cuentan.
  * render_type=encoded trae, por píxel, la fecha (R*255+G días desde 2014-12-31) y la confianza (canal alfa).
Comprobado el 10-12-2026: alfa 4 = nominal, 8 = alta, 24 = máxima, coherente con los colores de true_color.
"""
import io, math, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
import numpy as np
from PIL import Image

FUENTE = 'https://tiles.globalforestwatch.org/gfw_integrated_dist_alerts'
Z = 12
BASE = date(2014, 12, 31)
ALFA_CONFIANZA = {4: 2, 8: 3, 24: 4}
COLOR_CONFIANZA = {(237, 164, 194): 2, (220, 102, 153): 3, (201, 42, 109): 4}
RADIO = 6378137
MEDIO = math.pi * RADIO
LADO = 2 * MEDIO / 2 ** Z   # metros por tesela
PIX = LADO / 256            # unos 38 m por píxel a zoom 12


class SinRedireccion(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def version_vigente():
    """Versión publicada hoy: /latest responde con una redirección a /vAAAAMMDD."""
    abridor = urllib.request.build_opener(SinRedireccion)
    try:
        abridor.open(f'{FUENTE}/latest/dynamic/{Z}/1124/1938.png', timeout=30)
    except urllib.error.HTTPError as e:
        destino = e.headers.get('Location', '')
        if e.code in (301, 302, 307, 308) and '/v' in destino:
            return destino.split('/')[2]
        raise RuntimeError(f'GFW respondió {e.code} al resolver la versión vigente')
    raise RuntimeError('GFW no redirigió /latest a una versión')


def tesela_de(lon, lat):
    n = 2 ** Z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def caja_tesela(x, y):
    """(oeste, sur, este, norte) en grados."""
    n = 2 ** Z
    lon = lambda i: i / n * 360 - 180
    lat = lambda j: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * j / n))))
    return lon(x), lat(y + 1), lon(x + 1), lat(y)


def centro_pixel(x, y, fila, col):
    mx = -MEDIO + x * LADO + (col + .5) * PIX
    my = MEDIO - y * LADO - (fila + .5) * PIX
    return math.degrees(mx / RADIO), math.degrees(math.atan(math.sinh(my / RADIO)))


def _png(url, intentos=3):
    ultimo = None
    for i in range(intentos):
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                return np.array(Image.open(io.BytesIO(r.read())).convert('RGBA'))
        except Exception as e:  # red, 5xx o PNG truncado: se reintenta
            ultimo = e
            time.sleep(2 + 3 * i)
    raise RuntimeError(f'{url.split("?")[0]}: {ultimo}')


def leer_tesela(version, x, y, desde, hasta, bosque=30):
    q = {'start_date': desde, 'end_date': hasta, 'alert_confidence': 'low', 'tree_cover_density_threshold': bosque}
    base = f'{FUENTE}/{version}/dynamic/{Z}/{x}/{y}.png?'
    color = _png(base + urllib.parse.urlencode({**q, 'render_type': 'true_color'}))
    filas, cols = np.where(color[:, :, 3] == 255)
    if not len(filas):
        return [], 0
    cod = _png(base + urllib.parse.urlencode({**q, 'render_type': 'encoded'}))
    salida, descartes = [], 0
    for f, c in zip(filas.tolist(), cols.tolist()):
        r, g, _, a = (int(v) for v in cod[f, c])
        fecha = (BASE + timedelta(days=r * 255 + g)).isoformat()
        nivel = ALFA_CONFIANZA.get(a) or COLOR_CONFIANZA.get(tuple(int(v) for v in color[f, c, :3]))
        if not (desde <= fecha <= hasta) or not nivel:
            descartes += 1  # el píxel codificado no coincide con el filtrado: no se inventa fecha ni confianza
            continue
        lon, lat = centro_pixel(x, y, f, c)
        ha = (PIX * math.cos(math.radians(lat))) ** 2 / 1e4
        salida.append({'x': x, 'y': y, 'f': f, 'c': c, 'lon': lon, 'lat': lat, 'fecha': fecha, 'confianza': nivel, 'ha': ha})
    return salida, descartes


def leer_region(version, teselas, desde, hasta, hilos=12, progreso=print):
    """Lee todas las teselas; si alguna falla tras los reintentos, la cobertura es incompleta y se aborta."""
    pixeles, descartes, errores = [], 0, []
    with ThreadPoolExecutor(max_workers=hilos) as pool:
        tareas = {pool.submit(leer_tesela, version, x, y, desde, hasta): (x, y) for x, y in teselas}
        for i, t in enumerate(as_completed(tareas), 1):
            try:
                p, d = t.result()
                pixeles += p
                descartes += d
            except Exception as e:
                errores.append(str(e))
            if i % 50 == 0:
                progreso(f'  {i}/{len(teselas)} teselas · {len(pixeles)} detecciones')
    if errores:
        raise RuntimeError(f'Cobertura incompleta: {len(errores)} teselas fallaron. Primera: {errores[0]}')
    return pixeles, descartes
