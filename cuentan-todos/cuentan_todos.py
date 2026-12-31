#!/usr/bin/env python3
"""LO QUE CUENTAN TODOS (31 dic 2026, EN PRUEBAS).

Lee los titulares que ya recogen los noticias-N.json, se queda con los aparecidos en las
últimas 24 horas, junta los que hablan de la misma noticia y guarda el resultado en
cuentan-todos/noticias.json. No toca ningún otro archivo ni publica nada en los blogs.

Uso: python3 cuentan_todos.py --repo RUTA_DEL_REPO --salida noticias.json [--sin-red]
"""
import argparse, collections, datetime, html, io, json, os, re, subprocess, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse, unquote
import numpy as np
from sklearn.cluster import AgglomerativeClustering
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

AQUI = os.path.dirname(os.path.abspath(__file__))
FILAS = [(6, 3814), (4226, 4535)]          # filas de GENERADOR_NOTICIAS con medios de España
HORAS = 24
MIN_MEDIOS, MIN_LOCAL, MAX_NOTICIAS, MAX_LOCAL = 4, 3, 36, 8
DISTANCIA = 0.80
NUCLEO = 0.55
CFG = json.load(open(os.path.join(AQUI, 'medios.json'), encoding='utf-8'))
NOMBRES, GRANDES, FUERA = CFG['nombres'], set(CFG['grandes']), set(CFG['fuera'])

# ---------- lectura ----------
def git(repo, *a, entrada=None):
    return subprocess.run(['git', '-C', repo, *a], input=entrada, capture_output=True, check=True).stdout

def blobs(repo, rev):
    d = {}
    for l in git(repo, 'ls-tree', '-r', rev).decode('utf-8', 'replace').splitlines():
        meta, ruta = l.split('\t', 1)
        m = re.fullmatch(r'noticias-(\d+)\.json', ruta)
        if m and any(a <= int(m[1]) <= b for a, b in FILAS):
            d[int(m[1])] = meta.split()[2]
    return d

def leer_blobs(repo, ids):
    ids = sorted(ids)
    s = git(repo, 'cat-file', '--batch', entrada=('\n'.join(ids) + '\n').encode())
    f, d = io.BytesIO(s), {}
    for i in ids:
        cab = f.readline().split()
        if len(cab) < 3: continue
        d[i] = f.read(int(cab[2])); f.read(1)
    return d

def noticias(crudo):
    try: n = json.loads(crudo).get('noticias') or []
    except Exception: return []
    return [x for x in n if isinstance(x, dict) and x.get('titulo') and str(x.get('link', '')).startswith('http')]

def limpia_link(l): return l.split('?')[0].split('#')[0]

def rev_hace(repo, horas, ahora):
    t = (ahora - datetime.timedelta(hours=horas)).isoformat()
    return git(repo, 'rev-list', '-1', '--before=' + t, 'HEAD').decode().strip()

# ---------- texto ----------
def nz(s): return ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if unicodedata.category(c) != 'Mn')
VACIAS = set(nz("""de la el los las un una unos unas y e o u a al del en con por para sin sobre tras entre desde hasta que se su
sus lo le les es son ha han fue ser esta este esto estos estas como mas muy ya no ni si pero cuando donde quien cual ante bajo contra
durante segun hoy ayer manana ano anos dia dias españa directo ultima hora video fotos asi nuevo nueva primer primera tres dos cuatro
cinco the of to and in per amb els les dels i nos te tu mi me hay estan sera seran van va hace hacer puede pueden todo todos toda todas
otro otra tambien porque sido era enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre""").split())
def raiz(w): return w if w.isdigit() else w[:6]
def junta(s): return re.sub(r'(?<=\d)[.,](?=\d)', '', s)          # 5.735 cuenta como un solo dato
def fichas(s): return [raiz(w) for w in re.findall(r'[a-z0-9]+', junta(nz(s))) if w not in VACIAS and (len(w) > 2 or w.isdigit()) and not re.fullmatch(r'20[23]\d', w)]

# palabras con mayúscula que no identifican una noticia concreta
COMUNES = {raiz(nz(w)) for w in """España Gobierno Ejecutivo Junta Diputación Ayuntamiento Comunidad Estado Consejo Consejería Ministerio
Congreso Senado Parlamento Pleno Alcaldía Alcalde PP PSOE Vox Sumar Podemos Guardia Civil Policía Nacional Local Tribunal Navidad Navidades
Nochebuena Nochevieja Reyes Año Año Nuevo Europa Unión UE Real Decreto Ley Universidad Hospital Plaza Calle Festival Premio Copa Liga
Fiscalía Presidente Sociedad Generalitat Xunta Región Provincia Centro Plan Fundación Asociación Bomberos Emergencias
Empleo Público Pública Oferta Concurso Escaparates Banco Alimentos Protección Consorcio Mancomunidad Servicio Salud Educación Cultura Deporte
Castilla Mancha León Andalucía Galicia Cataluña Aragón Asturias Cantabria Navarra Rioja Murcia Extremadura Canarias Baleares Valencia Valenciana
País Vasco Euskadi Unidos Estados EEUU Pontevedra Bases Presupuestos Presupuesto Subvenciones Ayudas""".split()}
def entidades(t):
    if sum(c.isupper() for c in t) > .6 * max(1, sum(c.isalpha() for c in t)): return set()
    r = set()
    pal = re.findall(r"[\wÀ-ÿ]+(?:[.,]\d+)*", t)
    for i, w in enumerate(pal):
        k = nz(w)
        if k in VACIAS or len(k) < 3 and not w[0].isdigit(): continue
        if w[0].isupper() and (i > 0 or w.isupper()) and raiz(k) not in COMUNES: r.add(raiz(k))
        elif re.fullmatch(r'\d[\d.,]*', w) and len(re.sub(r'\D', '', w)) >= 3 and not re.fullmatch(r'20[23]\d', w): r.add(re.sub(r'\D', '', w))
    return r

GENERICO = re.compile(r"""san silvestre|sant silvestre|cabalgata|reyes magos|cartero real|pajes?\b|horoscopo|santoral|nochevieja|cap d.any|fin de ano
|campanadas|preuvas|\buvas\b|loteria|euromillon|bonoloto|primitiva|\bonce\b.*(cupon|sorteo)|farmacias? de guardia|^portada|aemet|meteocat|prevision del tiempo
|el tiempo (en|hoy|para)|\bbelen(es)?\b|villancic|^horarios?\b|calendario laboral|que supermercados abren|feliz ano|precio de la luz|gasolineras? mas barat
|donde ver|como ver|a que hora|resultado y goles|en directo hoy|esquelas?|agenda (cultural|de)|crucigrama|sudoku|receta de|programacion tv|cartelera""".replace('\n', ''))

def dominio(l):
    k = re.sub(r'^(www\d?|m|amp)\.', '', urlparse(l).netloc.lower())
    for madre in ('elpais.com', 'elespanol.com', 'okdiario.com', 'eldiario.es', 'elconfidencial.com', 'abc.es', 'europapress.es', 'larazon.es'):
        if k.endswith('.' + madre) and k not in NOMBRES: return madre
    return k
def nombre(d):
    if d in NOMBRES: return NOMBRES[d]
    b = re.sub(r'\.(com|es|org|net|cat|gal|info|eus|coop|news|online)$', '', d)
    return b[:1].upper() + b[1:]

def titulo_limpio(t):
    t = html.unescape(html.unescape(t))
    t = re.sub(r'^(Galería|Vídeo|Infografía|Directo|Fotogalería|Reportaje|Entrevista|Crónica|Análisis|Crítica|Pausa de hidratación|En vídeo)(?=[A-ZÁÉÍÓÚ¿«"\d])', '', t)
    return re.sub(r'\s+', ' ', re.sub(r'^\s*(FOTOS|VÍDEO|DIRECTO|Detenido|Última hora)\s*[|.]\s*', '', t)).strip()

def fecha_vieja(l, ahora):
    hoy = ahora.date()
    ok = {(hoy - datetime.timedelta(days=k)).strftime('%Y%m%d') for k in range(-1, 3)}
    m = re.search(r'(?<!\d)(20[012]\d)[/-]?([01]\d)[/-]?([0-3]\d)(?=\D|\d{6}|$)', l)
    if m: return ''.join(m.groups()) not in ok
    m = re.search(r'/(20[012]\d)/([01]\d)/', l)
    return bool(m) and ''.join(m.groups()) not in {x[:6] for x in ok}

# ---------- fotos ----------
FOTO_NO = re.compile(r'\.(mp4|svg|gif)(\?|$)|youtu|dmcdn|logo|placeholder|default|lazy|blank|avatar|favicon|generic|sprite|1x1|-\d{2,3}x\d{2,3}\.|[_/]\d{2,3}x\d{2,3}(?!\d)|image_\d\d_\d\d/|zoomcrop$|h=[12]\d\d\b|width=[123]\d\d\b|/ws/240/', re.I)
def foto_ok(img, raices4, repes):
    """Descarta miniaturas, vídeos, la misma foto en varias noticias y las que por su nombre son de otra cosa."""
    if not img.startswith('http') or FOTO_NO.search(img) or repes[img] > 1: return False
    m = re.search(r'/(20[012]\d)/\d', img)
    if m and int(m[1]) < datetime.date.today().year - 1: return False
    arch = re.sub(r'\.\w{3,4}$', '', unquote(urlparse(img).path).rstrip('/').split('/')[-1])
    pal = [w for w in re.findall(r'[a-z]+', nz(arch)) if len(w) > 3 and w not in VACIAS and w not in ('image', 'imagen', 'whatsapp', 'foto', 'fotonoticia', 'archivo', 'scaled', 'diario', 'crop', 'social')]
    pal = [w for w in pal if re.search(r'[aeiou]', w)]
    return not (len(pal) >= 3 and not any(w[:4] in raices4 for w in pal))

def comprobar_foto(u):
    """En GitHub: que la foto se abra y mida al menos 400 de ancho."""
    try:
        from PIL import Image
        r = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/139 Safari/537.36'})
        with urllib.request.urlopen(r, timeout=8) as f:
            if not f.headers.get('Content-Type', '').startswith('image/'): return False
            w, h = Image.open(io.BytesIO(f.read(6_000_000))).size
        return w >= 400 and .9 <= w / h <= 2.6
    except Exception: return False

# ---------- categorías ----------
CAT_TITULO = [
 ('Sociedad', r'\b(detenid|detien|muert[oa]s? y|herid|atropell|incendi|explosi|accidente|colisi|apunal|asesin|atentado|violenc|desaparecid|rescat|estafa|trafico de drog|cocaina|carcel|prision|robo|sanidad alerta|gripe|hospital|arzobispo|cardenal|papa\b)'),
 ('Economía', r'\b(euribor|inflacion|ipc\b|hipotec|pensiones|salario|smi\b|bolsa|ibex|banco|empresa|paro\b|ahorro|factura|irpf|beneficio)'),
 ('Tecnología', r'\b(inteligencia artificial|\bia\b|ciberataque|hacker|meta\b|google|apple|openai|satelite|nasa|robot)'),
 ('Internacional', r'\b(trump|eeuu|estados unidos|ucrania|rusia|putin|cuba|israel|gaza|venezuela|brasil|china|iran|francia|alemania|mexico)'),
 ('Deportes', r'\b(alcaraz|liga\b|champions|barca\b|real madrid|atletico|gol\b|euroliga|fichaje|mundial|ferrari|formula 1|tenis|portero|entrenador)'),
 ('Cultura', r'\b(pelicula|actor|actriz|cantante|serie|novela|museo|disco|teatro|cine\b|taquill)'),
 ('Política', r'\b(sanchez|feijoo|abascal|ayuso|psoe|pp\b|vox|supremo|constitucional|gobierno|ministr|congreso|alcald|investidura)')]
CAT_RUTA = [('Deportes', 'deport|futbol|baloncesto|tenis|motogp|formula'), ('Internacional', 'internacional|mundo|eeuu|latinoamerica|america|europa|us'),
 ('Economía', 'econom|empresas?|mercados|dinero|bolsa|negocios?|finanzas|consumo'), ('Tecnología', 'tecnolog|ciencia|innovacion'),
 ('Cultura', 'cultura|cine|television|musica|libros|series|gente|famosos|ocio|entretenimiento|vertele'), ('Política', 'politica|elecciones|gobierno|congreso|tribunales'),
 ('Sociedad', 'sociedad|sucesos|salud|sanidad|educacion|religion')]
def categoria(hs):
    v = collections.Counter()
    for h in hs:
        ruta = [s for s in urlparse(h['l']).path.lower().split('/') if s and '-' not in s[8:] and not s[0].isdigit()][:3]
        for c, p in CAT_RUTA:
            if any(re.match(p, s) for s in ruta): v[c] += 2; break
        t = nz(h['t'])
        for c, p in CAT_TITULO:
            if re.search(p, t): v[c] += 1
    return v.most_common(1)[0][0] if v else 'Sociedad'

# ---------- programa ----------
def main():
    p = argparse.ArgumentParser(); p.add_argument('--repo', required=True); p.add_argument('--salida', required=True)
    p.add_argument('--sin-red', action='store_true'); p.add_argument('--ver', action='store_true'); a = p.parse_args()
    ahora = datetime.datetime.fromisoformat(git(a.repo, 'log', '-1', '--format=%cI', 'HEAD').decode().strip()).astimezone(datetime.timezone.utc)
    revs = [rev_hace(a.repo, h, ahora) for h in (0, 6, 12, 18)]
    vieja = rev_hace(a.repo, HORAS, ahora)
    if not vieja: raise SystemExit('No hay historial de hace 24 horas')
    arb = {r: blobs(a.repo, r) for r in {*revs, vieja} if r}
    b = leer_blobs(a.repo, {i for d in arb.values() for i in d.values()})
    antes = {limpia_link(x['link']) for i in arb[vieja].values() for x in noticias(b[i])}
    mejor, repe = {}, collections.defaultdict(set)
    # titulares de los medios grandes de cualquier hora: sirven para no decir que no lo llevan si lo dieron antes
    de_grandes = {titulo_limpio(x['titulo']) for i in b for x in noticias(b[i]) if dominio(x['link']) in GRANDES}
    for r in revs:
        if not r: continue
        for n, i in arb[r].items():
            for x in noticias(b[i]):
                l = limpia_link(x['link']); t = titulo_limpio(x['titulo']); im = html.unescape(x.get('imagen') or '').replace('http://', 'https://')
                if im: repe[im].add(l)
                if l in antes or dominio(l) in FUERA or len(t.split()) < 5 or len(t) > 260 or fecha_vieja(l, ahora) or GENERICO.search(nz(t)): continue
                k = (dominio(l), nz(t))
                if k not in mejor or (im and not mejor[k]['i']): mejor[k] = dict(d=k[0], t=t, l=l, i=im)
    A = list(mejor.values()); repes = {k: len(v) for k, v in repe.items()}; repes = collections.defaultdict(int, repes)
    if len(A) < 200: raise SystemExit(f'Solo {len(A)} titulares nuevos: no se guarda nada')
    def texto(h):
        sl = re.sub(r'\.\w+$', '', h['l'].rstrip('/').split('/')[-1]); sl = re.sub(r'\d{4,}', '', sl).replace('_', ' ').replace('-', ' ')
        f = fichas(h['t']); return f + [w for w in fichas(sl) if w not in f]
    T = [texto(h) for h in A]; E = [entidades(h['t']) for h in A]
    df = collections.Counter(w for t in T for w in set(t))
    X = TfidfVectorizer(analyzer=lambda x: x, sublinear_tf=True, max_df=.05).fit_transform(T); S = cosine_similarity(X)
    lab = AgglomerativeClustering(n_clusters=None, metric='precomputed', linkage='average', distance_threshold=DISTANCIA).fit_predict(np.clip(1 - S, 0, 1))
    G = collections.defaultdict(list)
    for i, l in enumerate(lab): G[l].append(i)
    GR = [set(fichas(t)) for t in de_grandes]
    buenas, fuera = [], []
    for ix in G.values():
        if len({A[i]['d'] for i in ix}) < MIN_LOCAL: continue
        for _ in range(3):   # se queda el núcleo: quien no comparte los datos propios de la noticia, sale
            n = len(ix); 
            ent = {w for w, c in collections.Counter(w for i in ix for w in E[i]).items() if c >= .34 * n}
            cta = collections.Counter(w for i in ix for w in set(T[i]))
            nuc = {w for w, c in cta.items() if c >= NUCLEO * n and df[w] <= .05 * len(A) and not re.fullmatch(r'\d{1,3}', w)}
            pro = {w for w in nuc if w in ent and not w.endswith('000') and df[w] <= .02 * len(A)}
            cifra = {w for w in pro if w.isdigit() and len(w) >= 4 and not w.endswith('000')}   # una cifra exacta compartida basta
            q = [i for i in ix if (len(nuc & set(T[i])) >= 2 and pro & set(T[i])) or cifra & set(T[i])]
            if len(q) == n or not q: ix = q; break
            ix = q
        if not ix: continue
        m = ix[int(np.argmax(S[np.ix_(ix, ix)].mean(1)))]
        por = {}
        for i in sorted(ix, key=lambda i: -S[m][i]): por.setdefault(nombre(A[i]['d']), i)
        I = list(por.values())
        if len({nz(A[i]['t']) for i in I}) < min(len(I), MIN_LOCAL) or len(I) < MIN_LOCAL: continue
        # cuántos titulares distintos de verdad (webs del mismo grupo copian el mismo texto)
        dist = len({frozenset(fichas(A[i]['t'])) for i in I})
        coh = float((S[np.ix_(I, I)].sum() - len(I)) / (len(I) * (len(I) - 1)))
        grandes = [i for i in I if A[i]['d'] in GRANDES]
        g = dict(I=I, coh=coh, dist=dist, nuc=sorted(nuc), pro=sorted(pro), local=not grandes, cifra=bool(cifra))
        if g['local']:
            nu, pr = set(nuc), set(pro)
            if any(((pr & s) and len(nu & s) >= min(3, len(nu))) or (cifra & s) for s in GR): fuera.append(g); continue
        ok = coh >= .22 and (coh >= .30 or len(nuc) >= 3 or len(I) >= 8 or cifra) and dist >= .7 * len(I) and (len(I) >= MIN_MEDIOS and grandes or not grandes and len(I) >= MIN_LOCAL and (coh >= .33 or cifra))
        (buenas if ok else fuera).append(g)
    buenas.sort(key=lambda g: (-len(g['I']), -g['coh']))
    sal, cand = {'noticias': [], 'locales': []}, set()
    for g in buenas:
        dest = 'locales' if g['local'] else 'noticias'
        if len(sal[dest]) >= (MAX_LOCAL if g['local'] else MAX_NOTICIAS): continue
        hs = [A[i] for i in g['I']]; r4 = {w[:4] for h in hs for w in re.findall(r'[a-z]+', nz(h['t'])) if len(w) > 3}
        # el titular grande: de un medio grande, el más parecido al resto y sin exagerar de largo
        lead = min(range(len(hs)), key=lambda k: (hs[k]['d'] not in CFG['titular'], bool(re.search(r'directo|minuto a minuto|ultima hora', nz(hs[k]['t']))), len(hs[k]['t']) > 130, k))
        hs = [hs[lead]] + hs[:lead] + hs[lead + 1:]
        fotos = [[h['i'], nombre(h['d'])] for h in hs if foto_ok(h['i'], r4, repes)]
        sal[dest].append(dict(c=categoria(hs), n=len(hs), f=fotos, h=[[nombre(h['d']), h['t'], h['l']] for h in hs], _g=g))
        cand |= {f[0] for f in fotos[:6]}
    bien = None
    if not a.sin_red:
        c = sorted(cand)
        with ThreadPoolExecutor(12) as ex: bien = {u for u, r in zip(c, ex.map(comprobar_foto, c)) if r}
    sinfoto = 0
    for d in ('noticias', 'locales'):
        q = []
        for s in sal[d]:
            if bien is not None: s['f'] = [f for f in s['f'] if f[0] in bien]
            s['f'] = s['f'][:3]
            if s['f']: q.append(s)
            else: sinfoto += 1
        sal[d] = q
    if a.ver:
        for d in ('noticias', 'locales'):
            print('\n#####', d)
            for s in sal[d]:
                g = s['_g']; print(f"\n[{s['n']}] {g['coh']:.2f} dist {g['dist']} {s['c']} pro {g['pro']} nuc {g['nuc']} fotos {len(s['f'])} {s['f'][0][0][:110]}")
                for h in s['h']: print('   ', h[0][:18].ljust(18), h[1][:115])
        print('\n##### DESCARTADAS')
        for g in sorted(fuera, key=lambda g: -len(g['I'])):
            if len(g['I']) >= 4: print(f"\n[{len(g['I'])}] {g['coh']:.2f} dist {g['dist']} pro {g['pro']}"); [print('   ', A[i]['d'][:18].ljust(18), A[i]['t'][:100]) for i in g['I'][:5]]
    for d in ('noticias', 'locales'):
        for s in sal[d]: s.pop('_g')
    res = dict(hecho=ahora.strftime('%Y-%m-%dT%H:%M:%SZ'), horas=HORAS, titulares=len(A), medios=len({h['d'] for h in A}), fotos_comprobadas=bien is not None, sin_foto=sinfoto, **sal)
    json.dump(res, open(a.salida, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f"Titulares nuevos: {len(A)} de {res['medios']} medios. Noticias: {len(sal['noticias'])}. Locales: {len(sal['locales'])}. Sin foto, fuera: {sinfoto}.")

if __name__ == '__main__': main()
