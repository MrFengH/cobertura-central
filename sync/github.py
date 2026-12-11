"""Integración auxiliar con GitHub Issues (solo dentro de GitHub Actions).

  py sync/github.py notificar   # avisa de eventos nuevos de prioridad alta y de fallos de sincronización
  py sync/github.py casos       # copia el estado de los casos abiertos como Issues a data/casos.json

Usa GITHUB_TOKEN y GITHUB_REPOSITORY, que GitHub Actions entrega al workflow y que nunca llegan a la página.
Sin esas variables funciona en modo de prueba: imprime lo que haría y no escribe en GitHub.

Evita duplicados así:
  * data/notificaciones.json guarda qué eventos ya se notificaron y en qué Issue.
  * Un fallo de sincronización abre como máximo un Issue con la etiqueta "sync-fallida"; si ya hay uno abierto,
    solo agrega un comentario. Cuando una sincronización vuelve a funcionar, lo cierra.
  * Un caso se identifica por el marcador <!-- cc:caso EV-XXXXXXXX --> del cuerpo del Issue. Si hay más de un Issue
    para el mismo evento, se usa el más antiguo y los demás se marcan como duplicados en data/casos.json.
"""
import json, os, re, sys, urllib.request
from pathlib import Path

RAIZ = Path(os.environ.get('CC_RAIZ', Path(__file__).resolve().parent.parent))
DATOS = RAIZ / 'data'
TOKEN = os.environ.get('GITHUB_TOKEN')
REPO = os.environ.get('GITHUB_REPOSITORY')
PRUEBA = not (TOKEN and REPO)
APP = os.environ.get('CC_APP_URL', f"https://{REPO.split('/')[0].lower()}.github.io/{REPO.split('/')[1]}/" if REPO else '')
MARCA = re.compile(r'<!--\s*cc:caso\s+(EV-[0-9A-F]{8}|RC-[A-Z0-9]+)\s*-->')
ESTADOS = {'estado:en-revision': 'En revisión', 'estado:en-seguimiento': 'En seguimiento',
           'estado:remitido': 'Remitido', 'estado:cerrado': 'Cerrado'}


def api(metodo, ruta, datos=None):
    if PRUEBA:
        print(f'[prueba] {metodo} {ruta}', json.dumps(datos, ensure_ascii=False)[:300] if datos else '')
        return [] if metodo == 'GET' else {'number': 0, 'html_url': ''}
    req = urllib.request.Request(f'https://api.github.com/repos/{REPO}{ruta}', method=metodo,
                                 data=json.dumps(datos).encode() if datos else None,
                                 headers={'Authorization': f'Bearer {TOKEN}', 'Accept': 'application/vnd.github+json',
                                          'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'cobertura-central'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def leer(nombre, defecto):
    p = DATOS / nombre
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else defecto


def guardar(nombre, datos):
    (DATOS / nombre).write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding='utf-8')


def notificar():
    historial = leer('historial.json', [])
    if not historial:
        return
    ultimo = historial[0]
    reg = leer('notificaciones.json', {'notificados': {}, 'issue_fallo': None})
    abiertos = api('GET', '/issues?state=open&labels=sync-fallida')
    if ultimo['estado'] == 'fallida':
        texto = f"La sincronización `{ultimo['id']}` falló.\n\n```\n{ultimo.get('error', '')}\n```\n\nLa aplicación sigue mostrando la última base válida."
        if abiertos:
            api('POST', f"/issues/{abiertos[0]['number']}/comments", {'body': texto})
        else:
            i = api('POST', '/issues', {'title': 'Sincronización con GFW fallida', 'body': texto, 'labels': ['sync-fallida']})
            reg['issue_fallo'] = i['number']
    elif ultimo['estado'] in ('exitosa', 'sin_cambios'):
        for i in abiertos:
            api('POST', f"/issues/{i['number']}/comments", {'body': f"Resuelto: la sincronización `{ultimo['id']}` terminó bien."})
            api('PATCH', f"/issues/{i['number']}", {'state': 'closed'})
    if ultimo['estado'] == 'exitosa' and ultimo.get('eventos_nuevos'):
        eventos = leer('eventos.json', {}).get('eventos', [])
        nuevos = [e for e in eventos if e['primera_sync'] == ultimo['id'] and e['origen'] == 'nueva'
                  and e['prioridad'] >= 60 and e['id'] not in reg['notificados']]
        if nuevos:
            filas = '\n'.join(f"| [{e['id']}]({APP}#/alertas/{e['id']}) | {e['prioridad']} | {e['distrito']}, {e['provincia']} | "
                              f"{e['ha']} ha | {e['fecha_inicio']} | {(e.get('area_protegida') or {}).get('nombre', '—') if (e.get('area_protegida') or {}).get('distancia_m', 1e9) <= 5000 else '—'} |"
                              for e in nuevos[:30])
            cuerpo = (f"{len(nuevos)} posibles eventos de pérdida forestal nuevos con prioridad operativa alta "
                      f"(sincronización `{ultimo['id']}`, fuente GFW `{ultimo.get('version_fuente')}`).\n\n"
                      "| Evento | Prioridad | Ubicación | Superficie con alerta | Primera detección | Área protegida (≤ 5 km) |\n|---|---|---|---|---|---|\n"
                      f"{filas}\n\nSon detecciones satelitales sin verificar. Revísalas en el Centro de alertas.")
            i = api('POST', '/issues', {'title': f"{len(nuevos)} alertas nuevas de prioridad alta · {ultimo['fin'][:10]}",
                                        'body': cuerpo, 'labels': ['alerta-automatica']})
            for e in nuevos:
                reg['notificados'][e['id']] = {'issue': i['number'], 'sync': ultimo['id']}
    if not PRUEBA:
        guardar('notificaciones.json', reg)


def casos():
    issues, pagina = [], 1
    while True:
        lote = api('GET', f'/issues?state=all&per_page=100&page={pagina}')
        issues += [i for i in lote if 'pull_request' not in i]
        if len(lote) < 100:
            break
        pagina += 1
    por_evento = {}
    for i in sorted(issues, key=lambda i: i['number']):
        m = MARCA.search(i.get('body') or '')
        if not m:
            continue
        etiquetas = [l['name'] for l in i['labels']]
        estado = 'Cerrado' if i['state'] == 'closed' else next((ESTADOS[l] for l in etiquetas if l in ESTADOS), 'Abierto')
        caso = {'issue': i['number'], 'url': i['html_url'], 'titulo': i['title'], 'estado': estado,
                'responsables': [a['login'] for a in i['assignees']], 'comentarios': i['comments'],
                'creado': i['created_at'], 'actualizado': i['updated_at']}
        if m.group(1) in por_evento:
            por_evento[m.group(1)].setdefault('duplicados', []).append(i['number'])
        else:
            por_evento[m.group(1)] = caso
    salida = {'actualizado': __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'), 'casos': por_evento}
    if PRUEBA:
        print('[prueba] casos encontrados:', len(por_evento))
    else:
        guardar('casos.json', salida)


if __name__ == '__main__':
    {'notificar': notificar, 'casos': casos}[sys.argv[1]]()
