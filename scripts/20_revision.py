# index.html (versión pública, un módulo) -> revision.html (portada, 5 módulos)
# Uso: python -I scripts/20_revision.py .     (ejecutar después de cada cambio de index.html)
import pathlib, sys
r = pathlib.Path(sys.argv[1]); t = (r / 'index.html').read_bytes().decode('utf-8')
def cambiar(a, b):
    global t
    assert t.count(a) == 1, (t.count(a), a[:80]); t = t.replace(a, b)
i, j = t.index('<!-- un-modulo:'), t.index('<body class="'); t = t[:i] + '<!-- generado por scripts/20_revision.py a partir de index.html: no editar a mano -->\n' + t[j:]
cambiar('info-abierta un-modulo sin-tr">', 'info-abierta en-inicio sin-tr">')
cambiar('<title>', '<meta name="robots" content="noindex">\n<title>Revisión · ')
cambiar('<p>Plan de Actuación: Juntos ante el Fenómeno de El Niño</p>', '<p>Plan de Actuación: Juntos ante el Fenómeno de El Niño · Versión en revisión</p>')
(r / 'revision.html').write_bytes(t.encode('utf-8')); print('revision.html listo')