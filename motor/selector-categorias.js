/* Selector de subcategorias para entradas de catalogo por categoria (Casa del Libro).
 * Uso en el post: <div class="selector-categorias" data-indice="libros-indice-libros-cocina.json"
 *   data-awin="21491" data-blog="culturaaliazon" data-campana="casadellibro"
 *   data-tienda="https://www.casadellibro.com/" data-boton="CASADELLIBRO.COM"></div>
 * data-caduca (opcional): horas que vale la copia de GitHub del catalogo; "no" = no caduca.
 *   Si el post no lo trae, el selector pone "no".
 * Lee productos/<indice> de GitHub (jsDelivr, con raw como respaldo), pinta un desplegable con las
 * subcategorias y carga el motor de productos con el catalogo de la elegida. */
(function () {
  var BASES = ["https://cdn.jsdelivr.net/gh/comercialyventas-spec/widget-abc@main/", "https://raw.githubusercontent.com/comercialyventas-spec/widget-abc/main/"];
  var MOTOR = "motor/motor-productos-v3.js";
  function pedir(ruta, i) {
    i = i || 0;
    if (i >= BASES.length) return Promise.reject(new Error("sin acceso"));
    return fetch(BASES[i] + ruta, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); }).catch(function () { return pedir(ruta, i + 1); });
  }
  function cargarMotor(i) {
    i = i || 0;
    if (i >= BASES.length) return;
    var s = document.createElement("script");
    s.src = BASES[i] + MOTOR + "?r=" + Date.now();
    s.onerror = function () { cargarMotor(i + 1); };
    document.body.appendChild(s);
  }
  function montar(el) {
    if (el.getAttribute("data-sc-ok")) return;
    el.setAttribute("data-sc-ok", "1");
    var archivo = "productos/" + (el.getAttribute("data-indice") || "");
    pedir(archivo).then(function (ind) {
      var subs = (ind.subcategorias || []).filter(function (s) { return s.n > 0; });
      if (!subs.length) return;
      var sel = document.createElement("select");
      sel.setAttribute("aria-label", "Elegir subcategoria");
      sel.style.cssText = "display:block;width:100%;max-width:520px;margin:10px auto;padding:10px 14px;border:1px solid #ccc;border-radius:8px;font-size:15px;background:#fff;font-family:inherit";
      subs.forEach(function (s, k) {
        var o = document.createElement("option");
        o.value = String(k);
        o.textContent = s.nombre + " (" + s.n.toLocaleString("es-ES") + ")";
        sel.appendChild(o);
      });
      var caja = document.createElement("div");
      el.appendChild(sel);
      el.appendChild(caja);
      function pintar(k) {
        var s = subs[k];
        var d = document.createElement("div");
        d.className = "motor-productos";
        d.setAttribute("data-url", s.url);
        ["data-tienda", "data-boton", "data-blog", "data-awin", "data-awinaff", "data-comprar", "data-club", "data-caduca"].forEach(function (a) {
          if (el.getAttribute(a)) d.setAttribute(a, el.getAttribute(a));
        });
        // Estos catalogos se generan por tandas y cambian poco: la copia de GitHub no caduca, asi
        // carga rapido y con numeros de pagina en vez de irse al NAS. Con data-caduca en el post
        // (horas, o "no") se puede fijar otro plazo.
        if (!el.getAttribute("data-caduca")) d.setAttribute("data-caduca", "no");
        d.setAttribute("data-campana", (el.getAttribute("data-campana") || "catalogo") + "_" + s.slug);
        caja.innerHTML = "";
        caja.appendChild(d);
        cargarMotor(0);
      }
      sel.addEventListener("change", function () { pintar(parseInt(sel.value, 10) || 0); });
      pintar(0);
    });
  }
  function iniciar() {
    var els = document.querySelectorAll(".selector-categorias");
    for (var i = 0; i < els.length; i++) montar(els[i]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
