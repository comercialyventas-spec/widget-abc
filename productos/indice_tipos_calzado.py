#!/usr/bin/env python3
"""Catalogo ALIAZON por TIPO de producto (blog ALIAZON CALZADOS).

Junta los productos de todas las tiendas Shopify del blog de calzado, los clasifica por tipo
(botines, botas, zapatillas, sandalias...) y escribe un catalogo combinado por tipo, con las
tiendas mezcladas, en el mismo formato que leen los motores de productos:
    productos/producto-<16 primeros del md5 de la CLAVE>-p<N>.json
La CLAVE de cada tipo es una direccion propia (no es una pagina real):
    https://calzadoaliazon.blogspot.com/search/label/TIENDAS?tipo=<tipo>
Ademas escribe productos/indice-tipos-calzado.json con el resumen (tipos, tiendas, recuentos) y las
fichas de producto en productos/ficha-calzado-<2 primeros caracteres del id>.json (fotos y descripcion
breve), que usa el motor v3 para la ficha de cada producto y para "Mi lista ALIAZON".

Cada producto lleva, ademas de titulo/url/imagen/precio, los campos "tienda", "tipo" e "id"
(los usa motor-productos-v3.js; v1 y v2 los ignoran).

Clasificacion: titulo y, si no basta, product_type de Shopify y sus etiquetas, con palabras en
espanol, ingles, italiano, frances y portugues. Lo que no es calzado (bolsos, calcetines,
cordones, cuidado del calzado, ropa...) no entra en ningun tipo.

Seguridad: si una tienda falla en esta pasada se reutilizan sus productos de la pasada anterior;
si el total sale muy bajo no se toca nada. No modifica ningun otro archivo del repositorio.
Vuelta atras: borrar este archivo, .github/workflows/indice-tipos-calzado.yml y los archivos
que escribe (indice-tipos-calzado.json, ficha-calzado-*.json y los producto-<slug> que lista).
"""
import glob, hashlib, json, os, re, sys, time, unicodedata, urllib.request

CARPETA = os.path.dirname(os.path.abspath(__file__))
INDICE = os.path.join(CARPETA, "indice-tipos-calzado.json")
POR_PAGINA = 24
CLAVE_BASE = "https://calzadoaliazon.blogspot.com/search/label/TIENDAS?tipo="
MIN_TOTAL = 500  # si salen menos productos en total, algo ha ido mal: no se escribe nada

# Tiendas del blog de calzado (nombre como en el blog, raiz de la tienda Shopify)
TIENDAS = [
    ("Kaples Shoes", "https://kapl.es"),
    ("Conguitos", "https://conguitos.shop"),
    ("Pablosky", "https://pablosky.com"),
    ("Merkal Calzados", "https://www.merkal.com"),
    ("Alexandre Birman", "https://alexandrebirman.com"),
    ("Android Homme", "https://androidhomme.com"),
    ("Australia Luxe Collective", "https://australialuxeco.com"),
    ("Linzi", "https://www.linzi.com"),
    ("Mimao", "https://mimao.es"),
    ("Esska Shoes", "https://esskashoes.com"),
    ("Heavenly Feet", "https://www.heavenlyfeet.co.uk"),
    ("Emmy London", "https://www.emmylondon.com"),
    ("Mariano Shoes", "https://marianoshoes.com"),
    ("Cristian Zerotre", "https://www.cristianzerotre.com"),
    ("Faretti", "https://farettishoes.co.uk"),
    ("Calla Shoes", "https://www.callashoes.co.uk"),
    ("Xtistore", "https://xtistore.com"),
    ("Allbirds", "https://www.allbirds.eu"),
    ("Oliver Sweeney", "https://www.oliversweeney.com"),
    ("Sorrentino Shop", "https://sorrentinoshop.com"),
]

# Tipos, en el orden en que se comprueban (el primero que encaja gana)
TIPOS = [
    ("zapatillas-de-casa", "Zapatillas de casa",
     r"slippers?|pantuflas?|zapatillas? de (casa|estar)|ciabatt[ae]|pantofol[ae]|chaussons?|pantoufles?|house shoes?|chinelos?"),
    ("botines", "Botines",
     r"botin|botines|botins?|botim|ankle boots?|short boots?|chelsea|booties?|desert boots?|stivalett[io]|tronchett[io]|scarponcin[io]|anfibi|bottines?|polacchin[io]"),
    ("botas", "Botas",
     r"botas?|boots?|stival[ei]|bottes?|cowboy|wellingtons?|camperos?"),
    ("alpargatas", "Alpargatas",
     r"espadrilles?|alpargatas?|espadrillas?|espadrillos?|esparto"),
    ("sandalias", "Sandalias",
     r"sandal[si]?|sandalias?|cunas?|wedges?|zepp[ae]|sandal[oi]|sandales?|flip ?flops?|chanclas?|infradito|slides?|tongs"),
    ("zuecos-y-mules", "Zuecos y mules",
     r"mules?|zuecos?|clogs?|sabots?|zoccol[io]|chinelas?"),
    ("bailarinas", "Bailarinas",
     r"ballerinas?|ballerin[ae]|bailarinas?|ballet flats?|flats|manoletinas?|merceditas?|mary ?janes?"),
    ("mocasines", "Mocasines",
     r"loafers?|mocasin|mocasines|mocassin[io]?s?|moccasins?|drivers?|penny"),
    ("tacones", "Zapatos de tacon",
     r"heels?|pumps?|tacon|tacones|salon|salones|decollete|stilettos?|slingbacks?|escarpins?|tacco|tacchi"),
    ("zapatillas", "Zapatillas",
     r"sneakers?|trainers?|runners?|deportivas?|zapatillas?|tenis|tennis|running|baskets?|ginnastica|joggers?"),
    ("zapatos", "Zapatos",
     r"oxfords?|derby|derbies|francesin[ae]|brogues?|monks?|zapatos?|shoes?|scarpe|scarpa|chaussures?|nauticos?|boat shoes?|bluchers?|stringat[ei]|sapatos?"),
]
NO_CALZADO = (r"socks?|calcetin(es)?|calze|calzini|chaussettes|bags?|bolsos?|borsa|borse|handbags?|clutch|"
              r"belts?|cinturon(es)?|cintur[ae]|laces|cordones|lacci|insoles?|plantillas?|solette|gift ?card|"
              r"tarjeta regalo|spray|creams?|crema|brush|cepillo|polish|betun|wallets?|cartera|portafoglio|"
              r"t ?shirts?|camisetas?|hoodies?|sudaderas?|jackets?|chaquetas?|caps?|gorras?|candles?|velas?|"
              r"bottles?|botellas?|keyrings?|llaveros?|shoe ?horn|calzador|shoe ?trees?|hormas?|umbrella|paraguas|"
              r"sunglasses|gafas|scarf|bufanda|jumper|sweater|jersey|trousers|pantalon(es)?|jeans|shorts|shirt|camisa")
# Siempre fuera, aunque nombren un calzado ("cordones para zapatillas", "shoe care kit"...)
NO_SIEMPRE = (r"shoe ?laces|laces for|lacci per|shoe ?care|care kit|cuidado del calzado|"
              r"shoe ?horns?|shoe ?trees?|socks?|calcetin(es)?|calzini|chaussettes|gift ?card|tarjeta regalo")
RE_TIPOS = [(c, n, re.compile(r"\b(" + rx + r")\b")) for c, n, rx in TIPOS]
RE_NO = re.compile(r"\b(" + NO_CALZADO + r")\b")
RE_NO_SIEMPRE = re.compile(r"\b(" + NO_SIEMPRE + r")")
# Publico al que va el producto (mujer / hombre / nino / unisex); se mira en titulo, product_type y etiquetas
P_NINO = re.compile(r"\b(nino|ninos|nina|ninas|kids?|junior|infantil(es)?|bebe|bebes|baby|babies|toddlers?|boys?|girls?|bambin[oiae]|enfants?|garcons?|filles?|ninos y ninas|youth|kinder|jungen|madchen)\b")
P_MUJER = re.compile(r"\b(mujer|mujeres|women'?s?|woman|womens|ladies|lady|donna|donne|femme|femmes|senora|senoras|feminin[oa]s?|damen)\b")
P_HOMBRE = re.compile(r"\b(hombre|hombres|men'?s?|man|mens|uomo|uomini|homme|hommes|caballero|caballeros|masculin[oa]s?|senor|herren)\b")
SIMBOLO = {"EUR": "€", "GBP": "£", "USD": "$", "AUD": "A$", "CAD": "C$", "BRL": "R$", "CHF": "CHF"}


def plano(s):
    s = unicodedata.normalize("NFD", str(s or "").lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[-_/|,.;:()\[\]+]+", " ", s)


def clasificar(p):
    # Primero el titulo (lo mas concreto), luego el product_type de Shopify y por ultimo las etiquetas
    titulo = plano(p.get("title") or "")
    tipo_shopify = plano(p.get("product_type") or "")
    etiquetas = plano(" ".join(p.get("tags") or []) if isinstance(p.get("tags"), list) else p.get("tags") or "")
    for texto in (titulo, tipo_shopify, etiquetas):
        if not texto.strip():
            continue
        if RE_NO_SIEMPRE.search(texto):
            return None
        tipo, pos_tipo = None, None
        for clave, _, rx in RE_TIPOS:
            m = rx.search(texto)
            if m:
                tipo, pos_tipo = clave, m.start()
                break
        if not tipo:
            if RE_NO.search(texto):
                return None  # dice expresamente que es otra cosa (bolso, cinturon...)
            continue
        no = RE_NO.search(texto)
        # "Bolso de mujer con...", "Cinturon para..." -> fuera; "Mocasines de cordones" -> mocasines
        if no and no.start() < min(m.start() for _, _, rx in RE_TIPOS for m in [rx.search(texto)] if m):
            return None
        return tipo
    return None


# Publico por tienda cuando el producto no lo dice (comprobado en la web de cada tienda el 29/11/2026):
# Faretti "zapatos con alzas hombre", Oliver Sweeney "Men's Footwear", Heavenly Feet "Ladies Comfort Shoes",
# Esska/Linzi/Emmy London/Calla/Alexandre Birman/Mimao calzado de mujer (tacones, bailarinas...),
# Android Homme y Cristian Zerotre unisex, Conguitos y Pablosky infantil. El resto: unisex (sale en mujer y hombre).
PUBLICO_TIENDA = {"Linzi": "mujer", "Emmy London": "mujer", "Calla Shoes": "mujer", "Alexandre Birman": "mujer",
                  "Heavenly Feet": "mujer", "Esska Shoes": "mujer", "Mimao": "mujer",
                  "Oliver Sweeney": "hombre", "Faretti": "hombre",
                  "Android Homme": "unisex", "Cristian Zerotre": "unisex",
                  "Conguitos": "nino", "Pablosky": "nino"}
# Colecciones por publico (Merkal no lo pone en el producto, pero su web tiene colecciones mujer/hombre/nina/nino)
COLECCIONES_PUBLICO = {"Merkal Calzados": (("nino", "/collections/nino"), ("nino", "/collections/nina"),
                                           ("hombre", "/collections/hombre"), ("mujer", "/collections/mujer"))}
RE_TAG_MUJER = re.compile(r"^(women|woman|damen|ladies|mujer|femme)")
RE_TAG_HOMBRE = re.compile(r"^(mens|men|herren|hombre|homme)\b|^(mens|men)$")
RE_TAG_NINO = re.compile(r"^(kids?|kinder|jungen|madchen|nino|nina|ninos|ninas|junior|boys?|girls?)")
RE_PREFIJO_AB = re.compile(r"^([wmu]) ")


def publico_de(p, tienda="", mapa=None):
    """mujer / hombre / nino / unisex. Orden: colecciones de la tienda, texto del producto (titulo, tipo, etiquetas),
    prefijo W/M/U (Allbirds) y, si nada lo dice, el publico de la tienda; si tampoco, unisex."""
    if mapa:
        pub = mapa.get(p.get("handle"))
        if pub:
            return pub
    tags = p.get("tags")
    lista = tags if isinstance(tags, list) else [t.strip() for t in str(tags or "").split(",")]
    lista = [plano(t).strip() for t in lista if t]
    textos = (plano(p.get("title") or ""), plano(p.get("product_type") or ""), plano(" ".join(lista)))
    for texto in textos:
        if not texto.strip():
            continue
        if P_NINO.search(texto):
            return "nino"
        m, h = bool(P_MUJER.search(texto)), bool(P_HOMBRE.search(texto))
        if m and h:
            return "unisex"
        if m:
            return "mujer"
        if h:
            return "hombre"
    if any(RE_TAG_NINO.match(t) for t in lista):
        return "nino"
    m = any(RE_TAG_MUJER.match(t) for t in lista)
    h = any(RE_TAG_HOMBRE.match(t) for t in lista)
    if m and h:
        return "unisex"
    if m:
        return "mujer"
    if h:
        return "hombre"
    ab = RE_PREFIJO_AB.match(textos[0])
    if ab and tienda == "Allbirds":
        return {"w": "mujer", "m": "hombre", "u": "unisex"}[ab.group(1)]
    return PUBLICO_TIENDA.get(tienda, "unisex")


def mapa_colecciones(nombre, base):
    """handle -> publico segun las colecciones de la tienda (solo si esta tienda las tiene configuradas)."""
    cfg = COLECCIONES_PUBLICO.get(nombre)
    if not cfg:
        return None
    mapa = {}
    for pub, ruta in cfg:
        for pag in range(1, 41):
            d = pedir("%s%s/products.json?limit=250&page=%d" % (base, ruta, pag), intentos=2)
            lote = d.get("products", []) if isinstance(d, dict) else []
            if not lote:
                break
            for q in lote:
                mapa.setdefault(q.get("handle"), pub)
            time.sleep(0.5)
    print("  colecciones de publico: %d productos" % len(mapa))
    return mapa


def pedir(url, intentos=3, json_=True):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; catalogo-bot)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                datos = r.read().decode("utf-8", "replace")
                return json.loads(datos) if json_ else datos
        except Exception as e:  # noqa: BLE001
            print("  fallo", url, e, file=sys.stderr)
            time.sleep(3 * (i + 1))
    return None


def moneda_de(base):
    for ruta in ("/meta.json", "/cart.js"):
        d = pedir(base + ruta, intentos=2)
        if isinstance(d, dict) and d.get("currency"):
            return str(d["currency"]).upper()
    if ".co.uk" in base:
        return "GBP"
    return "EUR"


def formato(v, moneda):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return ""
    if n <= 0:
        return ""
    txt = ("%.2f" % n).replace(".", ",")
    if txt.endswith(",00"):
        txt = txt[:-3]
    return "%s %s" % (txt, SIMBOLO.get(moneda, moneda))


def leer_tienda(nombre, base):
    todos = []
    for pag in range(1, 41):
        d = pedir("%s/products.json?limit=250&page=%d" % (base, pag))
        if d is None:
            return None if not todos else todos
        lote = d.get("products", [])
        if not lote:
            break
        todos += lote
        time.sleep(0.5)
    return todos


def a_item(p, nombre, base, moneda, tipo, publico=None):
    variantes = p.get("variants") or []
    if variantes and all(v.get("available") is False for v in variantes):
        return None  # agotado
    if not p.get("images"):
        return None
    img = p["images"][0].get("src", "")
    if img:
        img += ("&" if "?" in img else "?") + "width=500"
    precio = antes = None
    for v in variantes:
        if v.get("price"):
            precio, antes = v.get("price"), v.get("compare_at_price")
            break
    url = "%s/products/%s" % (base, p.get("handle", ""))
    item = {"titulo": (p.get("title") or "").strip(), "url": url, "imagen": img,
            "precio": formato(precio, moneda), "tienda": nombre, "tipo": tipo,
            "id": hashlib.md5(url.encode("utf-8")).hexdigest()[:12]}
    if publico:
        item["publico"] = publico
    try:
        if antes and float(antes) > float(precio):
            item["precio_antes"] = formato(antes, moneda)
    except (TypeError, ValueError):
        pass
    # Datos extra solo para la ficha de producto (no van en los catalogos)
    imgs = []
    for im in p["images"][:4]:
        src = im.get("src", "")
        if src:
            imgs.append(src + ("&" if "?" in src else "?") + "width=800")
    desc = re.sub(r"<[^>]+>", " ", p.get("body_html") or "")
    desc = re.sub(r"&nbsp;|&#160;", " ", desc)
    desc = re.sub(r"\s+", " ", desc).strip()
    if len(desc) > 400:
        desc = desc[:400].rsplit(" ", 1)[0] + "…"
    item["_extra"] = {"imagenes": imgs, "desc": desc}
    return item


FICHAS_PREFIJO = "ficha-calzado-"


def leer_fichas_anteriores():
    out = {}
    for f in glob.glob(os.path.join(CARPETA, FICHAS_PREFIJO + "*.json")):
        try:
            with open(f, encoding="utf-8") as fh:
                out.update(json.load(fh))
        except Exception:  # noqa: BLE001
            pass
    return out


def escribir_fichas(fichas):
    """Fichas de producto repartidas en archivos pequenos por los 2 primeros caracteres del id
    (ficha-calzado-<xx>.json = {id: producto}); las usa el motor v3 para la ficha y Mi lista."""
    trozos = {}
    for pid, f in fichas.items():
        trozos.setdefault(pid[:2], {})[pid] = f
    nuevos = set()
    for pre, contenido in trozos.items():
        nombre = "%s%s.json" % (FICHAS_PREFIJO, pre)
        nuevos.add(nombre)
        with open(os.path.join(CARPETA, nombre), "w", encoding="utf-8") as fh:
            json.dump(contenido, fh, ensure_ascii=False, separators=(",", ":"))
    for viejo in glob.glob(os.path.join(CARPETA, FICHAS_PREFIJO + "*.json")):
        if os.path.basename(viejo) not in nuevos:
            os.remove(viejo)
    return len(trozos)


def slug_de(clave):
    return hashlib.md5((CLAVE_BASE + clave).encode("utf-8")).hexdigest()[:16]


def leer_anterior(clave):
    """Productos que ya habia publicados de ese tipo (para reutilizar los de una tienda que falle)."""
    out = []
    for f in sorted(glob.glob(os.path.join(CARPETA, "producto-%s-p*.json" % slug_de(clave)))):
        try:
            with open(f, encoding="utf-8") as fh:
                out += json.load(fh).get("productos", [])
        except Exception:  # noqa: BLE001
            pass
    return out


def mezclar(por_tienda):
    """Intercala las tiendas (una de cada) para que ninguna acapare las primeras paginas."""
    colas = [list(v) for v in por_tienda.values() if v]
    out = []
    while colas:
        for c in list(colas):
            out.append(c.pop(0))
            if not c:
                colas.remove(c)
    return out


def escribir(clave, items, tiendas):
    slug = slug_de(clave)
    paginas = [items[i:i + POR_PAGINA] for i in range(0, len(items), POR_PAGINA)]
    nuevos = set()
    for n, lote in enumerate(paginas, 1):
        nombre = "producto-%s-p%d.json" % (slug, n)
        nuevos.add(nombre)
        d = {"productos": lote, "pagina": n, "totalPaginas": len(paginas), "hayMas": n < len(paginas)}
        if n == 1:
            d["tiendas"] = tiendas
        with open(os.path.join(CARPETA, nombre), "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    for viejo in glob.glob(os.path.join(CARPETA, "producto-%s-p*.json" % slug)):
        if os.path.basename(viejo) not in nuevos:
            os.remove(viejo)
    return slug, len(paginas)


def main():
    grupos = {c: {} for c, _, _ in TIPOS}
    fallidas, resumen_tiendas = [], {}
    for nombre, base in TIENDAS:
        print("Tienda:", nombre, base)
        productos = leer_tienda(nombre, base)
        if not productos:
            print("  sin datos: se reutiliza lo anterior")
            fallidas.append(nombre)
            continue
        moneda = moneda_de(base)
        mapa = mapa_colecciones(nombre, base)
        cuenta, cuenta_pub = {}, {}
        for p in productos:
            tipo = clasificar(p)
            if not tipo:
                continue
            pub = publico_de(p, nombre, mapa)
            it = a_item(p, nombre, base, moneda, tipo, pub)
            if not it:
                continue
            grupos[tipo].setdefault(nombre, []).append(it)
            cuenta[tipo] = cuenta.get(tipo, 0) + 1
            cuenta_pub[pub or "sin_decir"] = cuenta_pub.get(pub or "sin_decir", 0) + 1
        resumen_tiendas[nombre] = {"base": base, "moneda": moneda, "leidos": len(productos), "por_tipo": cuenta,
                                   "por_publico": cuenta_pub}
        print("  %d leidos, moneda %s, %s" % (len(productos), moneda, cuenta))
    for clave in grupos:
        if not fallidas:
            break
        for it in leer_anterior(clave):
            if it.get("tienda") in fallidas:
                grupos[clave].setdefault(it["tienda"], []).append(it)
    total = sum(len(v) for g in grupos.values() for v in g.values())
    print("Total clasificados:", total)
    if total < MIN_TOTAL:
        print("Demasiado pocos: no se escribe nada.")
        return 0
    # Fichas: cada producto clasificado con sus datos extra; las tiendas que fallen, de la pasada anterior
    fichas = {}
    for g in grupos.values():
        for lista in g.values():
            for it in lista:
                extra = it.pop("_extra", None)
                if extra is not None:
                    f = dict(it)
                    f.update(extra)
                    fichas[it["id"]] = f
    if fallidas:
        for pid, f in leer_fichas_anteriores().items():
            if f.get("tienda") in fallidas and pid not in fichas:
                fichas[pid] = f
    n_trozos = escribir_fichas(fichas)
    print("Fichas: %d productos en %d archivos" % (len(fichas), n_trozos))
    indice = {"generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "blog": "calzadoaliazon",
              "clave_base": CLAVE_BASE, "fichas": FICHAS_PREFIJO + "<2 primeros del id>.json", "fallidas": fallidas, "tiendas": resumen_tiendas, "tipos": []}
    for clave, nombre_tipo, _ in TIPOS:
        por_tienda = grupos[clave]
        items = mezclar(por_tienda)
        tiendas = sorted(({"nombre": t, "n": len(v)} for t, v in por_tienda.items() if v), key=lambda x: x["nombre"].lower())
        if not items:
            continue
        slug, n = escribir(clave, items, tiendas)
        indice["tipos"].append({"tipo": clave, "nombre": nombre_tipo, "clave": CLAVE_BASE + clave, "slug": slug,
                                "productos": len(items), "paginas": n, "tiendas": tiendas})
        print("%s: %d productos, %d paginas, slug %s" % (clave, len(items), n, slug))
        # Catalogos por publico: <tipo>-mujer, <tipo>-hombre, <tipo>-nino (los unisex salen en mujer y en hombre)
        for pub in ("mujer", "hombre", "nino"):
            sub = {t: [i for i in v if i.get("publico") == pub or (i.get("publico") == "unisex" and pub != "nino")]
                   for t, v in por_tienda.items()}
            sub = {t: v for t, v in sub.items() if v}
            sub_items = mezclar(sub)
            if not sub_items:
                continue
            sub_tiendas = sorted(({"nombre": t, "n": len(v)} for t, v in sub.items()),
                                 key=lambda x: x["nombre"].lower())
            clave_p = "%s-%s" % (clave, pub)
            slug_p, n_p = escribir(clave_p, sub_items, sub_tiendas)
            indice["tipos"].append({"tipo": clave_p, "nombre": "%s (%s)" % (nombre_tipo, pub), "clave": CLAVE_BASE + clave_p,
                                    "slug": slug_p, "productos": len(sub_items), "paginas": n_p, "tiendas": sub_tiendas})
            print("  %s: %d productos, %d paginas" % (clave_p, len(sub_items), n_p))
    with open(INDICE, "w", encoding="utf-8") as f:
        json.dump(indice, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
