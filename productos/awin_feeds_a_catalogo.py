#!/usr/bin/env python3
"""
Catálogos de productos desde los feeds de Awin (anunciantes que ya han aceptado a Dani).

- La clave de Awin llega SOLO por la variable de entorno AWIN_API_KEY (secreto de GitHub).
  Nunca se escribe en el repositorio ni en el registro del workflow.
- Lista de anunciantes: productos/awin_feeds.txt, una línea por anunciante:
      ID_anunciante | URL del catálogo (la misma que lleva el post en data-url) | idioma
  p. ej.  10548 | https://www.lampara.es/ | es
- Salida: productos/producto-<md5(url)[:16]>-p<N>.json, el mismo formato que los demás
  catálogos (24 productos por página), para que el motor de productos los lea de GitHub.
- La URL de cada producto es la de la tienda: el post lleva data-awin="<ID anunciante>"
  y el motor la pasa por Awin con el ID de afiliado 347757.
- Solo se reescriben los archivos que cambian (para no llenar el repositorio de commits).
"""
import csv
import gzip
import hashlib
import io
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

csv.field_size_limit(10**8)

CARPETA = "productos"
LISTA = os.path.join(CARPETA, "awin_feeds.txt")
POR_PAGINA = 24
PUBLISHER = "347757"
IDIOMAS = {"es": "spanish", "en": "english", "de": "german", "fr": "french", "pt": "portuguese",
           "it": "italian", "nl": "dutch", "pl": "polish", "sv": "swedish"}
COLUMNAS = ("aw_deep_link,product_name,merchant_deep_link,merchant_image_url,aw_image_url,"
            "large_image,search_price,store_price,rrp_price,product_price_old,currency,"
            "merchant_category,in_stock,data_feed_id")


def aviso(msg):
    print(msg, flush=True)


def descargar(url, intentos=3):
    ultimo = None
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (catalogo-aliazon)"})
            with urllib.request.urlopen(req, timeout=600) as r:
                datos = r.read()
            if datos[:2] == b"\x1f\x8b":
                datos = gzip.decompress(datos)
            return datos.decode("utf-8-sig", errors="replace")
        except Exception as e:  # el mensaje se resume: la URL lleva la clave y no se muestra
            ultimo = type(e).__name__ + (" " + str(getattr(e, "code", "")) if getattr(e, "code", None) else "")
            time.sleep(10 * (i + 1))
    raise RuntimeError("descarga fallida (" + str(ultimo) + ")")


def leer_lista():
    out = []
    if not os.path.exists(LISTA):
        return out
    for linea in open(LISTA, encoding="utf-8"):
        linea = linea.strip()
        if not linea or linea.startswith("#"):
            continue
        partes = [p.strip() for p in linea.split("|")]
        if len(partes) < 2:
            continue
        out.append({"mid": partes[0], "url": partes[1], "idioma": (partes[2] if len(partes) > 2 and partes[2] else "")})
    return out


def feeds_del_anunciante(lista_feeds, mid, idioma):
    elegidos = []
    for f in lista_feeds:
        if str(f.get("Advertiser ID", "")).strip() != mid:
            continue
        if idioma:
            url = str(f.get("URL", ""))
            nombre = str(f.get("Language", "")).strip().lower()
            if ("/language/%s/" % idioma.lower()) not in url and nombre[:2] != idioma.lower()[:2] \
                    and nombre != IDIOMAS.get(idioma.lower(), ""):
                continue
        elegidos.append(f)
    return elegidos


def num(v):
    try:
        return float(str(v).replace(",", ".").strip())
    except Exception:
        return 0.0


def precio_txt(v):
    n = num(v)
    return ("%.2f" % n) if n > 0 else ""


def productos_de_feed(texto):
    filas = csv.DictReader(io.StringIO(texto))
    out = []
    for f in filas:
        url = (f.get("merchant_deep_link") or "").strip()
        titulo = (f.get("product_name") or "").strip()
        if not url.startswith("http") or not titulo:
            continue
        stock = (f.get("in_stock") or "").strip()
        estado = (f.get("stock_status") or "").strip().lower()
        if stock == "0" or "out" in estado or "agotado" in estado:
            continue
        imagen = (f.get("merchant_image_url") or f.get("large_image") or f.get("aw_image_url") or "").strip()
        precio = num(f.get("search_price") or f.get("store_price"))
        antes = max(num(f.get("rrp_price")), num(f.get("product_price_old")))
        p = {"titulo": titulo, "url": url, "imagen": imagen, "precio": precio_txt(precio)}
        if antes > precio > 0:
            p["precio_antes"] = precio_txt(antes)
        out.append(p)
    return out


def escribir_catalogo(url_catalogo, productos):
    slug = hashlib.md5(url_catalogo.strip().encode("utf-8")).hexdigest()[:16]
    paginas = [productos[i:i + POR_PAGINA] for i in range(0, len(productos), POR_PAGINA)]
    total = len(paginas)
    ahora = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S+00:00")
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
    # páginas sobrantes de una versión anterior más larga
    n = total + 1
    while os.path.exists(os.path.join(CARPETA, "producto-%s-p%d.json" % (slug, n))):
        os.remove(os.path.join(CARPETA, "producto-%s-p%d.json" % (slug, n)))
        n += 1
        cambiados += 1
    return slug, total, cambiados


def main():
    clave = os.environ.get("AWIN_API_KEY", "").strip()
    if not clave:
        aviso("::error::Falta el secreto AWIN_API_KEY")
        return 1
    print("::add-mask::" + clave)
    anunciantes = leer_lista()
    if os.environ.get("SOLO_MID", "").strip():
        anunciantes = [a for a in anunciantes if a["mid"] == os.environ["SOLO_MID"].strip()]
    if not anunciantes:
        aviso("No hay anunciantes en " + LISTA)
        return 0

    try:
        lista_txt = descargar("https://ui.awin.com/productdata-darwin-download/publisher/%s/%s/1/feedList" % (PUBLISHER, clave))
    except Exception:
        lista_txt = descargar("https://productdata.awin.com/datafeed/list/apikey/" + clave)
    lista_feeds = list(csv.DictReader(io.StringIO(lista_txt)))
    aviso("Feeds disponibles en la cuenta: %d" % len(lista_feeds))

    errores = 0
    for a in anunciantes:
        feeds = feeds_del_anunciante(lista_feeds, a["mid"], a["idioma"])
        if not feeds:
            aviso("SIN FEED  anunciante %s (%s)" % (a["mid"], a["idioma"] or "cualquier idioma"))
            errores += 1
            continue
        productos, vistos = [], set()
        for f in feeds:
            fid = str(f.get("Feed ID", "")).strip()
            # Se usa la URL que da la propia lista de Awin (lleva idioma y columnas correctos)
            url = str(f.get("URL", "")).strip()
            if not url.startswith("http"):
                url = ("https://productdata.awin.com/datafeed/download/apikey/%s/fid/%s/format/csv/delimiter/%%2C"
                       "/compression/gzip/columns/%s/" % (clave, fid, COLUMNAS))
            try:
                texto = descargar(url)
            except Exception as e:
                aviso("FALLO  feed %s del anunciante %s: %s" % (fid, a["mid"], e))
                errores += 1
                continue
            ps = productos_de_feed(texto)
            for p in ps:
                if p["url"] in vistos:
                    continue
                vistos.add(p["url"])
                productos.append(p)
            aviso("Feed %s (%s): %d productos válidos" % (fid, f.get("Feed Name", ""), len(ps)))
        if not productos:
            aviso("SIN PRODUCTOS  anunciante %s: se conserva la copia anterior" % a["mid"])
            continue
        slug, total, cambiados = escribir_catalogo(a["url"], productos)
        aviso("OK  %s  %d productos  %d páginas  slug %s  (%d archivos cambiados)"
              % (a["url"], len(productos), total, slug, cambiados))
    return 1 if errores and os.environ.get("ESTRICTO") else 0


if __name__ == "__main__":
    sys.exit(main())
