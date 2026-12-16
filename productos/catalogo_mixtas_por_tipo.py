#!/usr/bin/env python3
"""Catalogos por tipo (calzado / ropa) de tiendas Shopify mixtas: Starcow Paris, The Next Door,
Slam Jam y Naked Copenhagen. Mismo metodo que catalogo_oliversweeney_por_tipo.py.

Clave de cada catalogo (no es una pagina real): <base>/collections/all?tipo=calzado | ?tipo=ropa
Fichero: productos/producto-<16 primeros del md5 de la clave>-p<N>.json
Sin campo "generado" (el widget no lo da por caducado). Si una pasada falla o sale con pocos
productos, no se toca lo que ya existe.
"""
import glob, hashlib, json, os, sys, time, urllib.request

POR_PAGINA = 24
CARPETA = os.path.dirname(os.path.abspath(__file__))

TIENDAS = {
    "https://starcowparis.com": {
        "calzado": {"footwear"},
        "ropa": {"clothing"},
    },
    "https://www.thenextdoor.fr": {
        "calzado": {"baskets", "mules", "chaussures", "sandales"},
        "ropa": {"t-shirt", "pantalon", "short", "blouson", "sweatshirts", "chemise", "bas de survêtement",
                 "pull", "veste", "jupe", "robe", "maille", "polo", "top", "manteaux", "jeans", "gilet"},
    },
    "https://slamjam.com": {
        "calzado": {"sneakers", "sandals and slides", "boots", "classic shoes"},
        "ropa": {"t-shirts", "pants", "coats and jackets", "sweatshirts", "shirts", "knitwears", "knitwear",
                 "shorts", "underwear", "skirts", "dresses", "swimwear"},
    },
    "https://nakedcph.com": {
        "calzado": {"footwear"},
        "ropa": {"clothing", "apparel"},
    },
}


def pedir(url, intentos=4):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; catalogo-bot)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            print("Fallo", url, e, file=sys.stderr)
            time.sleep(3 * (i + 1))
    return None


def leer_todos(base):
    todos = []
    for pag in range(1, 160):
        d = pedir("%s/products.json?limit=250&page=%d" % (base, pag))
        if d is None:
            return None
        lote = d.get("products", [])
        if not lote:
            break
        todos += lote
    return todos


def a_item(base, p):
    img = p["images"][0].get("src", "") if p.get("images") else ""
    precio = ""
    for v in p.get("variants", []):
        if v.get("price"):
            precio = v["price"]
            break
    return {"titulo": p.get("title", "").strip(), "url": "%s/products/%s" % (base, p["handle"]),
            "imagen": img, "precio": precio}


def escribir(url, items):
    slug = hashlib.md5(url.encode("utf-8")).hexdigest()[:16]
    paginas = [items[i:i + POR_PAGINA] for i in range(0, len(items), POR_PAGINA)]
    nuevos = set()
    for n, lote in enumerate(paginas, 1):
        nombre = "producto-%s-p%d.json" % (slug, n)
        nuevos.add(nombre)
        d = {"productos": lote, "pagina": n, "totalPaginas": len(paginas), "hayMas": n < len(paginas)}
        with open(os.path.join(CARPETA, nombre), "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    for viejo in glob.glob(os.path.join(CARPETA, "producto-%s-p*.json" % slug)):
        if os.path.basename(viejo) not in nuevos:
            os.remove(viejo)
    return slug, len(paginas)


def main():
    for base, tipos in TIENDAS.items():
        todos = leer_todos(base)
        if not todos:
            print("%s: sin datos, se conserva lo que hay." % base)
            continue
        grupos = {"calzado": [], "ropa": []}
        for p in todos:
            t = (p.get("product_type") or "").strip().lower()
            if not p.get("images"):
                continue
            for clave in ("calzado", "ropa"):
                if t in tipos[clave]:
                    grupos[clave].append(a_item(base, p))
        for clave, items in grupos.items():
            url = "%s/collections/all?tipo=%s" % (base, clave)
            if len(items) < 50:
                print("%s %s: solo %d productos, no se escribe" % (base, clave, len(items)))
                continue
            slug, n = escribir(url, items)
            print("%s %s: %d productos, %d paginas, slug %s | %s" % (base, clave, len(items), n, slug, url))
    return 0


if __name__ == "__main__":
    sys.exit(main())
