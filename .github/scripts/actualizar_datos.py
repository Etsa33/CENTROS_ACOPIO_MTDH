# Consulta la API de centros de acopio y genera data/stock_centros.csv y data/bienes_centros.csv (con el script 18).
# Lo ejecuta .github/workflows/publicar.yml. Convención de los datos: docs/API_CENTROS_ACOPIO.md
# Los registros de Actions son públicos: aquí nunca se imprime la dirección, la clave, la respuesta ni nombres de personas.
import http.client, json, os, pathlib, re, subprocess, sys, tempfile, time, urllib.error, urllib.request
from datetime import datetime, timedelta, timezone

RAIZ = pathlib.Path(__file__).resolve().parents[2]
ARCHIVOS = ('stock_centros.csv', 'bienes_centros.csv')
ECUADOR = timezone(timedelta(hours=-5))
ESQUEMA = 'https://' # sin cifrado la clave viajaría a la vista
INTENTOS, PAUSA = 3, 20

class Fallo(Exception): pass

def consultar():
    url, clave = os.environ.get('API_URL', '').strip(), os.environ.get('API_KEY', '').strip()
    if not url or not clave: raise Fallo('faltan los secretos API_URL o API_KEY')
    if not url.startswith(ESQUEMA): raise Fallo(f'API_URL debe empezar con {ESQUEMA}')
    for i in range(1, INTENTOS + 1):
        try:
            sol = urllib.request.Request(url, json.dumps({'api_key': clave}).encode(), method='POST',
                                         headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': 'actualizacion-datos/1.0'})
            with urllib.request.urlopen(sol, timeout=60) as r: return json.loads(r.read().decode('utf-8-sig'))
        except urllib.error.HTTPError as e:
            motivo = f'la API respondió con el código HTTP {e.code}' + (' (clave rechazada: revise el secreto API_KEY)' if e.code in (401, 403) else '')
            if e.code < 500 and e.code != 429: raise Fallo(motivo) from None
        except ValueError: raise Fallo('la respuesta de la API no es JSON válido') from None
        except (OSError, http.client.HTTPException) as e: motivo = f'no se pudo conectar con la API ({type(getattr(e, "reason", e)).__name__})'
        print(f'Intento {i} de {INTENTOS}: {motivo}')
        if i < INTENTOS: time.sleep(PAUSA)
    raise Fallo(motivo)

def validar(filas):
    if not isinstance(filas, list) or not all(isinstance(f, dict) and 'centro_id' in f and 'grupo' in f for f in filas):
        raise Fallo('la respuesta no es la lista de centros acordada')
    geo = json.loads((RAIZ / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))
    esperados, llegan = {f['properties']['n'] for f in geo['features']}, {f['centro_id'] for f in filas}
    if llegan != esperados: raise Fallo(f'faltan los centros {sorted(esperados - llegan)} y sobran {len(llegan - esperados)}')
    if len({(f['centro_id'], f['grupo']) for f in filas}) != len(filas): raise Fallo('hay filas repetidas de centro y bien')

def generar(filas):
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp) / 'api.json'
        base.write_text(json.dumps(filas), encoding='utf-8')
        r = subprocess.run([sys.executable, '-I', str(RAIZ / 'scripts/18_stock_centros.py'), str(RAIZ), str(base), datetime.now(ECUADOR).strftime('%Y-%m-%d %H:%M')],
                           capture_output=True, text=True, encoding='utf-8', errors='replace', env={**os.environ, 'PYTHONIOENCODING': 'utf-8', 'API_URL': '', 'API_KEY': ''})
    if r.returncode:
        # el mensaje completo incluye la fila con el nombre del responsable: solo se informa el tipo de error, el centro y el bien
        error = (r.stderr.strip().splitlines() or ['desconocido'])[-1]
        fila = re.search(r"'centro_id': (\d+).*?'grupo': (?:'([\w-]*)'|None)", error)
        raise Fallo(f'el script 18 se detuvo: {re.split(r"[: ]", error)[0]}' + (f', centro {fila[1]}, bien {fila[2]}' if fila else ''))
    print(r.stdout)

def usar_publicados(originales):
    """Recupera los dos CSV que ya están en la web, para que un cambio del mapa no devuelva datos antiguos."""
    try:
        nuevos = {}
        for a in ARCHIVOS:
            with urllib.request.urlopen(f"{os.environ['SITIO']}/data/{a}?t={int(time.time())}", timeout=60) as r: nuevos[a] = r.read()
            if nuevos[a].splitlines()[0] != originales[a].splitlines()[0]: raise ValueError('columnas distintas')
        origen = 'los últimos publicados en la web'
    except (OSError, ValueError, KeyError, IndexError): nuevos, origen = originales, 'los guardados en el repositorio'
    for a in ARCHIVOS: (RAIZ / 'data' / a).write_bytes(nuevos[a])
    return origen

def main():
    originales = {a: (RAIZ / 'data' / a).read_bytes() for a in ARCHIVOS}
    try:
        filas = consultar(); validar(filas); generar(filas)
    except Exception as error:
        # de un error imprevisto solo se informa el tipo: su texto podría contener la dirección
        e = error if isinstance(error, Fallo) else f'error imprevisto ({type(error).__name__})'
        if os.environ.get('CONSERVAR_SI_FALLA') != 'true':
            print(f'::error::No se actualizaron los datos y no se publica nada: {e}'); return 1
        print(f'::warning::No se actualizaron los datos: {e}. Se publica el mapa con {usar_publicados(originales)}.')
    return 0

if __name__ == '__main__': sys.exit(main())
