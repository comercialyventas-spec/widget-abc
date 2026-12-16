#!/usr/bin/env python3
"""Encuesta de product_type de tiendas Shopify (solo lectura).

Lee las tiendas de migracion/encuesta_tipos.txt (una URL base por linea), recorre su products.json
y escribe migracion/encuesta_tipos_informe.txt con el recuento de product_type de cada una.
No toca ningun catalogo.
"""
import collections, json, os, sys, time, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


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


def main():
    with open(os.path.join(RAIZ, "migracion", "encuesta_tipos.txt"), encoding="utf-8") as f:
        bases = [l.strip().rstrip("/") for l in f if l.strip().startswith("http")]
    out = []
    for base in bases:
        tipos = collections.Counter()
        total = 0
        error = ""
        for pag in range(1, 160):
            d = pedir("%s/products.json?limit=250&page=%d" % (base, pag))
            if d is None:
                error = "error de red en la pagina %d" % pag
                break
            lote = d.get("products", [])
            if not lote:
                break
            for p in lote:
                total += 1
                tipos[(p.get("product_type") or "(vacio)").strip()] += 1
        out.append("== %s | productos leidos: %d %s" % (base, total, error))
        for t, n in tipos.most_common(80):
            out.append("  %6d  %s" % (n, t))
    with open(os.path.join(RAIZ, "migracion", "encuesta_tipos_informe.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print("\n".join(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
