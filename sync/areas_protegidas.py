"""Descarga las áreas protegidas terrestres de Panamá que tocan la región, desde el servicio
público de la WDPA (UNEP-WCMC e IUCN), y las guarda simplificadas en data/areas_protegidas.geojson.

Uso: py sync/areas_protegidas.py
"""
import json, urllib.parse, urllib.request, datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SERVICIO = ('https://data-gis.unep-wcmc.org/server/rest/services/ProtectedSites/'
            'The_World_Database_of_Protected_Areas/MapServer/1/query')
BBOX = (-82.10, 7.00, -79.85, 9.20)  # oeste, sur, este, norte de las cuatro provincias
CAMPOS = 'site_id,name,desig,desig_eng,iucn_cat,status,status_yr,realm,gov_type,mang_auth,gis_area'


def descargar():
    params = {
        'where': "iso3='PAN'",
        'geometry': ','.join(map(str, BBOX)), 'geometryType': 'esriGeometryEnvelope', 'inSR': 4326,
        'spatialRel': 'esriSpatialRelIntersects', 'outFields': CAMPOS, 'outSR': 4326,
        'maxAllowableOffset': 0.0004, 'geometryPrecision': 5, 'f': 'geojson',
    }
    with urllib.request.urlopen(SERVICIO + '?' + urllib.parse.urlencode(params), timeout=120) as r:
        datos = json.load(r)
    if 'features' not in datos:
        raise RuntimeError(f'Respuesta inesperada de la WDPA: {str(datos)[:300]}')
    # Solo áreas terrestres o costeras: las marinas no contienen bosque que pueda generar alertas
    datos['features'] = [f for f in datos['features'] if f['properties'].get('realm') != 'Marine' and f.get('geometry')]
    datos['metadata'] = {
        'fuente': 'UNEP-WCMC e IUCN, Protected Planet: World Database on Protected and Conserved Areas (WDPCA)',
        'servicio': SERVICIO, 'descargado': datetime.date.today().isoformat(),
        'licencia': 'Uso no comercial con atribución. Ver https://www.protectedplanet.net/en/legal',
        'limitaciones': 'Los límites pueden diferir de los oficiales del SINAP (MiAMBIENTE); geometrías simplificadas a unos 40 m.',
    }
    salida = RAIZ / 'data' / 'areas_protegidas.geojson'
    salida.write_text(json.dumps(datos, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(len(datos['features']), 'áreas protegidas guardadas en', salida.relative_to(RAIZ))


if __name__ == '__main__':
    descargar()
