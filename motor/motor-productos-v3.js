/*!
 * MOTOR COMÚN DE PRODUCTOS v1 (widgets de catálogo de la red de blogs)
 * Repositorio: comercialyventas-spec/widget-abc  ->  motor/motor-productos-v1.js
 *
 * El post solo lleva un <div class="motor-productos" data-url="..."> con su configuración
 * y el cargador. Este archivo hace todo lo demás. Orden de capas para cada catálogo:
 *   1. GitHub (copia nocturna de productos-generico.yml), vía jsDelivr y si falla raw.githubusercontent
 *   2. NAS (generar_o_servir.php u otro endpoint indicado en data-nas)
 *   3. Tienda directa desde el navegador (Shopify /products.json; WooCommerce Store API si data-plataforma="woocommerce")
 *   4. Proxy de texto (Apps Script y allorigins) + extracción en el navegador (JSON de tienda, sitemap con imágenes, datos embebidos en la página)
 *   5. Última copia buena guardada en el navegador del visitante (o copia vieja de GitHub)
 *   6. Botón a la tienda (siempre al final)
 *
 * Atributos del <div class="motor-productos">:
 *   data-url         URL del catálogo (categoría o sitemap). Varias separadas por " | " (se cargan seguidas)
 *   data-nas         (opcional) endpoint del NAS, p. ej. "sfcc_categoria.php". Por defecto generar_o_servir.php
 *   data-plataforma  (opcional) shopify | woocommerce | ... (solo ayuda a la capa 3)
 *   data-tienda      URL del botón final (por defecto, la raíz de la primera data-url)
 *   data-boton       texto del botón final (por defecto "IR A LA TIENDA")
 *   data-blog        utm_source (por defecto "blog")
 *   data-campana     utm_campaign = catalogo_<campana>
 *   data-comprar     texto del botón de cada producto (por defecto "Comprar ahora")
 *   data-awin        (opcional) ID del anunciante en Awin: los enlaces de producto y de tienda pasan por Awin
 *   data-awinaff     (opcional) ID de afiliado de Awin (por defecto 347757)
 *   data-club        "0" para quitar "Unirme al Club de Ahorro"
 *   data-form        URL del formulario del Club (termina en entry.X=)
 *   data-filtro      (opcional) deja solo los productos cuya URL o título contienen ese texto
 *   data-moneda      símbolo para precios numéricos (por defecto "€")
 *   data-caduca      (opcional) horas que vale la copia de GitHub de este catalogo: "no" = no caduca nunca.
 *                    Sin este atributo, 72 h como hasta ahora
 *   data-lote        productos que se añaden en cada tanda (por defecto 12)
 *   data-modo        (v2) "continuo" para el comportamiento antiguo (cargar más al bajar). Por defecto "paginas":
 *                    páginas numeradas + buscador cuando el catálogo está en GitHub; si el catálogo no trae
 *                    número de páginas, botón "Ver más productos". Con varias data-url o con data-filtro
 *                    se usa siempre el modo continuo.
 *
 * v2.0 (nov 2026): copia de v1.2 con modo "paginas", buscador, imágenes diferidas y cuadrícula de 2 columnas en móvil.
 * Los posts que cargan motor-productos-v1.js no cambian.
 *
 * v3.0 (29 nov 2026): copia de v2.0 para el CATÁLOGO ALIAZON POR TIPO (varias tiendas mezcladas).
 *   - Si el producto trae "tienda", la tarjeta dice en qué tienda está.
 *   - Si la página 1 del catálogo trae "tiendas" (lista), aparece un desplegable para filtrar por tienda
 *     (se combina con el buscador). Los posts que cargan v1 o v2 no cambian.
 *   - data-fichas="ficha-calzado-" (prefijo de las fichas en productos/): corazón en cada producto para
 *     "Mi lista ALIAZON" (guardada solo en el navegador del visitante), botón flotante "Mi lista" y ficha
 *     del producto al pulsar la foto o el título, con enlace propio (#p=<id>).
 */
(function () {
  "use strict";
  if (window.MotorProductos && window.MotorProductos.version) { window.MotorProductos.iniciarTodos(); return; }

  var VERSION = "3.0";
  var GH_BASES = [
    "https://cdn.jsdelivr.net/gh/comercialyventas-spec/widget-abc@main/productos/",
    "https://raw.githubusercontent.com/comercialyventas-spec/widget-abc/main/productos/"
  ];
  var NAS_BASE = "https://carmenprofe.synology.me/generador_htmlrobots/";
  var NAS_POR_DEFECTO = "generar_o_servir.php";
  var PROXIES = [
    function (u) { return "https://script.google.com/macros/s/AKfycbzeMKVUzOXYNngx1d8OMhEF6ebsFmfXa8Iyd9ZOgpBoX4zqvs93rMJuortAtPxnu-2v/exec?url=" + encodeURIComponent(u); },
    function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); }
  ];
  var CLICS = "https://script.google.com/macros/s/AKfycbymjaZZpelLTpLoZ5t19Y_ppTRW0JH_qbOLxhUHANIH4Yk_OWzCkoXefdSRcQw3qRyu0Q/exec";
  var FORM_POR_DEFECTO = "https://docs.google.com/forms/d/e/1FAIpQLSeWdB-lcCJ-K0nsBV6WqB-GZ2ZvA9KkTd798_4n1dmBh1tngA/viewform?usp=pp_url&entry.182236341=";
  var GH_CADUCA_HORAS = 72;      // una copia de GitHub más vieja se usa solo si fallan las demás
  var POR_PAGINA_PROXY = 24;

  /* ---------- utilidades ---------- */
  function md5(str) {
    function rh(n) { var s = "", j; for (j = 0; j <= 3; j++) s += ("0" + ((n >> (j * 8)) & 255).toString(16)).slice(-2); return s; }
    function ad(x, y) { var l = (x & 65535) + (y & 65535); return (((x >> 16) + (y >> 16) + (l >> 16)) << 16) | (l & 65535); }
    function rl(n, c) { return (n << c) | (n >>> (32 - c)); }
    function cm(q, a, b, x, s, t) { return ad(rl(ad(ad(a, q), ad(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cm((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cm((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cm(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cm(c ^ (b | ~d), a, b, x, s, t); }
    var bytes = unescape(encodeURIComponent(str)), n = bytes.length, nb = ((n + 8) >> 6) + 1, x = new Array(nb * 16), i;
    for (i = 0; i < nb * 16; i++) x[i] = 0;
    for (i = 0; i < n; i++) x[i >> 2] |= bytes.charCodeAt(i) << ((i % 4) * 8);
    x[i >> 2] |= 128 << ((i % 4) * 8); x[nb * 16 - 2] = n * 8;
    var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    for (i = 0; i < x.length; i += 16) {
      var oa = a, ob = b, oc = c, od = d;
      a = ff(a, b, c, d, x[i], 7, -680876936); d = ff(d, a, b, c, x[i + 1], 12, -389564586); c = ff(c, d, a, b, x[i + 2], 17, 606105819); b = ff(b, c, d, a, x[i + 3], 22, -1044525330);
      a = ff(a, b, c, d, x[i + 4], 7, -176418897); d = ff(d, a, b, c, x[i + 5], 12, 1200080426); c = ff(c, d, a, b, x[i + 6], 17, -1473231341); b = ff(b, c, d, a, x[i + 7], 22, -45705983);
      a = ff(a, b, c, d, x[i + 8], 7, 1770035416); d = ff(d, a, b, c, x[i + 9], 12, -1958414417); c = ff(c, d, a, b, x[i + 10], 17, -42063); b = ff(b, c, d, a, x[i + 11], 22, -1990404162);
      a = ff(a, b, c, d, x[i + 12], 7, 1804603682); d = ff(d, a, b, c, x[i + 13], 12, -40341101); c = ff(c, d, a, b, x[i + 14], 17, -1502002290); b = ff(b, c, d, a, x[i + 15], 22, 1236535329);
      a = gg(a, b, c, d, x[i + 1], 5, -165796510); d = gg(d, a, b, c, x[i + 6], 9, -1069501632); c = gg(c, d, a, b, x[i + 11], 14, 643717713); b = gg(b, c, d, a, x[i], 20, -373897302);
      a = gg(a, b, c, d, x[i + 5], 5, -701558691); d = gg(d, a, b, c, x[i + 10], 9, 38016083); c = gg(c, d, a, b, x[i + 15], 14, -660478335); b = gg(b, c, d, a, x[i + 4], 20, -405537848);
      a = gg(a, b, c, d, x[i + 9], 5, 568446438); d = gg(d, a, b, c, x[i + 14], 9, -1019803690); c = gg(c, d, a, b, x[i + 3], 14, -187363961); b = gg(b, c, d, a, x[i + 8], 20, 1163531501);
      a = gg(a, b, c, d, x[i + 13], 5, -1444681467); d = gg(d, a, b, c, x[i + 2], 9, -51403784); c = gg(c, d, a, b, x[i + 7], 14, 1735328473); b = gg(b, c, d, a, x[i + 12], 20, -1926607734);
      a = hh(a, b, c, d, x[i + 5], 4, -378558); d = hh(d, a, b, c, x[i + 8], 11, -2022574463); c = hh(c, d, a, b, x[i + 11], 16, 1839030562); b = hh(b, c, d, a, x[i + 14], 23, -35309556);
      a = hh(a, b, c, d, x[i + 1], 4, -1530992060); d = hh(d, a, b, c, x[i + 4], 11, 1272893353); c = hh(c, d, a, b, x[i + 7], 16, -155497632); b = hh(b, c, d, a, x[i + 10], 23, -1094730640);
      a = hh(a, b, c, d, x[i + 13], 4, 681279174); d = hh(d, a, b, c, x[i], 11, -358537222); c = hh(c, d, a, b, x[i + 3], 16, -722521979); b = hh(b, c, d, a, x[i + 6], 23, 76029189);
      a = hh(a, b, c, d, x[i + 9], 4, -640364487); d = hh(d, a, b, c, x[i + 12], 11, -421815835); c = hh(c, d, a, b, x[i + 15], 16, 530742520); b = hh(b, c, d, a, x[i + 2], 23, -995338651);
      a = ii(a, b, c, d, x[i], 6, -198630844); d = ii(d, a, b, c, x[i + 7], 10, 1126891415); c = ii(c, d, a, b, x[i + 14], 15, -1416354905); b = ii(b, c, d, a, x[i + 5], 21, -57434055);
      a = ii(a, b, c, d, x[i + 12], 6, 1700485571); d = ii(d, a, b, c, x[i + 3], 10, -1894986606); c = ii(c, d, a, b, x[i + 10], 15, -1051523); b = ii(b, c, d, a, x[i + 1], 21, -2054922799);
      a = ii(a, b, c, d, x[i + 8], 6, 1873313359); d = ii(d, a, b, c, x[i + 15], 10, -30611744); c = ii(c, d, a, b, x[i + 6], 15, -1560198380); b = ii(b, c, d, a, x[i + 13], 21, 1309151649);
      a = ii(a, b, c, d, x[i + 4], 6, -145523070); d = ii(d, a, b, c, x[i + 11], 10, -1120210379); c = ii(c, d, a, b, x[i + 2], 15, 718787259); b = ii(b, c, d, a, x[i + 9], 21, -343485551);
      a = ad(a, oa); b = ad(b, ob); c = ad(c, oc); d = ad(d, od);
    }
    return rh(a) + rh(b) + rh(c) + rh(d);
  }

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  var decoTxt = document.createElement("textarea");
  function decodificar(s) { decoTxt.innerHTML = String(s == null ? "" : s); return decoTxt.value; }
  function limpiarTitulo(s) { return decodificar(s).replace(/<[^>]*>/g, "").replace(/^\s*\d{4,}\s*[-–:]?\s*/, "").replace(/\s+/g, " ").trim(); }
  function origenDe(u) { var m = String(u).match(/^(https?:\/\/[^\/]+)/i); return m ? m[1] : ""; }
  function absoluta(u, base) {
    if (!u) return "";
    u = String(u).replace(/\\u002F/gi, "/").trim();
    if (/^\/\//.test(u)) return "https:" + u;
    if (/^https?:\/\//i.test(u)) return u;
    if (u.charAt(0) === "/") return origenDe(base) + u;
    return "";
  }
  function conTiempo(url, ms, comoTexto) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return comoTexto ? r.text() : r.json();
    }, function (e) { clearTimeout(t); throw e; });
  }
  function primeraQueFunciona(lista, fn) {
    var i = 0;
    function sig(errAnt) { if (i >= lista.length) return Promise.reject(errAnt || new Error("sin opciones")); var x = lista[i++]; return fn(x).catch(sig); }
    return sig();
  }
  function formatoPrecio(v, moneda) {
    if (v == null || v === "") return "";
    if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v))) {
      var n = Number(v); if (!isFinite(n) || n <= 0) return "";
      return n.toLocaleString("es-ES", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " " + moneda;
    }
    return decodificar(String(v)).trim();
  }
  function normalizar(p, base, moneda) {
    if (!p) return null;
    var url = absoluta(p.url, base), img = absoluta(p.imagen, base), tit = limpiarTitulo(p.titulo);
    if (!url || !tit) return null;
    return { titulo: tit, url: url, imagen: img, precio: formatoPrecio(p.precio, moneda), precio_antes: formatoPrecio(p.precio_antes, moneda),
      tienda: p.tienda ? decodificar(p.tienda) : "", id: p.id || "", tipo: p.tipo || "" };
  }

  /* ---------- de donde entra el visitante ---------- */
  // Sin servicios externos: se mira el idioma del navegador y su zona horaria.
  function visitanteEsDeAqui() {
    try {
      var idioma = (navigator.language || "").toLowerCase();
      var zona = "";
      try { zona = (Intl.DateTimeFormat().resolvedOptions().timeZone || ""); } catch (e) {}
      if (/^es/.test(idioma)) return true;
      if (/^Europe\//.test(zona) || zona === "Atlantic/Canary" || zona === "Africa/Ceuta") return true;
      return false;
    } catch (e) { return true; }
  }

  // data-caduca: cuanto vale la copia de GitHub de ESTE catalogo. "no"/"nunca"/"0" = no caduca nunca;
  // un numero = horas. Sin el atributo se mantiene el limite general GH_CADUCA_HORAS (72 h).
  function horasCaduca(v) {
    if (v == null) return null;
    v = String(v).trim().toLowerCase();
    if (!v) return null;
    if (v === "no" || v === "nunca" || v === "0") return 0;
    var n = parseFloat(v);
    return isFinite(n) && n > 0 ? n : 0;
  }

  /* ---------- capa 1: GitHub ---------- */
  function capaGitHub(w, url, pagina) {
    var archivo = "producto-" + md5(url).slice(0, 16) + "-p" + pagina + ".json";
    return primeraQueFunciona(GH_BASES, function (base) { return conTiempo(base + archivo, 7000); }).then(function (d) {
      if (!d || !d.productos || !d.productos.length) throw new Error("GitHub vacío");
      var caduca = w.caduca != null ? w.caduca : GH_CADUCA_HORAS;
      if (pagina === 1 && d.generado && caduca > 0) {
        var edad = (Date.now() - new Date(d.generado).getTime()) / 3600000;
        if (edad > caduca) { w.ghViejo = w.ghViejo || d.productos; throw new Error("GitHub antiguo"); }
      }
      // Copia que la tienda sirvio en otro idioma/moneda: vale tal cual para un visitante
      // de fuera; para uno de aqui se guarda como reserva y se intenta antes el NAS.
      if (d.idioma_distinto && visitanteEsDeAqui()) {
        w.ghOtroIdioma = w.ghOtroIdioma || d.productos;
        throw new Error("GitHub en otro idioma");
      }
      if (pagina === 1 && d.tiendas && d.tiendas.length && !w.tiendasLista) w.tiendasLista = d.tiendas;
      return { productos: d.productos, hayMas: d.hayMas != null ? d.hayMas : pagina < (d.totalPaginas || 1), total: d.totalPaginas || null };
    });
  }

  /* ---------- capa 2: NAS ---------- */
  function capaNas(w, url, pagina) {
    var ep = NAS_BASE + (w.nas || NAS_POR_DEFECTO) + "?url=" + encodeURIComponent(url) + "&pagina=" + pagina;
    return conTiempo(ep, pagina === 1 ? 25000 : 20000).then(function (d) {
      if (!d || !d.productos || !d.productos.length) throw new Error("NAS vacío");
      return { productos: d.productos, hayMas: d.hayMas != null ? d.hayMas : pagina < (d.totalPaginas || 1) };
    });
  }

  /* ---------- capa 3: tienda directa ---------- */
  function urlShopifyJson(url, pagina) {
    var o = origenDe(url); if (!o) return "";
    var m = url.match(/^https?:\/\/[^\/]+(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections\/[^\/?#.]+)/i);
    return o + (m ? m[1] : "") + "/products.json?limit=24&page=" + pagina;
  }
  function pareceShopify(w, url) { return w.plataforma === "shopify" || /\/collections\/|\/products\.json|sitemap_products_\d/i.test(url); }
  function desdeShopifyJson(d, url) {
    var o = origenDe(url);
    return (d && d.products || []).map(function (p) {
      var v = (p.variants || [])[0] || {};
      return { titulo: p.title, url: o + "/products/" + p.handle, imagen: ((p.images || [])[0] || {}).src || "", precio: v.price, precio_antes: v.compare_at_price && Number(v.compare_at_price) > Number(v.price) ? v.compare_at_price : "" };
    });
  }
  function capaDirecta(w, url, pagina) {
    if (pareceShopify(w, url)) {
      return conTiempo(urlShopifyJson(url, pagina), 9000).then(function (d) {
        var ps = desdeShopifyJson(d, url);
        if (!ps.length) throw new Error("Shopify vacío");
        return { productos: ps, hayMas: ps.length >= 24 };
      });
    }
    if (w.plataforma === "woocommerce") {
      return conTiempo(origenDe(url) + "/wp-json/wc/store/v1/products?per_page=24&page=" + pagina, 9000).then(function (d) {
        var ps = (d || []).map(function (p) {
          var pr = p.prices || {}, div = Math.pow(10, pr.currency_minor_unit || 0);
          return { titulo: p.name, url: p.permalink, imagen: ((p.images || [])[0] || {}).src || "", precio: pr.price ? Number(pr.price) / div : "", precio_antes: pr.regular_price && pr.regular_price !== pr.price ? Number(pr.regular_price) / div : "" };
        });
        if (!ps.length) throw new Error("Woo vacío");
        return { productos: ps, hayMas: ps.length >= 24 };
      });
    }
    return Promise.reject(new Error("sin vía directa"));
  }

  /* ---------- capa 4: proxy de texto + extracción en el navegador ---------- */
  function porProxy(u) { return primeraQueFunciona(PROXIES, function (px) { return conTiempo(px(u), 25000, true).then(function (t) { if (!t || t.length < 50) throw new Error("vacío"); return t; }); }); }

  function extraerSitemap(xml) {
    var out = [], bloques = xml.split(/<url>/i).slice(1);
    bloques.forEach(function (b) {
      var loc = (b.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i) || [])[1];
      var img = (b.match(/<image:loc>\s*([^<\s]+)\s*<\/image:loc>/i) || [])[1];
      var tit = (b.match(/<image:title>\s*([\s\S]*?)\s*<\/image:title>/i) || [])[1];
      if (!loc || !img) return;
      if (!tit) tit = decodeURIComponent(loc.replace(/[?#].*$/, "").split("/").filter(Boolean).pop() || "").replace(/\.html?$/i, "").replace(/[-_]+/g, " ");
      out.push({ titulo: tit.replace(/<!\[CDATA\[|\]\]>/g, ""), url: decodificar(loc), imagen: decodificar(img) });
    });
    return out;
  }

  // Busca "fichas de producto" dentro de cualquier JSON embebido en la página (JSON-LD, __NEXT_DATA__, Salesforce PWA, etc.)
  function extraerDeHtml(html, base) {
    var out = [], vistos = {}, re = /<script[^>]*>([\s\S]*?)<\/script>/gi, m, n = 0;
    function valor(o, claves) { for (var i = 0; i < claves.length; i++) { var v = o[claves[i]]; if (v != null && v !== "") return v; } return null; }
    function imagenDe(o) {
      var v = valor(o, ["c_imageURL", "image", "imagen", "featured_image", "images", "thumbnail", "img"]);
      if (Array.isArray(v)) v = v[0];
      if (v && typeof v === "object") v = v.disBaseLink || v.link || v.src || v.url || v.contentUrl || null;
      return typeof v === "string" ? v : "";
    }
    function recorrer(o, prof) {
      if (!o || typeof o !== "object" || prof > 40 || out.length > 400) return;
      if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) recorrer(o[i], prof + 1); return; }
      var tit = valor(o, ["productName", "name", "title"]);
      var url = valor(o, ["c_productDetailPageURL", "productUrl", "url", "link", "href", "permalink"]);
      var img = imagenDe(o);
      if (typeof tit === "string" && typeof url === "string" && img && (/product|produ|\.html|\/p\//i.test(url) || o["@type"] === "Product" || o.productId || o.sku)) {
        var abs = absoluta(url, base);
        if (abs && !vistos[abs]) {
          vistos[abs] = 1;
          var pr = valor(o, ["c_salesPriceFormatted", "price", "precio", "salePrice"]);
          if (pr && typeof pr === "object") pr = pr.formatted || pr.value || pr.amount || null;
          if (o.offers) { var of = Array.isArray(o.offers) ? o.offers[0] : o.offers; if (of && of.price) pr = pr || of.price; }
          out.push({ titulo: tit, url: abs, imagen: absoluta(img, base), precio: pr || "" });
        }
      }
      for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === "object") recorrer(o[k], prof + 1);
    }
    while ((m = re.exec(html)) && n < 60) {
      var txt = m[1].trim(); if (txt.length < 30) continue;
      var ini = txt.search(/[\[{]/); if (ini < 0) continue;
      if (ini > 0) { var pre = txt.slice(0, ini); if (!/=\s*$/.test(pre)) continue; }
      var cuerpo = txt.slice(ini).replace(/;\s*$/, "");
      try { recorrer(JSON.parse(cuerpo), 0); n++; } catch (e) {}
    }
    return out;
  }

  // Algunas tiendas sirven la web en el idioma/pais del visitante (o del proxy). Si la URL del
  // catalogo lleva prefijo de idioma (p. ej. /eur/es/), se descartan los productos de otro idioma.
  function filtrarIdioma(ps, base) {
    var m = String(base).match(/^https?:\/\/[^\/]+((?:\/[a-z]{2,4}){1,2})\//i);
    if (!m) return ps;
    var pref = m[1].toLowerCase();
    var buenos = ps.filter(function (p) { return String(p.url).toLowerCase().indexOf(pref + "/") !== -1; });
    return buenos.length ? buenos : [];
  }

  function capaProxy(w, url, pagina) {
    if (pareceShopify(w, url)) {
      return porProxy(urlShopifyJson(url, pagina)).then(function (t) {
        var ps = desdeShopifyJson(JSON.parse(t), url);
        if (!ps.length) throw new Error("vacío");
        return { productos: ps, hayMas: ps.length >= 24 };
      });
    }
    var todos = w.proxyTodos && w.proxyTodos[url];
    var listo = todos ? Promise.resolve(todos) : porProxy(url).then(function (t) {
      if (/<sitemapindex/i.test(t)) {
        var hijos = (t.match(/<loc>\s*[^<\s]+\s*<\/loc>/gi) || []).map(function (x) { return decodificar(x.replace(/<\/?loc>/gi, "").trim()); });
        var hijo = hijos.filter(function (h) { return /product/i.test(h); })[0] || hijos[0];
        if (!hijo) throw new Error("índice vacío");
        return porProxy(hijo).then(extraerSitemap);
      }
      if (/<urlset/i.test(t)) return extraerSitemap(t);
      var j = null; try { j = JSON.parse(t); } catch (e) {}
      if (j && j.products) return desdeShopifyJson(j, url);
      return filtrarIdioma(extraerDeHtml(t, url), url);
    }).then(function (ps) {
      if (!ps || !ps.length) throw new Error("sin productos");
      w.proxyTodos = w.proxyTodos || {}; w.proxyTodos[url] = ps; return ps;
    });
    return listo.then(function (ps) {
      var trozo = ps.slice((pagina - 1) * POR_PAGINA_PROXY, pagina * POR_PAGINA_PROXY);
      if (!trozo.length) throw new Error("fin");
      return { productos: trozo, hayMas: pagina * POR_PAGINA_PROXY < ps.length };
    });
  }

  var CAPAS = [
    { nombre: "github", fn: capaGitHub },
    { nombre: "nas", fn: capaNas },
    { nombre: "directa", fn: capaDirecta },
    { nombre: "proxy", fn: capaProxy }
  ];

  /* ---------- última copia buena (navegador del visitante) ---------- */
  function claveCopia(w) { return "motorprod:" + md5(w.urls.join("|")).slice(0, 16); }
  function guardarCopia(w) {
    try { localStorage.setItem(claveCopia(w), JSON.stringify({ t: Date.now(), productos: w.productos.slice(0, 60) })); } catch (e) {}
  }
  function leerCopia(w) {
    try { var c = JSON.parse(localStorage.getItem(claveCopia(w)) || "null"); return c && c.productos && c.productos.length ? c.productos : null; } catch (e) { return null; }
  }

  /* ---------- estilos ---------- */
  function ponerEstilos() {
    if (document.getElementById("motor-productos-css") || document.getElementById("motor-productos-css2")) return;
    var css = ".mp-grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));margin:auto;max-width:1000px;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#333}" +
      ".mp-card{border:1px solid #eaeaea;padding:15px;border-radius:10px;text-align:center;background:#fff;display:flex;flex-direction:column}" +
      ".mp-card img{width:100%;height:250px;object-fit:contain;border-radius:8px;margin-bottom:10px;background:#fafafa}" +
      ".mp-sinimg{height:250px;background:#f5f5f5;display:flex;align-items:center;justify-content:center;color:#ccc;font-size:20px;border-radius:8px;margin-bottom:10px}" +
      ".mp-tit{font-size:13px;margin-bottom:5px;color:#333;min-height:40px;text-transform:uppercase;letter-spacing:.5px}" +
      ".mp-tienda{font-size:12px;color:#777;margin:-2px 0 6px}" +
      ".mp-precio{font-size:16px;font-weight:500;color:#111;margin-bottom:8px}.mp-precio s{color:#999;font-weight:normal;font-size:13px;margin-right:6px}" +
      ".mp-comprar{display:block;background:#111;color:#fff!important;padding:10px;text-decoration:none!important;border-radius:6px;font-size:11px;font-weight:500;margin-top:auto;letter-spacing:1px}.mp-comprar:hover{background:#333}" +
      ".mp-club{margin-top:6px;display:block;background:#e8f0fe;color:#1a73e8!important;padding:10px;text-decoration:none!important;border-radius:6px;font-size:11px;font-weight:500;border:1px solid #1a73e8}" +
      ".mp-estado{color:#999;font-size:13px;margin-top:16px;text-align:center}" +
      ".mp-final{grid-column:1/-1;text-align:center;padding:20px}.mp-final a{display:inline-block;background:#111;color:#fff!important;padding:14px 35px;text-decoration:none!important;border-radius:8px;font-size:14px;font-weight:500;letter-spacing:1px}";
    css += ".mp-barra{max-width:1000px;margin:0 auto 14px;text-align:center}" +
      ".mp-filtro-tienda{display:block;width:100%;max-width:420px;margin:8px auto 0;padding:10px 14px;border:1px solid #ccc;border-radius:8px;font-size:14px;box-sizing:border-box;font-family:inherit;background:#fff}" +
      ".mp-buscar{width:100%;max-width:420px;padding:10px 14px;border:1px solid #ccc;border-radius:8px;font-size:14px;box-sizing:border-box;font-family:inherit}" +
      ".mp-pager{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:18px auto;max-width:1000px}" +
      ".mp-pg{min-width:38px;height:38px;padding:0 10px;border:1px solid #ddd;background:#fff;color:#111;border-radius:6px;font-size:14px;cursor:pointer;font-family:inherit}" +
      ".mp-pg:hover{border-color:#111}.mp-pg.mp-act{background:#111;color:#fff;border-color:#111;cursor:default}.mp-pg:disabled{opacity:.4;cursor:default}" +
      ".mp-pgsep{min-width:20px;text-align:center;line-height:38px;color:#999}" +
      ".mp-mas{display:inline-block;background:#111;color:#fff;border:0;border-radius:8px;padding:14px 36px;font-size:15px;font-weight:500;letter-spacing:1px;cursor:pointer;font-family:inherit}" +
      ".mp-cargando{opacity:.5;transition:opacity .15s}" +
      ".mp-pie{text-align:center;padding:10px 0 20px}.mp-pie a{display:inline-block;background:#111;color:#fff!important;padding:14px 35px;text-decoration:none!important;border-radius:8px;font-size:14px;font-weight:500;letter-spacing:1px}" +
      "@media(max-width:600px){.mp-grid{grid-template-columns:repeat(2,1fr);gap:10px}.mp-card{padding:8px}.mp-card img,.mp-sinimg{height:150px}.mp-tit{font-size:11px;min-height:32px;letter-spacing:.2px}.mp-precio{font-size:14px}.mp-comprar,.mp-club{padding:8px;font-size:10px}.mp-pg{min-width:34px;height:34px;padding:0 6px}}";
    var st = document.createElement("style"); st.id = "motor-productos-css2"; st.textContent = css; document.head.appendChild(st);
  }

  /* ---------- pintar ---------- */
  // Afiliación Awin opcional (data-awin = ID del anunciante en Awin; data-awinaff = ID de afiliado, por defecto 347757).
  // Sin data-awin los enlaces quedan como siempre (directos a la tienda con UTM).
  function awin(u, w) { return w.awin ? "https://www.awin1.com/cread.php?awinmid=" + encodeURIComponent(w.awin) + "&awinaffid=" + encodeURIComponent(w.awinaff) + "&ued=" + encodeURIComponent(u) : u; }
  function utm(u, w, medio) { return awin(utmBase(u, w, medio), w); }
  function utmBase(u, w, medio) { return u + (u.indexOf("?") !== -1 ? "&" : "?") + "utm_source=" + encodeURIComponent(w.blog) + "&utm_medium=" + medio + "&utm_campaign=catalogo_" + encodeURIComponent(w.campana); }
  function tarjeta(p, w) {
    var clic = CLICS + "?producto=" + encodeURIComponent(p.titulo) + "&url=" + encodeURIComponent(p.url);
    var h = '<div class="mp-card">';
    var conFicha = !!(p.id && w.fichas);
    var imgH = p.imagen ? '<img src="' + esc(p.imagen) + '" alt="' + esc(p.titulo) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"' + (conFicha ? ' class="mp-abrir" data-abrir="' + esc(p.id) + '"' : "") + ">" : '<div class="mp-sinimg">' + esc(w.marca) + "</div>";
    if (conFicha) {
      var dentro = posEnLista(p.id) >= 0;
      imgH = '<div class="mp-imgbox">' + imgH + '<button type="button" class="mp-corazon' + (dentro ? " mp-on" : "") + '" data-corazon="' + esc(p.id) + '" aria-label="' + (dentro ? "Quitar de mi lista" : "Añadir a mi lista") + '">' + (dentro ? "&#9829;" : "&#9825;") + "</button></div>";
    }
    h += imgH;
    h += '<div class="mp-tit' + (conFicha ? ' mp-abrir" data-abrir="' + esc(p.id) : "") + '">' + esc(p.titulo) + "</div>";
    if (p.tienda) h += '<div class="mp-tienda">en ' + esc(p.tienda) + "</div>";
    if (p.precio) h += '<div class="mp-precio">' + (p.precio_antes ? "<s>" + esc(p.precio_antes) + "</s>" : "") + esc(p.precio) + "</div>";
    h += '<a class="mp-comprar" href="' + esc(utm(p.url, w, "tarjeta_producto")) + '" rel="nofollow sponsored" target="_blank" data-clic="' + esc(clic) + '">' + esc(w.comprar) + "</a>";
    if (w.club) h += '<a class="mp-club" href="' + esc(w.form + encodeURIComponent(p.titulo)) + '" target="_blank" rel="nofollow">Unirme al Club de Ahorro</a>';
    return h + "</div>";
  }
  // data-filtro: deja solo los productos cuya direccion o cuyo titulo contienen ese texto
  function pasaFiltro(p, w) {
    if (!w.filtro) return true;
    var f = w.filtro.toLowerCase();
    return (p.url && p.url.toLowerCase().indexOf(f) !== -1) || (p.titulo && p.titulo.toLowerCase().indexOf(f) !== -1);
  }

  function anadir(w, lista) {
    var h = "";
    // Si el filtro (data-filtro) no deja pasar ningun producto de la primera tanda, se ignora y se ensena el catalogo completo de esa coleccion
    if (w.filtro && !w.productos.length && lista && lista.length) {
      var baseF = w.urls[w.idx] || w.urls[0], algunoF = false;
      lista.forEach(function (p) { var q = normalizar(p, baseF, w.moneda); if (q && pasaFiltro(q, w)) algunoF = true; });
      if (!algunoF) w.filtro = "";
    }
    lista.forEach(function (p) {
      p = normalizar(p, w.urls[w.idx] || w.urls[0], w.moneda);
      if (!p || w.vistos[p.url] || !pasaFiltro(p, w)) return;
      w.vistos[p.url] = 1; w.productos.push(p); h += tarjeta(p, w);
    });
    if (h) { quitarAviso(w); w.grid.insertAdjacentHTML("beforeend", h); }
  }
  function quitarAviso(w) { var a = w.grid.querySelector(".mp-aviso"); if (a) a.parentNode.removeChild(a); }
  function estado(w, t) { w.estado.textContent = t; }
  function botonFinal(w) {
    if (w.grid.querySelector(".mp-final")) return;
    quitarAviso(w);
    w.grid.insertAdjacentHTML("beforeend", '<div class="mp-final"><a href="' + esc(utm(w.tienda, w, "boton_oficial")) + '" rel="nofollow sponsored" target="_blank">' + esc(w.boton) + "</a></div>");
  }

  /* ---------- carga por tandas ---------- */
  function cargarSiguiente(w) {
    if (w.ocupado || w.fin) return;
    if (w.esperaPersona && !hayPersona) return;
    w.ocupado = true;
    var url = w.urls[w.idx], pagina = w.pagina;
    var orden = w.capa != null ? CAPAS.slice(w.capa).concat(CAPAS.slice(0, w.capa)) : CAPAS;
    var i = 0;
    function probar() {
      if (i >= orden.length) return Promise.reject(new Error("todas las capas fallaron"));
      var capa = orden[i++];
      // 3 oct: sin gesto de una persona solo se lee la copia de GitHub (gratis); el NAS y los proxies esperan
      if (!hayPersona && capa.nombre !== "github") { w.esperaPersona = true; return Promise.reject(new Error("espera persona")); }
      return capa.fn(w, url, pagina).then(function (r) { w.capa = CAPAS.indexOf(capa); w.capaNombre = capa.nombre; return r; }, probar);
    }
    probar().then(function (r) {
      anadir(w, r.productos);
      if (w.productos.length && !w.copiaGuardada && (pagina >= 2 || !r.hayMas)) { guardarCopia(w); w.copiaGuardada = true; }
      if (r.hayMas) w.pagina++; else siguienteUrl(w);
    }, function () {
      if (w.esperaPersona && !hayPersona) { botonVer(w); return; }
      w.esperaPersona = false;
      if (pagina === 1 && !w.productos.length && w.idx === w.urls.length - 1) {
        var copia = leerCopia(w) || w.ghViejo || w.ghOtroIdioma;
        if (copia) { anadir(w, copia); w.deCopia = true; }
      }
      siguienteUrl(w);
    }).then(function () {
      w.ocupado = false;
      if (w.esperaPersona && !hayPersona) return;
      if (w.fin) {
        if (w.reloj) { clearInterval(w.reloj); w.reloj = null; }
        botonFinal(w);
        estado(w, w.productos.length ? w.productos.length + " productos" : "");
      } else {
        estado(w, w.productos.length ? "Mostrando " + w.productos.length + " productos" : "Cargando productos...");
        if (casiVisible(w)) cargarSiguiente(w);
      }
      if (w.productos.length && !w.copiaGuardada && w.fin && !w.deCopia) { guardarCopia(w); w.copiaGuardada = true; }
    });
  }
  function siguienteUrl(w) {
    w.idx++; w.pagina = 1; w.capa = null;
    if (w.idx >= w.urls.length) w.fin = true;
  }
  // 3 oct: aviso para el lector (sobre todo en el movil) cuando los productos dependen del NAS
  function botonVer(w) {
    if (w.grid.querySelector(".mp-ver")) return;
    quitarAviso(w);
    var caja = document.createElement("div");
    caja.className = "mp-ver"; caja.style.cssText = "grid-column:1/-1;text-align:center;padding:10px 0";
    caja.innerHTML = '<button type="button" style="background:#111;color:#fff;border:0;border-radius:8px;padding:14px 36px;font-size:15px;font-weight:500;letter-spacing:1px;cursor:pointer">Ver productos</button>' +
      '<div style="color:#999;font-size:13px;margin-top:8px">Toca aquí o desliza la pantalla para cargarlos</div>';
    caja.querySelector("button").addEventListener("click", function () { hayPersonaYa(); });
    w.grid.insertBefore(caja, w.grid.firstChild);
    estado(w, "");
  }
  function quitarBotonVer(w) { var b = w.grid.querySelector(".mp-ver"); if (b) b.parentNode.removeChild(b); }
  var WIDGETS = [];
  function casiVisible(w) { var r = w.grid.getBoundingClientRect(); return r.bottom < (window.innerHeight || 800) + 600; }

  /* ---------- modo "paginas" (v2) ---------- */
  var POR_PAGINA_BUSQUEDA = 24;
  function sinAcentos(s) { s = String(s == null ? "" : s).toLowerCase(); try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {} return s; }
  function arrancar(w) { if (w.paginado) mostrarPagina(w, w.pag || 1); else cargarSiguiente(w); }

  // Pide la página n de la URL con las mismas capas que el modo continuo
  function pedirPagina(w, url, pagina) {
    var orden = w.capa != null ? CAPAS.slice(w.capa).concat(CAPAS.slice(0, w.capa)) : CAPAS;
    var i = 0;
    function probar() {
      if (i >= orden.length) return Promise.reject(new Error("todas las capas fallaron"));
      var capa = orden[i++];
      if (!hayPersona && capa.nombre !== "github") { w.esperaPersona = true; return Promise.reject(new Error("espera persona")); }
      return capa.fn(w, url, pagina).then(function (r) { w.capa = CAPAS.indexOf(capa); w.capaNombre = capa.nombre; return r; }, probar);
    }
    return probar();
  }
  function limpiarLista(w, lista) {
    var out = [], vistos = {};
    (lista || []).forEach(function (p) {
      p = normalizar(p, w.urls[0], w.moneda);
      if (!p || vistos[p.url]) return;
      vistos[p.url] = 1; out.push(p);
    });
    return out;
  }
  function pintarTarjetas(w, lista, anadir) {
    if (w.fichas) { w.porId = w.porId || {}; lista.forEach(function (p) { if (p.id) w.porId[p.id] = p; }); }
    var h = lista.map(function (p) { return tarjeta(p, w); }).join("");
    if (anadir) w.grid.insertAdjacentHTML("beforeend", h); else w.grid.innerHTML = h;
  }
  function pintarPie(w) {
    if (w.pie.firstChild) return;
    w.pie.innerHTML = '<a href="' + esc(utm(w.tienda, w, "boton_oficial")) + '" rel="nofollow sponsored" target="_blank">' + esc(w.boton) + "</a>";
  }
  function subirAlInicio(w) {
    try { var r = w.el.getBoundingClientRect(); if (r.top < 0) window.scrollTo({ top: (window.pageYOffset || 0) + r.top - 10, behavior: "smooth" }); } catch (e) {}
  }
  function botonesPagina(actual, total) {
    var h = '<button type="button" class="mp-pg" data-p="' + (actual - 1) + '"' + (actual <= 1 ? " disabled" : "") + ' aria-label="Página anterior">‹</button>';
    var mostrar = {}, i;
    mostrar[1] = 1; mostrar[total] = 1;
    for (i = actual - 2; i <= actual + 2; i++) if (i >= 1 && i <= total) mostrar[i] = 1;
    var ultimo = 0;
    for (i = 1; i <= total; i++) {
      if (!mostrar[i]) continue;
      if (ultimo && i - ultimo > 1) h += '<span class="mp-pgsep">…</span>';
      h += '<button type="button" class="mp-pg' + (i === actual ? " mp-act" : "") + '" data-p="' + i + '"' + (i === actual ? ' aria-current="page"' : "") + ">" + i + "</button>";
      ultimo = i;
    }
    return h + '<button type="button" class="mp-pg" data-p="' + (actual + 1) + '"' + (actual >= total ? " disabled" : "") + ' aria-label="Página siguiente">›</button>';
  }
  function pintarPager(w) {
    if (w.busq) {
      var tp = Math.max(1, Math.ceil(w.busq.lista.length / POR_PAGINA_BUSQUEDA));
      w.pager.innerHTML = tp > 1 ? botonesPagina(w.busq.pag, tp) : "";
    } else if (w.total) {
      w.pager.innerHTML = w.total > 1 ? botonesPagina(w.pag, w.total) : "";
    } else if (w.hayMas) {
      w.pager.innerHTML = '<button type="button" class="mp-mas" data-mas="1">Ver más productos</button>';
    } else {
      w.pager.innerHTML = "";
    }
  }

  function mostrarPagina(w, n, desdeClic) {
    if (w.ocupado) return;
    w.ocupado = true;
    w.grid.classList.add("mp-cargando");
    if (desdeClic) estado(w, "Cargando…");
    var url = w.urls[0];
    var previa = w.cache[n] ? Promise.resolve(w.cache[n]) : pedirPagina(w, url, n).then(function (r) {
      var ps = limpiarLista(w, r.productos);
      if (!ps.length) throw new Error("página vacía");
      if (r.total && !w.total) w.total = r.total;
      w.cache[n] = { productos: ps, hayMas: r.hayMas };
      return w.cache[n];
    });
    previa.then(function (pg) {
      var anadir = !w.total && n > 1;
      pintarTarjetas(w, pg.productos, anadir);
      quitarAviso(w);
      w.pag = n; w.hayMas = pg.hayMas; w.busq = null;
      if (n === 1 && !w.copiaGuardada) { w.productos = pg.productos; guardarCopia(w); w.copiaGuardada = true; }
      if (n === 1) prepararBuscador(w);
      pintarPager(w); pintarPie(w);
      estado(w, w.total ? "Página " + n + " de " + w.total : "");
      if (desdeClic && w.total) subirAlInicio(w);
    }, function () {
      if (w.esperaPersona && !hayPersona) { botonVer(w); return; }
      w.esperaPersona = false;
      if (n === 1 && !w.grid.querySelector(".mp-card")) {
        var copia = leerCopia(w) || w.ghViejo || w.ghOtroIdioma;
        if (copia) {
          var ps = limpiarLista(w, copia);
          if (ps.length) { pintarTarjetas(w, ps, false); quitarAviso(w); w.deCopia = true; pintarPie(w); estado(w, ""); return; }
        }
        quitarAviso(w); pintarPie(w); estado(w, "");
        return;
      }
      estado(w, "No se ha podido cargar. Inténtalo de nuevo.");
    }).then(function () {
      w.ocupado = false; w.grid.classList.remove("mp-cargando");
    });
  }

  /* buscador: solo si el catálogo está en GitHub (todas las páginas son archivos pequeños y rápidos) */
  function prepararBuscador(w) {
    if (w.buscadorListo || !w.total || w.total < 2 || w.capaNombre !== "github") return;
    w.buscadorListo = true;
    var h = '<input type="search" class="mp-buscar" placeholder="Buscar en ' + esc(w.nombreBusca) + '…" aria-label="Buscar productos">';
    if (w.tiendasLista && w.tiendasLista.length > 1) {
      h += '<select class="mp-filtro-tienda" aria-label="Filtrar por tienda"><option value="">Todas las tiendas</option>' +
        w.tiendasLista.map(function (t) { return '<option value="' + esc(t.nombre) + '">' + esc(t.nombre) + (t.n ? " (" + t.n + ")" : "") + "</option>"; }).join("") + "</select>";
    }
    w.barra.innerHTML = h;
    var inp = w.barra.querySelector("input"), sel = w.barra.querySelector("select"), t = null;
    inp.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { buscar(w, inp.value); }, 350); });
    if (sel) sel.addEventListener("change", function () { w.filtroTienda = sel.value; buscar(w, inp.value); });
  }
  function cargarTodo(w) {
    if (w.todos) return Promise.resolve(w.todos);
    if (w.todosPromesa) return w.todosPromesa;
    var url = w.urls[0], total = w.total, paginas = [], i, hechas = 0, partes = {}, fallos = 0;
    for (i = 1; i <= total; i++) paginas.push(i);
    w.todosPromesa = new Promise(function (resolver) {
      function siguiente() {
        if (!paginas.length) { if (hechas >= total) fin(); return; }
        var n = paginas.shift();
        var p = w.cache[n] ? Promise.resolve({ productos: w.cache[n].productos }) : capaGitHub(w, url, n);
        p.then(function (r) { partes[n] = r.productos; }, function () { fallos++; }).then(function () {
          hechas++;
          if (w.busqTexto != null || w.filtroTienda) estado(w, "Buscando en el catálogo… " + hechas + "/" + total);
          if (hechas >= total) fin(); else siguiente();
        });
      }
      function fin() {
        if (w.todos) return;
        var todo = [];
        for (var k = 1; k <= total; k++) if (partes[k]) todo = todo.concat(partes[k]);
        w.todos = limpiarLista(w, todo); w.busqParcial = fallos > 0;
        if (fallos) w.todosPromesa = null;   // si falló alguna, la próxima búsqueda lo reintenta
        resolver(w.todos);
      }
      for (var c = 0; c < 6; c++) siguiente();
    });
    return w.todosPromesa;
  }
  function buscar(w, texto) {
    var q = sinAcentos(texto).trim();
    w.busqTexto = q || null;
    if (q.length < 2 && !w.filtroTienda) {
      w.busqId = (w.busqId || 0) + 1;
      w.grid.classList.remove("mp-cargando");
      if (w.busq) { w.busq = null; var n = w.pag || 1; if (w.cache[n]) pintarCacheo(w, n); else { w.ocupado = false; mostrarPagina(w, n); } }
      else estado(w, w.total ? "Página " + (w.pag || 1) + " de " + w.total : "");
      return;
    }
    var id = (w.busqId = (w.busqId || 0) + 1);
    w.grid.classList.add("mp-cargando");
    estado(w, w.filtroTienda && q.length < 2 ? "Cargando productos de " + w.filtroTienda + "…" : "Buscando en el catálogo…");
    cargarTodo(w).then(function (todos) {
      if (id !== w.busqId) return;
      var palabras = q.length >= 2 ? q.split(/\s+/) : [];
      var lista = todos.filter(function (p) {
        if (w.filtroTienda && p.tienda !== w.filtroTienda) return false;
        var t = sinAcentos(p.titulo); return palabras.every(function (x) { return t.indexOf(x) !== -1; });
      });
      w.busq = { lista: lista, pag: 1, q: q };
      pintarBusqueda(w);
      w.grid.classList.remove("mp-cargando");
    });
  }
  function pintarBusqueda(w, subir) {
    var b = w.busq, ini = (b.pag - 1) * POR_PAGINA_BUSQUEDA, trozo = b.lista.slice(ini, ini + POR_PAGINA_BUSQUEDA);
    if (!trozo.length) { w.grid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:#999">No hay productos que coincidan con tu búsqueda.</p>'; }
    else pintarTarjetas(w, trozo, false);
    pintarPager(w);
    var tp = Math.max(1, Math.ceil(b.lista.length / POR_PAGINA_BUSQUEDA));
    estado(w, b.lista.length + (b.lista.length === 1 ? " resultado" : " resultados") + (tp > 1 ? " · página " + b.pag + " de " + tp : "") + (w.busqParcial ? " (búsqueda parcial)" : ""));
    if (subir) subirAlInicio(w);
  }
  function pintarCacheo(w, n) { var pg = w.cache[n]; pintarTarjetas(w, pg.productos, false); w.pag = n; w.hayMas = pg.hayMas; pintarPager(w); estado(w, w.total ? "Página " + n + " de " + w.total : ""); }

  function alPulsarPager(w, e) {
    var b = e.target.closest ? e.target.closest("button") : null;
    if (!b || b.disabled) return;
    if (b.getAttribute("data-mas")) { if (!w.ocupado) mostrarPagina(w, w.pag + 1, true); return; }
    var n = parseInt(b.getAttribute("data-p"), 10);
    if (!n) return;
    if (w.busq) { w.busq.pag = n; pintarBusqueda(w, true); return; }
    if (n === w.pag) return;
    if (w.cache[n] && !w.ocupado) { pintarCacheo(w, n); subirAlInicio(w); return; }
    mostrarPagina(w, n, true);
  }

  /* ---------- arranque ---------- */
  function iniciar(el) {
    if (el.getAttribute("data-mp-ok")) return;
    el.setAttribute("data-mp-ok", "1");
    var urls = (el.getAttribute("data-url") || "").split("|").map(function (s) { return s.trim(); }).filter(Boolean);
    if (!urls.length) return;
    var tiendaAttr = (el.getAttribute("data-tienda") || "").trim();
    // v2: si data-tienda trae un nombre y no una dirección (p. ej. "Oliver Sweeney"), el botón final usa la raíz de la tienda
    var tienda = /^https?:\/\//i.test(tiendaAttr) ? tiendaAttr : (origenDe(urls[0]) + "/");
    var w = {
      el: el, urls: urls, idx: 0, pagina: 1, capa: null, productos: [], vistos: {},
      nas: el.getAttribute("data-nas") || "",
      plataforma: (el.getAttribute("data-plataforma") || "").toLowerCase(),
      tienda: tienda,
      marca: (tienda.replace(/^https?:\/\/(www\.)?/i, "").split(/[\/.]/)[0] || "").toUpperCase(),
      boton: el.getAttribute("data-boton") || "IR A LA TIENDA",
      blog: el.getAttribute("data-blog") || "blog",
      campana: el.getAttribute("data-campana") || "tienda",
      comprar: el.getAttribute("data-comprar") || "Comprar ahora",
      club: el.getAttribute("data-club") !== "0",
      form: el.getAttribute("data-form") || FORM_POR_DEFECTO,
      filtro: (el.getAttribute("data-filtro") || "").trim(),
      moneda: el.getAttribute("data-moneda") || "€",
      awin: (el.getAttribute("data-awin") || "").trim(),
      awinaff: (el.getAttribute("data-awinaff") || "347757").trim(),
      fichas: (el.getAttribute("data-fichas") || "").trim(),
      caduca: horasCaduca(el.getAttribute("data-caduca"))
    };
    // modo: "paginas" por defecto; continuo si se pide, si hay varias URLs o si hay data-filtro
    w.paginado = (el.getAttribute("data-modo") || "paginas").toLowerCase() !== "continuo" && urls.length === 1 && !w.filtro;
    w.nombreBusca = decodificar(el.getAttribute("data-tienda-nombre") || (/^https?:\/\//i.test(tiendaAttr) ? "" : tiendaAttr) || "").trim() || "la tienda";
    ponerEstilos();
    if (w.paginado) {
      w.cache = {}; w.pag = 1; w.total = null; w.hayMas = false; w.busq = null;
      el.innerHTML = '<div class="mp-barra"></div><div class="mp-grid"><p class="mp-aviso" style="grid-column:1/-1;text-align:center;color:#999">Cargando productos...</p></div><div class="mp-estado"></div><div class="mp-pager"></div><div class="mp-pie"></div>';
      w.barra = el.querySelector(".mp-barra"); w.pager = el.querySelector(".mp-pager"); w.pie = el.querySelector(".mp-pie");
    } else {
      el.innerHTML = '<div class="mp-grid"><p class="mp-aviso" style="grid-column:1/-1;text-align:center;color:#999">Cargando productos...</p></div><div class="mp-estado"></div>';
    }
    w.grid = el.querySelector(".mp-grid"); w.estado = el.querySelector(".mp-estado");
    WIDGETS.push(w);
    // Si una foto falla, se reintenta a través de images.weserv.nl
    w.grid.addEventListener("error", function (e) {
      var t = e.target;
      if (t && t.tagName === "IMG" && !t.getAttribute("data-resp")) { t.setAttribute("data-resp", "1"); t.src = "https://images.weserv.nl/?url=" + encodeURIComponent(t.src.replace(/^https?:\/\//, "")); }
    }, true);
    // Registro de clics sin romper el enlace
    w.grid.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a[data-clic]") : null;
      if (a) { try { fetch(a.getAttribute("data-clic"), { mode: "no-cors" }); } catch (x) {} }
    });
    if (w.fichas) prepararLista(w);
    if (w.paginado) {
      w.pager.addEventListener("click", function (e) { alPulsarPager(w, e); });
      arrancar(w);
      return;
    }
    if (window.IntersectionObserver) {
      var cent = document.createElement("div"); cent.style.height = "1px"; el.appendChild(cent);
      new IntersectionObserver(function (ent) { if (ent[0].isIntersecting) cargarSiguiente(w); }, { rootMargin: "600px" }).observe(cent);
    }
    window.addEventListener("scroll", function () { if (casiVisible(w)) cargarSiguiente(w); }, { passive: true });
    document.addEventListener("scroll", function () { if (casiVisible(w)) cargarSiguiente(w); }, { passive: true, capture: true });
    // Red de seguridad: algunas plantillas de blog no disparan el evento de scroll en window
    w.reloj = setInterval(function () {
      if (w.fin) { clearInterval(w.reloj); return; }
      if (casiVisible(w)) cargarSiguiente(w);
    }, 800);
    cargarSiguiente(w);
  }
  function iniciarTodosYa() { var els = document.querySelectorAll(".motor-productos"); for (var i = 0; i < els.length; i++) iniciar(els[i]); }

  /* ---------- filtro de bots ----------
   * Los productos solo se piden cuando hay una persona delante: se espera al primer
   * gesto real (mover el ratón, tocar la pantalla, hacer scroll, pulsar una tecla).
   * Los robots que ejecutan JavaScript no hacen esos gestos, así que no gastan NAS,
   * GitHub ni proxies. Mientras tanto se ve el texto del post y el enlace a la tienda.
   * Si el navegador se declara automatizado o el agente es de un robot, no se carga nada. */
  var hayPersona = false;
  function esRobot() {
    try { if (navigator.webdriver) return true; } catch (e) {}
    return /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|python|curl|wget|httpclient|java\/|go-http|okhttp|axios|node-fetch|phantom|puppeteer|playwright|selenium/i.test(navigator.userAgent || "");
  }
  var GESTOS = ["mousemove", "pointerdown", "touchstart", "scroll", "wheel", "keydown"];
  function hayPersonaYa() {
    if (hayPersona) return;
    hayPersona = true;
    for (var i = 0; i < GESTOS.length; i++) window.removeEventListener(GESTOS[i], hayPersonaYa, true);
    iniciarTodosYa();
    // los que esperaban (no tenian copia en GitHub) siguen ahora con el NAS y las demas capas
    WIDGETS.forEach(function (w) {
      if (w.esperaPersona) { w.esperaPersona = false; quitarBotonVer(w); estado(w, "Cargando productos..."); arrancar(w); }
    });
  }
  // 3 oct: se arranca nada mas cargar, pero sin persona solo se usa la copia de GitHub
  function iniciarTodos() { if (!esRobot()) iniciarTodosYa(); }
  function esperarPersona() {
    if (esRobot()) return;
    for (var i = 0; i < GESTOS.length; i++) window.addEventListener(GESTOS[i], hayPersonaYa, { passive: true, capture: true });
    iniciarTodosYa();
  }

  /* ---------- v3: ficha de producto y "Mi lista ALIAZON" ----------
   * Solo para catálogos cuyos productos traen "id" (catálogo por tipo) y con data-fichas en el widget.
   * Ficha: ventana encima de la página con fotos, descripción breve y botón a la tienda; su enlace propio
   *   es la página actual + "#p=<id>" (se puede compartir; al abrirlo se muestra la ficha).
   * Mi lista: el visitante marca productos con el corazón; la lista se guarda SOLO en su navegador
   *   (localStorage, nada se envía a ningún sitio) y se ve con el botón flotante "Mi lista". */
  var LISTA_CLAVE = "aliazon_mi_lista_v1", listaMemoria = [];
  function leerLista() {
    try { var v = JSON.parse(localStorage.getItem(LISTA_CLAVE) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return listaMemoria.slice(); }
  }
  function guardarLista(l) {
    listaMemoria = l.slice();
    try { localStorage.setItem(LISTA_CLAVE, JSON.stringify(l)); } catch (e) {}
    actualizarBotonLista();
  }
  function posEnLista(id) { var l = leerLista(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return i; return -1; }
  function alternarLista(p, w) {
    var l = leerLista(), i = posEnLista(p.id);
    if (i >= 0) { l.splice(i, 1); guardarLista(l); avisoBreve("Quitado de tu lista"); return false; }
    l.push({ id: p.id, titulo: p.titulo, url: p.url, imagen: p.imagen, precio: p.precio, tienda: p.tienda,
      fichas: w.fichas, blog: w.blog, campana: w.campana, anadido: Date.now() });
    guardarLista(l); avisoBreve("Añadido a tu lista"); return true;
  }
  function marcarCorazones() {
    var bs = document.querySelectorAll(".mp-corazon");
    for (var i = 0; i < bs.length; i++) {
      var dentro = posEnLista(bs[i].getAttribute("data-corazon")) >= 0;
      bs[i].classList.toggle("mp-on", dentro); bs[i].innerHTML = dentro ? "&#9829;" : "&#9825;";
      bs[i].setAttribute("aria-label", dentro ? "Quitar de mi lista" : "Añadir a mi lista");
    }
  }
  var avisoReloj = null;
  function avisoBreve(t) {
    var a = document.getElementById("mp-aviso-breve");
    if (!a) { a = document.createElement("div"); a.id = "mp-aviso-breve"; document.body.appendChild(a); }
    a.textContent = t; a.style.opacity = "1";
    clearTimeout(avisoReloj); avisoReloj = setTimeout(function () { a.style.opacity = "0"; }, 1800);
  }
  function registrarClic(p) { try { fetch(CLICS + "?producto=" + encodeURIComponent(p.titulo) + "&url=" + encodeURIComponent(p.url), { mode: "no-cors" }); } catch (x) {} }
  function enlaceCompra(p, medio, w) {
    var ww = w || { blog: p.blog || "blog", campana: p.campana || "mi_lista", awin: "", awinaff: "347757" };
    return utm(p.url, ww, medio);
  }
  function pedirFichas(prefijo, ids) {
    var trozos = {}, promesas = [];
    ids.forEach(function (id) { trozos[id.slice(0, 2)] = 1; });
    Object.keys(trozos).forEach(function (t) {
      promesas.push(primeraQueFunciona(GH_BASES, function (base) { return conTiempo(base + prefijo + t + ".json", 7000); }).then(function (d) { return d || {}; }, function () { return null; }));
    });
    return Promise.all(promesas).then(function (rs) {
      var out = {}, fallo = false;
      rs.forEach(function (r) { if (r === null) fallo = true; else for (var k in r) out[k] = r[k]; });
      out.__fallo = fallo; return out;
    });
  }

  /* ventana (ficha y lista) */
  var VENTANA = null, VENTANA_TIPO = "", FICHA_ACTUAL = "";
  function abrirVentana(html, tipo) {
    if (!VENTANA) {
      VENTANA = document.createElement("div"); VENTANA.id = "mp-ventana";
      VENTANA.innerHTML = '<div class="mp-v-fondo"></div><div class="mp-v-caja" role="dialog" aria-modal="true"><button type="button" class="mp-v-cerrar" aria-label="Cerrar">&times;</button><div class="mp-v-cont"></div></div>';
      document.body.appendChild(VENTANA);
      VENTANA.querySelector(".mp-v-fondo").addEventListener("click", cerrarVentana);
      VENTANA.querySelector(".mp-v-cerrar").addEventListener("click", cerrarVentana);
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && VENTANA.style.display === "block") cerrarVentana(); });
    }
    VENTANA_TIPO = tipo;
    // contenedor nuevo cada vez: así no se acumulan los escuchadores de clic
    var viejo = VENTANA.querySelector(".mp-v-cont"), nuevo = document.createElement("div");
    nuevo.className = "mp-v-cont"; nuevo.innerHTML = html; viejo.parentNode.replaceChild(nuevo, viejo);
    VENTANA.style.display = "block"; document.body.style.overflow = "hidden";
    VENTANA.querySelector(".mp-v-caja").scrollTop = 0;
    return VENTANA.querySelector(".mp-v-cont");
  }
  function cerrarVentana() {
    if (!VENTANA) return;
    VENTANA.style.display = "none"; document.body.style.overflow = "";
    if (VENTANA_TIPO === "ficha" && /^#p=/.test(location.hash)) { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} }
    VENTANA_TIPO = ""; FICHA_ACTUAL = "";
  }

  /* ficha */
  function htmlFicha(p, extra) {
    var imgs = (extra && extra.imagenes && extra.imagenes.length) ? extra.imagenes : [p.imagen];
    var h = '<div class="mp-f">';
    h += '<div class="mp-f-fotos"><img class="mp-f-grande" src="' + esc(imgs[0]) + '" alt="' + esc(p.titulo) + '" referrerpolicy="no-referrer">';
    if (imgs.length > 1) h += '<div class="mp-f-minis">' + imgs.map(function (s, i) { return '<img src="' + esc(s) + '" data-grande="' + esc(s) + '" alt="Foto ' + (i + 1) + '" referrerpolicy="no-referrer" loading="lazy">'; }).join("") + "</div>";
    h += '</div><div class="mp-f-datos">';
    h += '<div class="mp-f-tit">' + esc(p.titulo) + "</div>";
    if (p.tienda) h += '<div class="mp-f-tienda">Se vende en <b>' + esc(p.tienda) + "</b></div>";
    if (p.precio) h += '<div class="mp-f-precio">' + (p.precio_antes ? "<s>" + esc(p.precio_antes) + "</s> " : "") + esc(p.precio) + "</div>";
    h += '<a class="mp-comprar mp-f-comprar" href="#" rel="nofollow sponsored" target="_blank">Comprar en ' + esc(p.tienda || "la tienda") + "</a>";
    h += '<button type="button" class="mp-f-lista"></button>';
    h += '<button type="button" class="mp-f-copiar">Copiar el enlace de este producto</button>';
    if (extra && extra.desc) h += '<div class="mp-f-desc"><div class="mp-f-desc-t">Descripción de la tienda</div>' + esc(extra.desc) + "</div>";
    h += '<div class="mp-f-nota">El precio y las tallas disponibles pueden cambiar: se confirman en la tienda.</div>';
    return h + "</div></div>";
  }
  function abrirFicha(w, id, p) {
    p = p || (w.porId && w.porId[id]);
    var pintar = function (prod, extra) {
      FICHA_ACTUAL = prod.id;
      var c = abrirVentana(htmlFicha(prod, extra), "ficha");
      var a = c.querySelector(".mp-f-comprar");
      a.href = enlaceCompra(prod, "ficha", w);
      a.addEventListener("click", function () { registrarClic(prod); });
      var bl = c.querySelector(".mp-f-lista");
      var rotulo = function () { bl.textContent = posEnLista(prod.id) >= 0 ? "♥ Está en tu lista (quitar)" : "♡ Añadir a mi lista"; };
      rotulo();
      bl.addEventListener("click", function () { alternarLista(prod, w); rotulo(); marcarCorazones(); });
      var bc = c.querySelector(".mp-f-copiar");
      bc.addEventListener("click", function () {
        var u = location.origin + location.pathname + "#p=" + prod.id;
        var ok = function () { bc.textContent = "Enlace copiado"; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(ok, function () { bc.textContent = u; });
        else bc.textContent = u;
      });
      var grande = c.querySelector(".mp-f-grande");
      c.addEventListener("click", function (e) { var m = e.target.getAttribute && e.target.getAttribute("data-grande"); if (m) grande.src = m; });
      try { history.replaceState(null, "", location.pathname + location.search + "#p=" + prod.id); } catch (e) {}
    };
    if (p) pintar(p, null);
    if (!w.fichas) return;
    pedirFichas(w.fichas, [id]).then(function (r) {
      var f = r[id];
      if (!f) { if (!p) avisoBreve("Este producto ya no está en el catálogo"); return; }
      var prod = normalizar(f, f.url, w.moneda) || p; prod.id = id;
      if (!p || (VENTANA_TIPO === "ficha" && FICHA_ACTUAL === id)) pintar(prod, f);
    });
  }

  /* Mi lista */
  function numeroDe(precio) {
    var m = String(precio || "").match(/[\d.,]+/); if (!m) return null;
    var t = m[0]; if (t.indexOf(",") !== -1) t = t.replace(/\./g, "").replace(",", "."); 
    var n = parseFloat(t); return isFinite(n) ? n : null;
  }
  function monedaDe(precio) { return String(precio || "").replace(/[\d.,\s]/g, "") || "€"; }
  function htmlLista(l) {
    if (!l.length) return '<div class="mp-l"><h3>Mi lista ALIAZON</h3><p>Tu lista está vacía. Pulsa el corazón &#9825; de cualquier producto para guardarlo aquí.</p></div>';
    var grupos = {}, orden = [], totales = {};
    l.forEach(function (p) { var t = p.tienda || "Otras tiendas"; if (!grupos[t]) { grupos[t] = []; orden.push(t); } grupos[t].push(p); });
    var h = '<div class="mp-l"><h3>Mi lista ALIAZON</h3><p class="mp-l-sub">' + l.length + (l.length === 1 ? " producto" : " productos") + " de " + orden.length + (orden.length === 1 ? " tienda" : " tiendas") + ". Cada uno se compra en su tienda.</p>";
    orden.forEach(function (t) {
      h += '<div class="mp-l-grupo"><div class="mp-l-tienda">' + esc(t) + "</div>";
      grupos[t].forEach(function (p) {
        var n = p.noDisponible ? null : numeroDe(p.precio), mo = monedaDe(p.precio);
        if (n != null) totales[mo] = (totales[mo] || 0) + n;
        h += '<div class="mp-l-item' + (p.noDisponible ? " mp-l-agotado" : "") + '">' +
          (p.imagen ? '<img src="' + esc(p.imagen) + '" alt="" referrerpolicy="no-referrer" loading="lazy">' : '<span class="mp-l-sinimg"></span>') +
          '<div class="mp-l-txt"><div class="mp-l-tit">' + esc(p.titulo) + "</div>" +
          '<div class="mp-l-precio">' + (p.noDisponible ? "Ya no está en el catálogo" : esc(p.precio || "")) + "</div></div>" +
          '<div class="mp-l-acc">' + (p.noDisponible ? "" : '<a class="mp-l-comprar" href="' + esc(enlaceCompra(p, "mi_lista")) + '" rel="nofollow sponsored" target="_blank" data-lid="' + esc(p.id) + '">Comprar</a>') +
          '<button type="button" class="mp-l-quitar" data-quitar="' + esc(p.id) + '" aria-label="Quitar">&times;</button></div></div>';
      });
      h += "</div>";
    });
    var tot = Object.keys(totales).map(function (m) { return totales[m].toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + m; });
    if (tot.length) h += '<div class="mp-l-total">Total aproximado: ' + esc(tot.join(" + ")) + "</div>";
    h += '<div class="mp-l-pie"><button type="button" class="mp-l-vaciar">Vaciar la lista</button></div>';
    h += '<p class="mp-l-nota">Tu lista se guarda solo en este navegador: no se envía a nadie ni hace falta registrarse. Los precios se confirman en cada tienda.</p>';
    return h + "</div>";
  }
  function abrirLista() {
    var pintar = function () {
      var l = leerLista(), c = abrirVentana(htmlLista(l), "lista");
      c.addEventListener("click", function (e) {
        var q = e.target.getAttribute && e.target.getAttribute("data-quitar");
        if (q) { var ll = leerLista(), i = posEnLista(q); if (i >= 0) { ll.splice(i, 1); guardarLista(ll); } marcarCorazones(); pintar(); return; }
        if (e.target.classList && e.target.classList.contains("mp-l-vaciar")) {
          var b = e.target;
          if (b.getAttribute("data-seguro")) { guardarLista([]); marcarCorazones(); pintar(); }
          else { b.setAttribute("data-seguro", "1"); b.textContent = "Pulsa otra vez para vaciarla"; }
          return;
        }
        var a = e.target.closest ? e.target.closest("a[data-lid]") : null;
        if (a) { var pp = leerLista()[posEnLista(a.getAttribute("data-lid"))]; if (pp) registrarClic(pp); }
      });
    };
    pintar();
    // Se actualizan precios y disponibilidad con las fichas de esa noche
    var l = leerLista(), porPrefijo = {};
    l.forEach(function (p) { if (p.fichas) (porPrefijo[p.fichas] = porPrefijo[p.fichas] || []).push(p.id); });
    Object.keys(porPrefijo).forEach(function (pref) {
      pedirFichas(pref, porPrefijo[pref]).then(function (r) {
        if (r.__fallo) return;
        var ll = leerLista(), cambio = false;
        ll.forEach(function (p) {
          if (p.fichas !== pref) return;
          var f = r[p.id];
          if (!f) { if (!p.noDisponible) { p.noDisponible = true; cambio = true; } return; }
          if (p.noDisponible) { p.noDisponible = false; cambio = true; }
          if (f.precio && f.precio !== p.precio) { p.precio = f.precio; cambio = true; }
        });
        if (cambio) { guardarLista(ll); if (VENTANA_TIPO === "lista") pintar(); }
      });
    });
  }
  function actualizarBotonLista() {
    var b = document.getElementById("mp-lista-btn");
    if (!b) return;
    var n = leerLista().length;
    b.innerHTML = "&#9829; Mi lista (" + n + ")";
    b.style.display = n ? "block" : "none";
  }
  function prepararLista(w) {
    if (!document.getElementById("mp-lista-btn")) {
      var b = document.createElement("button"); b.type = "button"; b.id = "mp-lista-btn";
      b.addEventListener("click", abrirLista); document.body.appendChild(b);
      var css = "#mp-lista-btn{position:fixed;right:16px;bottom:16px;z-index:9998;background:#c2185b;color:#fff;border:0;border-radius:24px;padding:12px 18px;font-size:14px;font-weight:600;box-shadow:0 3px 10px rgba(0,0,0,.25);cursor:pointer;font-family:inherit;display:none}" +
        "#mp-aviso-breve{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);background:#222;color:#fff;padding:10px 18px;border-radius:8px;font-size:14px;z-index:10001;opacity:0;transition:opacity .3s;pointer-events:none}" +
        ".mp-imgbox{position:relative}.mp-abrir{cursor:pointer}" +
        ".mp-corazon{position:absolute;top:6px;right:6px;width:36px;height:36px;border-radius:50%;border:1px solid #ddd;background:rgba(255,255,255,.92);color:#c2185b;font-size:20px;line-height:1;cursor:pointer;padding:0}.mp-corazon.mp-on{background:#c2185b;color:#fff;border-color:#c2185b}" +
        "#mp-ventana{display:none;position:fixed;inset:0;z-index:10000}.mp-v-fondo{position:absolute;inset:0;background:rgba(0,0,0,.55)}" +
        ".mp-v-caja{position:relative;max-width:860px;max-height:90vh;overflow:auto;margin:5vh auto;background:#fff;border-radius:12px;padding:22px;box-sizing:border-box;width:94%;text-align:left;color:#222}" +
        ".mp-v-cerrar{position:sticky;top:0;float:right;background:#fff;border:1px solid #ddd;border-radius:50%;width:38px;height:38px;font-size:24px;line-height:1;cursor:pointer;z-index:2}" +
        ".mp-f{display:flex;gap:22px;flex-wrap:wrap}.mp-f-fotos{flex:1 1 320px}.mp-f-grande{width:100%;max-height:420px;object-fit:contain;background:#fafafa;border-radius:8px}" +
        ".mp-f-minis{display:flex;gap:6px;margin-top:6px}.mp-f-minis img{width:64px;height:64px;object-fit:cover;border:1px solid #ddd;border-radius:6px;cursor:pointer}" +
        ".mp-f-datos{flex:1 1 280px;display:flex;flex-direction:column;gap:10px}.mp-f-tit{font-size:18px;font-weight:600;text-transform:uppercase;letter-spacing:.5px}" +
        ".mp-f-tienda{color:#555;font-size:14px}.mp-f-precio{font-size:22px;font-weight:600}.mp-f-precio s{color:#999;font-size:15px;font-weight:normal}" +
        ".mp-f-comprar{text-align:center;font-size:14px!important;padding:14px!important}" +
        ".mp-f-lista,.mp-f-copiar,.mp-l-vaciar{background:#fff;border:1px solid #c2185b;color:#c2185b;border-radius:6px;padding:11px;font-size:14px;cursor:pointer;font-family:inherit;word-break:break-all}.mp-f-copiar{border-color:#999;color:#555;font-size:13px}" +
        ".mp-f-desc{font-size:14px;line-height:1.5;color:#444;background:#f7f7f7;border-radius:8px;padding:12px}.mp-f-desc-t{font-weight:600;margin-bottom:4px;color:#222}.mp-f-nota,.mp-l-nota{font-size:12px;color:#888}" +
        ".mp-l h3{margin:0 0 4px;font-size:20px}.mp-l-sub{color:#666;margin:0 0 12px;font-size:14px}.mp-l-grupo{border-top:1px solid #eee;padding:10px 0}.mp-l-tienda{font-weight:700;margin-bottom:6px}" +
        ".mp-l-item{display:flex;align-items:center;gap:10px;padding:6px 0}.mp-l-item img,.mp-l-sinimg{width:60px;height:60px;object-fit:contain;background:#fafafa;border-radius:6px;flex:none}" +
        ".mp-l-txt{flex:1;min-width:0}.mp-l-tit{font-size:13px;text-transform:uppercase}.mp-l-precio{font-size:14px;font-weight:600;margin-top:2px}.mp-l-agotado{opacity:.55}" +
        ".mp-l-acc{display:flex;align-items:center;gap:6px}.mp-l-comprar{background:#111;color:#fff!important;text-decoration:none!important;border-radius:6px;padding:8px 12px;font-size:12px}" +
        ".mp-l-quitar{background:#fff;border:1px solid #ccc;border-radius:50%;width:30px;height:30px;cursor:pointer;font-size:18px;line-height:1}" +
        ".mp-l-total{font-weight:700;font-size:16px;border-top:2px solid #222;padding-top:10px;margin-top:6px}.mp-l-pie{margin:12px 0}" +
        "@media(max-width:600px){.mp-v-caja{margin:0;width:100%;max-height:100vh;height:100%;border-radius:0;padding:14px}.mp-corazon{width:32px;height:32px;font-size:18px}}";
      var st = document.createElement("style"); st.id = "motor-productos-css3"; st.textContent = css; document.head.appendChild(st);
      window.addEventListener("storage", function (e) { if (e.key === LISTA_CLAVE) { actualizarBotonLista(); marcarCorazones(); } });
    }
    actualizarBotonLista();
    w.grid.addEventListener("click", function (e) {
      var c = e.target.closest ? e.target.closest("[data-corazon]") : null;
      if (c) { e.preventDefault(); var p = w.porId[c.getAttribute("data-corazon")]; if (p) { alternarLista(p, w); marcarCorazones(); } return; }
      var a = e.target.closest ? e.target.closest("[data-abrir]") : null;
      if (a) { e.preventDefault(); abrirFicha(w, a.getAttribute("data-abrir")); }
    });
    var m = (location.hash || "").match(/^#p=([0-9a-f]{12})$/);
    if (m && !w.fichaInicialHecha) { w.fichaInicialHecha = true; abrirFicha(w, m[1]); }
  }

  window.MotorProductos = { version: VERSION, iniciarTodos: iniciarTodos, _md5: md5, _extraerDeHtml: extraerDeHtml, _extraerSitemap: extraerSitemap };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", esperarPersona); else esperarPersona();
})();
