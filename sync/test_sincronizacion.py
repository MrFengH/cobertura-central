"""Pruebas del motor de sincronización con datos de prueba (fixtures sintéticos, no se publican).

  py sync/test_sincronizacion.py

Usa una copia temporal de data/ para no tocar la base real.
"""
import json, os, shutil, sys, tempfile
from datetime import date
from pathlib import Path
from unittest.mock import patch

ORIGEN = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix='cc_prueba_'))
shutil.copytree(ORIGEN / 'data', TMP / 'data', ignore=shutil.ignore_patterns('estado', 'resumen.json', 'eventos.json', 'sincronizacion.json', 'historial.json', 'piloto'))
os.environ['CC_RAIZ'] = str(TMP)
sys.path.insert(0, str(Path(__file__).parent))
import sincronizar as S  # noqa: E402
import sentinel  # noqa: E402
from PIL import Image
import numpy as np
from rasterio.errors import RasterioIOError

HOY = date(2026, 12, 10)


def px(f, c, fecha, conf, lon=-81.10, lat=8.30):
    # Celdas vecinas de una misma tesela dentro de Santa Fe/Veraguas (coordenadas aproximadas)
    return {'x': 1125, 'y': 1945, 'f': f, 'c': c, 'lon': lon + c * 0.00034, 'lat': lat - f * 0.00034,
            'fecha': fecha, 'confianza': conf, 'ha': 0.2}


LOTE_1 = [px(10, 10, '2026-11-20', 2), px(10, 11, '2026-11-21', 3), px(11, 10, '2026-11-22', 3),
          px(200, 200, '2026-11-02', 4)]   # esta última está a varios km: otro evento


def correr(lote, version, forzar=False):
    return S.sincronizar(forzar=forzar, hoy=HOY, leer=lambda *a: (list(lote), 0), version=version, evidencias=False, log=lambda *_: None)


def leer(n):
    return json.loads((TMP / 'data' / n).read_text(encoding='utf-8'))


def prueba():
    # 1. Carga inicial: nada se marca como "nuevo"
    c, r = correr(LOTE_1, 'v1')
    assert c == 0 and r['tipo'] == 'carga_inicial' and r['nuevas'] == 4, r
    ev = leer('eventos.json')['eventos']
    assert len(ev) == 2, [e['celdas'] for e in ev]
    assert all(e['origen'] == 'carga_inicial' for e in ev) and r['eventos_nuevos'] == 0
    # 2. Misma versión, sin forzar: no se reprocesa
    c, r = correr(LOTE_1, 'v1')
    assert r['estado'] == 'sin_cambios', r
    # 3. Mismos datos, forzado: cero duplicados
    c, r = correr(LOTE_1, 'v2', forzar=True)
    assert r['nuevas'] == 0 and r['detecciones_totales'] == 4 and r['eventos_nuevos'] == 0, r
    # 4. Sube la confianza de una detección conocida y aparece una celda nueva junto al primer evento
    lote = [dict(p) for p in LOTE_1]
    lote[0]['confianza'] = 3
    lote.append(px(12, 10, '2026-11-28', 3))
    c, r = correr(lote, 'v3')
    assert r['actualizadas'] == 1 and r['nuevas'] == 1 and r['detecciones_totales'] == 5, r
    ev = {e['celdas']: e for e in leer('eventos.json')['eventos']}
    grande = ev[4]
    assert grande['detecciones_nuevas'] == 1 and grande['origen'] == 'carga_inicial', grande  # evento ya conocido que creció
    ids_antes = {e['id'] for e in leer('eventos.json')['eventos']}
    # 5. Una celda lejana nueva crea un evento nuevo y conserva los identificadores anteriores
    lote.append(px(120, 60, '2026-12-01', 4))
    c, r = correr(lote, 'v4')
    eventos = leer('eventos.json')['eventos']
    assert r['eventos_nuevos'] == 1 and ids_antes <= {e['id'] for e in eventos}, r
    nuevo = [e for e in eventos if e['origen'] == 'nueva']
    assert len(nuevo) == 1 and nuevo[0]['confianza_max'] == 4
    # 6. Fallo de la fuente: se conserva la última base válida
    antes = (TMP / 'data' / 'eventos.json').read_bytes()
    def roto(*a):
        raise RuntimeError('Cobertura incompleta: 3 teselas fallaron (simulado en la prueba)')
    c, r = S.sincronizar(hoy=HOY, leer=roto, version='v5', evidencias=False, log=lambda *_: None)
    assert c == 1 and r['estado'] == 'fallida'
    assert (TMP / 'data' / 'eventos.json').read_bytes() == antes, 'la base cambió tras un fallo'
    st = leer('sincronizacion.json')
    assert st['ultimo_intento']['estado'] == 'fallida' and st['ultima_exitosa']['version_fuente'] == 'v4'
    assert [h['estado'] for h in leer('historial.json')][:2] == ['fallida', 'exitosa']
    # 7. Prioridad: criterios acotados y explícitos
    p, comp = S.prioridad(4, 12, ('X', 'PN', 0), '2026-12-09', HOY)
    assert 90 <= p <= 100 and all(0 <= v <= 1 for v in comp.values()), (p, comp)
    p, _ = S.prioridad(2, .14, None, '2026-09-01', HOY)
    assert p == 0

    # 8. La misma versión permite procesar la cola local en lotes, sin leer GFW.
    item = {'id': 'escena-prueba', 'properties': {'datetime': '2026-10-01T12:00:00Z'}}
    def escena(lon, lat, desde, *_):
        if desde >= '2026-11-01':
            return None, 'sin_escenas_aptas', None
        return (item, (.9, 1), Image.new('RGB', (64, 64))), 'disponible', None

    sin_cambios = {n: (TMP / 'data' / n).read_bytes() for n in ('estado/detecciones.json', 'resumen.json')}
    meta = leer('eventos.json')
    ultima = leer('sincronizacion.json')['ultima_exitosa']
    with patch.object(sentinel, '_escena', side_effect=escena), patch.object(S, 'EVIDENCIAS_POR_CORRIDA', 1):
        with patch.object(S.gfw, 'leer_region', side_effect=AssertionError('GFW no debe leer teselas')) as fuente:
            for restantes in (2, 1, 0):
                c, r = S.sincronizar(hoy=HOY, version='v4', log=lambda *_: None)
                assert c == 0 and r['estado'] == 'sin_cambios' and r['evidencias']['procesados'] == 1, r
                base = leer('eventos.json')
                assert sum(e['evidencia'] is None for e in base['eventos']) == restantes
                assert all(base[k] == v for k, v in meta.items() if k != 'eventos')
            assert not fuente.called
    assert leer('sincronizacion.json')['ultima_exitosa'] == ultima
    assert all((TMP / 'data' / n).read_bytes() == b for n, b in sin_cambios.items())
    assert len(list((TMP / 'evidencias').glob('*.jpg'))) == 3

    # 9. Una caída de GFW tampoco impide enriquecer eventos ya publicados.
    with patch.object(sentinel, '_escena', side_effect=escena):
        c, r = S.sincronizar(hoy=HOY.replace(day=15), leer=roto, version='v6', log=lambda *_: None)
    assert c == 1 and r['estado'] == 'fallida' and r['evidencias']['procesados'] == 3, r
    assert leer('sincronizacion.json')['ultima_exitosa'] == ultima
    assert all((TMP / 'data' / n).read_bytes() == b for n, b in sin_cambios.items())
    print('OK: 9 pruebas de sincronización superadas')

    # 10. El error de una escena no oculta una candidata válida más allá de la octava.
    items = [{'id': str(n), 'assets': {'visual': {'href': 'muestra'}}} for n in range(9)]
    calidades = [RasterioIOError('lectura fallida'), *([(.5, .5)] * 7), (.8, 1)]
    descartadas = set()
    with patch.object(sentinel, '_buscar', return_value=items), patch.object(sentinel, '_despejado', side_effect=calidades), \
         patch.object(sentinel, '_ventana', return_value=np.zeros((3, 64, 64))):
        r, estado, error = sentinel._escena(-81, 8, '2026-10-01', '2026-10-30', True, 24, None, descartadas)
        assert r[0]['id'] == '8' and estado == 'disponible' and error is None
        assert descartadas == {str(n) for n in range(1, 8)}

    # 11. Dos puntos vecinos comparten las consultas mensuales y filtran por su propia huella.
    def metadatos(identificador, fecha, huella):
        from shapely.geometry import mapping
        return {'id': identificador, 'geometry': mapping(huella), 'properties': {'datetime': fecha}}

    with patch.object(sentinel, '_leer_catalogo', return_value=[
        metadatos('cubre', '2026-11-10', sentinel.box(-81.48, 8, -81.27, 8.2)),
        metadatos('fuera-de-fecha', '2026-11-02', sentinel.box(-81.48, 8, -81.27, 8.2)),
        metadatos('fuera-del-centro', '2026-11-12', sentinel.box(-81.46, 8.19, -81.4, 8.23)),
    ]) as catalogo:
        for lon in (-81.42, -81.41):
            r = list(sentinel._buscar(lon, 8.1, '2026-11-03', '2026-11-30', True, TMP))
            assert [i['id'] for i in r] == ['cubre']
        assert catalogo.call_count == 1
    print('OK: 2 pruebas de búsqueda Sentinel-2 superadas')


if __name__ == '__main__':
    try:
        prueba()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
