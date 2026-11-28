#!/usr/bin/env python3
"""Catalogos de Oliver Sweeney separados por tipo de producto (calzado / ropa).

Lee https://www.oliversweeney.com/products.json (Shopify), clasifica cada producto por su
product_type y escribe los catalogos en el mismo formato que usa el widget (motor-productos-v1.js):
productos/producto-<16 primeros del md5 de la URL>-p<N>.json

Las "URL" de los dos catalogos son claves propias (no son paginas reales):
  https://www.oliversweeney.com/collections/all?tipo=calzado
  https://www.oliversweeney.com/collections/all?tipo=ropa
El JSON no lleva el campo "generado" a proposito: asi el widget nunca lo considera caducado
y no cae al NAS. Si una pasada no encuentra productos, no toca los archivos que ya existen.
"""
import glob, hashlib, json, os, sys, time, urllib.request

BASE = "https://www.oliversweeney.com"
POR_PAGINA = 24
CARPETA = os.path.join(os.path.dirname(os.path.abspath(__file__)))

CALZADO = {"trainers", "shoes", "slippers", "boots", "espadrilles", "esapdrilles", "sandals"}
ROPA = {"knitwear", "trousers", "jacket", "scarf", "shirts", "coat", "hat", "blazer", "polos",
        "shorts", "t-shirts", "jeans", "gilet", "pyjamas", "gloves", "swim shorts", "coats & jackets"}

CATALOGOS = {
    "calzado": BASE + "/collections/all?tipo=calzado",
    "ropa": BASE + "/collections/all?tipo=ropa",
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


def leer_todos():
    todos = []
    for pag in range(1, 40):
        d = pedir("%s/products.json?limit=250&page=%d" % (BASE, pag))
        if d is None:
            return None  # error de red: no se toca nada
        lote = d.get("products", [])
        if not lote:
            break
        todos += lote
    return todos


def a_item(p):
    img = ""
    if p.get("images"):
        img = p["images"][0].get("src", "")
    precio = ""
    for v in p.get("variants", []):
        if v.get("price"):
            precio = v["price"]
            break
    return {"titulo": p.get("title", "").strip(), "url": "%s/products/%s" % (BASE, p["handle"]),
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
    todos = leer_todos()
    if not todos:
        print("Sin datos: se conserva lo que hay.")
        return 0
    grupos = {"calzado": [], "ropa": []}
    for p in todos:
        t = (p.get("product_type") or "").strip().lower()
        if not p.get("images"):
            continue
        if t in CALZADO:
            grupos["calzado"].append(a_item(p))
        elif t in ROPA:
            grupos["ropa"].append(a_item(p))
    for clave, items in grupos.items():
        if len(items) < 50:  # seguridad: algo ha ido mal, no se sustituye
            print("%s: solo %d productos, no se escribe" % (clave, len(items)))
            continue
        slug, n = escribir(CATALOGOS[clave], items)
        print("%s: %d productos, %d paginas, slug %s" % (clave, len(items), n, slug))
    return 0


if __name__ == "__main__":
    sys.exit(main())
