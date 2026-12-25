// Quita los pies de correo (baja, aviso legal, dirección) de las entradas que Blogger publica desde boletines.
//   node migracion/limpiar_pies.js <blogId> <modo> <maximo>
//   modo = simular -> solo lee y cuenta. No cambia nada.
//   modo = aplicar -> guarda copia CIFRADA del HTML en migracion/backups/pies/ y cambia la entrada.
// Título, etiquetas, fecha y dirección NO se tocan.
// OJO: el repositorio y sus registros son públicos: nunca se escriben correos ni el HTML sin cifrar.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const API = 'https://www.googleapis.com/blogger/v3';
const MARCA = /unsubscribe|darse de baja|darte de baja|date de baja|d[aá]rsete de baja|cancelar (la |tu )?suscripci[oó]n|anular (la |tu )?suscripci[oó]n|update (your )?(subscription )?preferences|this e-?mail was sent|you (are receiving|received) this e-?mail|has recibido este (e-?mail|correo|mensaje)|se d[ée]sabonner|d[ée]sinscri|a tu libro de direcciones/i;
const DIRECCION_SECRETA = /[A-Za-z0-9._%+-]+\.[A-Za-z0-9_-]+@blogger\.com/g;
const BLOQUES = ['table', 'tbody', 'tr', 'td', 'div', 'p', 'center', 'footer', 'span', 'font'];
const MAX_PIE = 2500; // letras visibles: un bloque mayor ya no se considera pie

const texto = (h) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&[a-z#0-9]+;/gi, 'x')
  .replace(/[\u200B-\u200F\u034F\uFEFF\u00AD]/g, '').replace(/\s+/g, ' ').trim();

// Todos los bloques bien cerrados del HTML
function bloques(h) {
  const limpio = h.replace(/<!--[\s\S]*?-->|<(style|script)[\s\S]*?<\/\1>/gi, (m) => ' '.repeat(m.length));
  const re = new RegExp(`<(/?)(${BLOQUES.join('|')})(?=[\\s>/])[^>]*?(/?)>`, 'gi');
  const pilas = {};
  const out = [];
  let m;
  while ((m = re.exec(limpio))) {
    const t = m[2].toLowerCase();
    if (m[3]) continue;
    if (!m[1]) (pilas[t] = pilas[t] || []).push(m.index);
    else if (pilas[t] && pilas[t].length) out.push({ t, a: pilas[t].pop(), b: re.lastIndex });
  }
  return out;
}

// Devuelve { html, quitado: [textos] }
function quitarPies(original) {
  let h = original;
  const quitado = [];
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    const total = texto(h).length;
    const candidatos = bloques(h)
      .filter((x) => !['tbody', 'span', 'font'].includes(x.t))
      .map((x) => ({ ...x, txt: texto(h.slice(x.a, x.b)) }))
      // lleva marca de pie, es corto y está en el último tercio de la entrada
      .filter((x) => MARCA.test(x.txt) && x.txt.length <= MAX_PIE && x.txt.length <= Math.max(total * 0.5, 400)
        && texto(h.slice(0, x.a)).length >= total * 0.45);
    if (!candidatos.length) break;
    // el bloque más grande que cumple; una fila o celda se vacía sin romper la tabla
    const c = candidatos.sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
    let nuevo = '';
    if (c.t === 'td') nuevo = h.slice(c.a, h.indexOf('>', c.a) + 1) + '</td>';
    quitado.push(c.txt);
    h = h.slice(0, c.a) + nuevo + h.slice(c.b);
  }
  // La dirección secreta se quita siempre, esté donde esté
  if (DIRECCION_SECRETA.test(h)) {
    h = h.replace(/(mailto:)?[A-Za-z0-9._%+-]+\.[A-Za-z0-9_-]+@blogger\.com/g, '');
    quitado.push('(dirección de publicación por correo)');
  }
  return { html: h, quitado };
}

const censurar = (s) => s.replace(/[^\s@]+@[^\s@]+/g, '[correo]');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const limpiar = (s) => String(s || '').replace(/\s+/g, '');

async function tokenAcceso() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: limpiar(process.env.CLIENT_ID), client_secret: limpiar(process.env.CLIENT_SECRET),
      refresh_token: limpiar(process.env.REFRESH_TOKEN), grant_type: 'refresh_token',
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('No se pudo pedir el token');
  console.log('::add-mask::' + j.access_token);
  return j.access_token;
}

async function blogger(token, metodo, url, cuerpo) {
  for (let intento = 1; intento <= 3; intento++) {
    const r = await fetch(url, {
      method: metodo,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && intento < 3) { await esperar(30000); continue; }
    const e = new Error(`Blogger ${metodo} respondió ${r.status}`);
    e.status = r.status;
    throw e;
  }
}

// Copia cifrada: solo se puede abrir con el secreto BLOGGER_CLIENT_SECRET
function guardarCopia(blogId, post) {
  const dir = path.join(__dirname, 'backups', 'pies', blogId);
  fs.mkdirSync(dir, { recursive: true });
  const fichero = path.join(dir, post.id + '.bin');
  if (fs.existsSync(fichero)) return; // se conserva siempre la primera copia
  const clave = crypto.createHash('sha256').update(limpiar(process.env.CLIENT_SECRET)).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave, iv);
  const datos = Buffer.concat([c.update(zlib.gzipSync(post.content)), c.final()]);
  fs.writeFileSync(fichero, Buffer.concat([iv, c.getAuthTag(), datos]));
}

async function main() {
  const [blogId, modo = 'simular', maximo = '10'] = process.argv.slice(2);
  if (!/^\d+$/.test(blogId) || !['simular', 'aplicar'].includes(modo)) throw new Error('Uso: <blogId> <simular|aplicar> <maximo>');
  const tope = Number(maximo) || 10;
  const token = await tokenAcceso();
  let pagina = '';
  let leidas = 0;
  let cambiadas = 0;
  do {
    const url = `${API}/blogs/${blogId}/posts?status=live&fetchBodies=true&view=ADMIN&maxResults=50${pagina ? '&pageToken=' + pagina : ''}`;
    const lista = await blogger(token, 'GET', url);
    for (const p of lista.items || []) {
      if (cambiadas >= tope) break;
      leidas++;
      const r = quitarPies(p.content || '');
      if (!r.quitado.length || r.html.length < p.content.length * 0.4) continue;
      console.log(`${p.id} ${censurar(p.title || '')} | -${p.content.length - r.html.length} | ${censurar(r.quitado.join(' / ')).slice(0, 160)}`);
      if (modo === 'aplicar') {
        const entero = await blogger(token, 'GET', `${API}/blogs/${blogId}/posts/${p.id}?view=ADMIN`);
        const nuevo = quitarPies(entero.content);
        guardarCopia(blogId, entero);
        // Nunca patch con fetchBody=false (7 oct: vaciaba las entradas)
        const res = await blogger(token, 'PUT', `${API}/blogs/${blogId}/posts/${p.id}`, { ...entero, content: nuevo.html });
        if (!res.content || res.content.length < nuevo.html.length * 0.8 || res.title !== entero.title) {
          throw new Error(`La entrada ${p.id} no quedó como se esperaba. Se para.`);
        }
        await esperar(2000);
      }
      cambiadas++;
    }
    pagina = lista.nextPageToken || '';
  } while (pagina && cambiadas < tope);
  console.log(`Leídas ${leidas}. ${modo === 'aplicar' ? 'Cambiadas' : 'Se cambiarían'}: ${cambiadas}.`);
}

module.exports = { quitarPies, texto };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
