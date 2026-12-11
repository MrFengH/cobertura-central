"""Procesa evidencias Sentinel-2 en la base local, sin consultar GFW."""
import argparse
import json
import os
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import sentinel

ESPERA_DIAS = 5
MAX_INTENTOS = 8
MAX_TRABAJADORES = 12


def hoy_panama():
    return datetime.now(timezone(timedelta(hours=-5))).date()


@contextmanager
def bloquear(raiz):
    cache = raiz / '.cache-sentinel'
    cache.mkdir(exist_ok=True)
    conexion = sqlite3.connect(cache / 'ejecucion.sqlite', timeout=0)
    try:
        try:
            conexion.execute('BEGIN IMMEDIATE')
        except sqlite3.OperationalError as err:
            if err.sqlite_errorcode != sqlite3.SQLITE_BUSY:
                raise
            raise RuntimeError('Ya hay una sincronización o carga de evidencias en esta copia.') from err
        yield cache
    finally:
        conexion.close()


def elegible(evento, hoy, sin_espera):
    ev = evento.get('evidencia') or {}
    if (ev.get('antes') or {}).get('imagen') and (ev.get('despues') or {}).get('imagen'):
        return False
    if ev.get('intentos', 0) - ev.get('fallos', 0) >= MAX_INTENTOS:
        return False
    ultimo = ev.get('ultimo_intento')
    if not ultimo:
        return True
    dias = (hoy - date.fromisoformat(ultimo)).days
    return dias >= ESPERA_DIAS or (sin_espera and (dias > 0 or not ev.get('estado')))


def actualizar(raiz, cache, hoy, limite=None, trabajadores=4, max_escenas=sentinel.MAX_ESCENAS,
               sin_espera=False, nueva_sync=None, log=print):
    inicio = time.monotonic()
    ruta = raiz / 'data' / 'eventos.json'
    stats = {'seleccionados': 0, 'procesados': 0, 'imagenes': 0, 'estados': {}, 'con_error_descarga': 0}
    if not ruta.exists():
        log('Sentinel-2: no hay una base de eventos local.')
        return stats
    base = json.loads(ruta.read_text(encoding='utf-8'))
    cola = [e for e in base['eventos'] if elegible(e, hoy, sin_espera)]
    cola.sort(key=lambda e: (e.get('primera_sync') != nueva_sync, -e['prioridad'], e['id']))
    cola = cola[:limite]
    if limite is None:
        # Las escenas y los bloques de los mosaicos se reutilizan entre eventos cercanos.
        cola.sort(key=lambda e: (int(e['lon'] * 40), int(e['lat'] * 40), e['fecha_inicio']))
    stats['seleccionados'] = len(cola)
    log(f'Sentinel-2: {len(cola)} eventos seleccionados, {trabajadores} trabajadores, '
        f'hasta {max_escenas} lecturas nuevas por lado.')
    if not cola:
        return stats
    carpeta = raiz / 'evidencias'
    carpeta.mkdir(exist_ok=True)
    cambios = 0
    with ThreadPoolExecutor(max_workers=trabajadores) as ejecutor:
        tareas = {ejecutor.submit(sentinel.procesar, e, carpeta, cache, hoy, max_escenas): e for e in cola}
        try:
            for tarea in as_completed(tareas):
                e = tareas[tarea]
                ev, imagenes = tarea.result()
                e['evidencia'] = ev
                estado = ev['estado']
                stats['procesados'] += 1
                stats['imagenes'] += imagenes
                stats['estados'][estado] = stats['estados'].get(estado, 0) + 1
                stats['con_error_descarga'] += bool(ev.get('errores'))
                cambios += 1
                if cambios == 10:
                    sentinel._guardar(ruta, base)
                    cambios = 0
                detalle = ', '.join(ev.get('errores', {}).values())
                log(f"  {stats['procesados']}/{len(cola)} {e['id']}: {estado}, "
                    f"{imagenes} imágenes nuevas" + (f' ({detalle})' if detalle else ''))
        finally:
            for tarea in tareas:
                tarea.cancel()
            if cambios:
                sentinel._guardar(ruta, base)
    stats['duracion_s'] = round(time.monotonic() - inicio, 1)
    return stats


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--limite', type=int, help='máximo de eventos (por defecto, todos los elegibles)')
    ap.add_argument('--trabajadores', type=int, default=4, help=f'eventos en paralelo (1–{MAX_TRABAJADORES})')
    ap.add_argument('--max-escenas', type=int, default=sentinel.MAX_ESCENAS,
                    help=f'lecturas nuevas por lado (1–{sentinel.TOPE_ESCENAS})')
    ap.add_argument('--sin-espera', action='store_true', help='adelanta un reintento por día por evento incompleto')
    a = ap.parse_args()
    if a.limite is not None and a.limite < 1:
        ap.error('--limite debe ser mayor que cero')
    if not 1 <= a.trabajadores <= MAX_TRABAJADORES or not 1 <= a.max_escenas <= sentinel.TOPE_ESCENAS:
        ap.error(f'usa 1–{MAX_TRABAJADORES} trabajadores y 1–{sentinel.TOPE_ESCENAS} escenas')
    raiz = Path(os.environ.get('CC_RAIZ', Path(__file__).resolve().parent.parent))
    with bloquear(raiz) as cache:
        stats = actualizar(raiz, cache, hoy_panama(), a.limite, a.trabajadores, a.max_escenas, a.sin_espera)
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == '__main__':
    main()
