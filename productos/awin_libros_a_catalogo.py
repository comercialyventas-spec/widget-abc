#!/usr/bin/env python3
"""
Catalogos por CATEGORIA de Casa del Libro (Awin, anunciante 21491) a partir de su feed.

- La clave llega SOLO por AWIN_API_KEY (secreto de GitHub).
- Una categoria = nivel 3 de merchant_category ("Libros>Cocina>Cocina vegetariana").
  Cada una escribe productos/producto-<md5(url)[:16]>-pN.json (24 por pagina, mismo formato que los demas)
  con la URL de catalogo https://www.casadellibro.com/?cat=<ruta-ascii>.
- Por cada categoria de nivel 2 se escribe productos/libros-indice-<ruta>.json con sus subcategorias
  (nombre, url de catalogo, n.o de libros) para el selector de la entrada.
- Variables: SOLO (prefijo de ruta, p. ej. "Libros>Cocina"; vacio = todo), MAX_PAGINAS (0 = sin tope).
- Solo se reescriben los archivos que cambian.
"""
import csv, gzip, hashlib, io, json, os, re, sys, time, unicodedata, urllib.request
from datetime import datetime, timezone

csv.field_size_limit(10**8)
CARPETA = "productos"
POR_PAGINA = 24
BASE = "https://www.casadellibro.com/?cat="
MID = "21491"
FEED_ID = "48869"
COL = ("product_name,merchant_deep_link,merchant_image_url,aw_image_url,search_price,rrp_price,"
       "product_price_old,in_stock,merchant_category")


def get(u, intentos=3):
    err = ""
    for i in range(intentos):
        try:
            d = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=1200).read()
            if d[:2] == bytes([31, 139]):
                d = gzip.decompress(d)
            return d.decode("utf-8-sig", "replace")
        except Exception as e:
            err = type(e).__name__
            time.sleep(10 * (i + 1))
    raise SystemExit("descarga fallida " + err)


def ascii_slug(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")


def num(v):
    try:
        return float(str(v).replace(",", ".").strip())
    except Exception:
        return 0.0


def txt(v):
    n = num(v)
    return ("%.2f" % n) if n > 0 else ""


def slug_de(url):
    return hashlib.md5(url.strip().encode("utf-8")).hexdigest()[:16]


def escribir(url, productos, maxp, ahora):
    if maxp:
        productos = productos[:maxp * POR_PAGINA]
    slug = slug_de(url)
    paginas = [productos[i:i + POR_PAGINA] for i in range(0, len(productos), POR_PAGINA)]
    total = len(paginas)
    cambiados = 0
    for n, trozo in enumerate(paginas, start=1):
        ruta = os.path.join(CARPETA, "producto-%s-p%d.json" % (slug, n))
        nuevo = {"productos": trozo, "pagina": n, "totalPaginas": total, "hayMas": n < total}
        if os.path.exists(ruta):
            try:
                viejo = json.load(open(ruta, encoding="utf-8"))
                viejo.pop("generado", None)
                if viejo == nuevo:
                    continue
            except Exception:
                pass
        nuevo["generado"] = ahora
        with open(ruta, "w", encoding="utf-8") as fh:
            json.dump(nuevo, fh, ensure_ascii=False, separators=(",", ":"))
        cambiados += 1
    n = total + 1
    while os.path.exists(os.path.join(CARPETA, "producto-%s-p%d.json" % (slug, n))):
        os.remove(os.path.join(CARPETA, "producto-%s-p%d.json" % (slug, n)))
        n += 1
        cambiados += 1
    return slug, total, cambiados


def main():
    clave = os.environ.get("AWIN_API_KEY", "").strip()
    if not clave:
        print("::error::Falta AWIN_API_KEY")
        return 1
    print("::add-mask::" + clave)
    solo = os.environ.get("SOLO", "").strip()
    maxp = int(os.environ.get("MAX_PAGINAS", "0") or 0)
    lista = get("https://ui.awin.com/productdata-darwin-download/publisher/347757/%s/1/feedList" % clave)
    feed = [f for f in csv.DictReader(io.StringIO(lista)) if f["Advertiser ID"].strip() == MID and f["Feed ID"].strip() == FEED_ID]
    if not feed:
        print("SIN FEED", MID, FEED_ID)
        return 1
    u = re.sub("/columns/[^/]*/", "/columns/" + COL.replace(",", "%2C") + "/", feed[0]["URL"])
    texto = get(u)
    grupos, vistos = {}, set()
    total_filas = 0
    for r in csv.DictReader(io.StringIO(texto)):
        total_filas += 1
        cat = (r.get("merchant_category") or "").strip()
        if not cat or (solo and not (cat == solo or cat.startswith(solo + ">"))):
            continue
        url = (r.get("merchant_deep_link") or "").strip()
        tit = (r.get("product_name") or "").strip()
        if not url.startswith("http") or not tit or (r.get("in_stock") or "").strip() == "0" or url in vistos:
            continue
        vistos.add(url)
        img = (r.get("merchant_image_url") or r.get("aw_image_url") or "").strip()
        pr = num(r.get("search_price"))
        antes = max(num(r.get("rrp_price")), num(r.get("product_price_old")))
        p = {"titulo": tit, "url": url, "imagen": img, "precio": txt(pr)}
        if antes > pr > 0:
            p["precio_antes"] = txt(antes)
        partes = [x.strip() for x in cat.split(">")]
        n2 = ">".join(partes[:2])
        n3 = ">".join(partes[:3]) if len(partes) >= 3 else n2 + ">(general)"
        grupos.setdefault(n2, {}).setdefault(n3, []).append(p)
    texto = None
    ahora = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S+00:00")
    print("Filas leidas: %d; libros validos: %d; categorias de nivel 2: %d" % (total_filas, len(vistos), len(grupos)))
    usados = set()
    tot_arch = 0
    for n2, subs in sorted(grupos.items()):
        indice = {"nivel2": n2, "total": sum(len(v) for v in subs.values()), "subcategorias": []}
        for n3, prods in sorted(subs.items(), key=lambda kv: -len(kv[1])):
            clave_cat = ascii_slug(n3.replace(">", " "))
            while clave_cat in usados:
                clave_cat += "-x"
            usados.add(clave_cat)
            url_cat = BASE + clave_cat
            slug, paginas, cambiados = escribir(url_cat, prods, maxp, ahora)
            tot_arch += cambiados
            indice["subcategorias"].append({"nombre": n3.split(">")[-1], "ruta": n3, "url": url_cat, "slug": slug,
                                            "n": min(len(prods), maxp * POR_PAGINA) if maxp else len(prods), "paginas": paginas})
        ruta = os.path.join(CARPETA, "libros-indice-%s.json" % ascii_slug(n2.replace(">", " ")))
        nuevo = json.dumps(indice, ensure_ascii=False, separators=(",", ":"))
        if not os.path.exists(ruta) or open(ruta, encoding="utf-8").read() != nuevo:
            open(ruta, "w", encoding="utf-8").write(nuevo)
        print("%-45s %7d libros, %3d subcategorias" % (n2, indice["total"], len(indice["subcategorias"])))
    print("Archivos de catalogo cambiados: %d" % tot_arch)
    return 0


if __name__ == "__main__":
    sys.exit(main())
