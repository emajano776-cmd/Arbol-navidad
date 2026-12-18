import { createHash, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants as zlib } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import {
  FORMAS, PAPELES, COLORES, CINTAS, MONOS, TONOS, esHex, validarDecoracion, MAX_NOMBRE, MAX_DE, MAX_MENSAJE, MAX_DIBUJO,
} from './public/catalogo.js';

const RAIZ = import.meta.dirname;
const MAX_CUERPO = 400_000;   // cabe un dibujo
const MAX_REGALOS = 300;
// Límites por dirección IP: [cuántas veces, en cuánto tiempo]. «api» cuenta toda petición a /api.
// Holgados a propósito: en una oficina todos salen a internet con la misma IP y cuentan como una sola persona.
export const LIMITES = {
  arboles: [100, 3_600_000], regalos: [300, 600_000], entrar: [100, 600_000], decorar: [600, 600_000], api: [3000, 60_000],
};
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

class ErrorPeticion extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}

// Contadores por ventana fija de tiempo. «api» (cada petición) va en memoria: es barato y basta como freno.
// Crear árboles, dejar regalos, probar claves y decorar se cuentan en la base: así valen aunque haya
// varias copias del servidor a la vez, como en Vercel.
function crearLimitador(limites, base) {
  const cuentas = new Map();
  const limpieza = setInterval(() => {
    const ahora = Date.now();
    for (const [clave, c] of cuentas) if (c.hasta <= ahora) cuentas.delete(clave);
  }, 60_000);
  limpieza.unref();
  const pasado = (maximo, n, hasta, ahora) => {
    if (n > maximo)
      throw Object.assign(new ErrorPeticion(429, 'Demasiados intentos seguidos. Espera unos minutos.'), { espera: Math.ceil((hasta - ahora) / 1000) });
  };
  return {
    async contar(tipo, ip) {
      const [maximo, ventana] = limites[tipo], ahora = Date.now(), clave = `${tipo}:${ip}`;
      if (tipo === 'api') {
        let c = cuentas.get(clave);
        if (!c || c.hasta <= ahora) cuentas.set(clave, c = { n: 0, hasta: ahora + ventana });
        return pasado(maximo, ++c.n, c.hasta, ahora);
      }
      const db = await base;
      const { n, hasta } = await db.uno(`INSERT INTO limites (clave, n, hasta) VALUES (?, 1, ?)
        ON CONFLICT (clave) DO UPDATE SET n = CASE WHEN hasta <= ? THEN 1 ELSE n + 1 END,
                                          hasta = CASE WHEN hasta <= ? THEN excluded.hasta ELSE hasta END
        RETURNING n, hasta`, clave, ahora + ventana, ahora, ahora);
      if (Math.random() < .01) await db.correr('DELETE FROM limites WHERE hasta <= ?', ahora);   // limpieza de vez en cuando
      pasado(maximo, Number(n), Number(hasta), ahora);
    },
    cerrar() { clearInterval(limpieza); },
  };
}

async function leerJson(req) {
  // Exigir JSON obliga al navegador a pedir permiso CORS: otra web no puede dejar regalos.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new ErrorPeticion(415, 'Se esperaba JSON.');
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > MAX_CUERPO) throw new ErrorPeticion(413, 'El mensaje es demasiado largo.');
    partes.push(parte);
  }
  try { return JSON.parse(Buffer.concat(partes).toString('utf8')); }
  catch { throw new ErrorPeticion(400, 'JSON inválido.'); }
}

function texto(valor, max, falta, largo) {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  if (!limpio) throw new ErrorPeticion(400, falta);
  if (limpio.length > max) throw new ErrorPeticion(400, largo);
  return limpio;
}

function decoracion(valor) {
  try { return JSON.stringify(validarDecoracion(valor)); } catch (error) { throw new ErrorPeticion(400, error.message); }
}
const tonoDe = (valor) => esHex(valor) ? valor.toLowerCase() : opcion(valor, TONOS);

function opcion(valor, catalogo) {
  if (typeof valor !== 'string' || !Object.hasOwn(catalogo, valor)) throw new ErrorPeticion(400, 'Esa opción no existe.');
  return valor;
}

// El dibujo llega como data URL; solo se acepta si de verdad es un PNG o un WebP.
function validarDibujo(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (typeof valor !== 'string' || valor.length > MAX_DIBUJO) throw new ErrorPeticion(400, 'El dibujo es demasiado grande.');
  const [, tipo, datos] = valor.match(/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/) ?? [];
  const bytes = datos ? Buffer.from(datos, 'base64') : Buffer.alloc(0);
  const firma = tipo === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!firma) throw new ErrorPeticion(400, 'El dibujo no es una imagen válida.');
  return valor;
}
const colorOpcion = (valor, catalogo) => (esHex(valor) ? valor.toLowerCase() : opcion(valor, catalogo));

// Con un dibujo, el mensaje puede quedar vacío; sin dibujo, hace falta.
function validarRegalo(datos) {
  const de = texto(datos?.de, MAX_DE, 'Escribe tu nombre.', `El nombre admite ${MAX_DE} caracteres.`);
  const dibujo = validarDibujo(datos.dibujo);
  const mensaje = dibujo && !(typeof datos.mensaje === 'string' && datos.mensaje.trim()) ? ''
    : texto(datos.mensaje, MAX_MENSAJE, 'Escribe un mensaje o haz un dibujo.', `El mensaje admite ${MAX_MENSAJE} caracteres.`);
  return [de, mensaje, opcion(datos.forma, FORMAS), opcion(datos.papel, PAPELES), colorOpcion(datos.color, COLORES),
    colorOpcion(datos.cinta, CINTAS), opcion(datos.mono ?? 'clasico', MONOS), datos.etiqueta === true ? 1 : 0, dibujo];
}

// Sin vocales ni caracteres que se confundan al copiarlos a mano.
const ALFABETO = '23456789bcdfghjkmnpqrstvwxyz';
const aleatorio = (largo) => Array.from({ length: largo }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
// La clave es aleatoria (77 bits), así que basta un hash rápido.
const huella = (clave) => createHash('sha256').update(String(clave).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');

// Dos maneras de guardar, con las mismas consultas (SQLite):
// - un archivo, en Docker o en la compu (node:sqlite);
// - Turso, una base SQLite en internet, para Vercel, donde no se puede guardar en archivos.
// Las dos responden: uno(sql, ...valores), todos(...), correr(...) → { id }, guion(varias sentencias), cerrar().
async function abrirArchivo(archivo) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(archivo), consultas = new Map();
  const preparada = (sql) => consultas.get(sql) ?? consultas.set(sql, db.prepare(sql)).get(sql);
  // WAL: las lecturas no esperan a las escrituras. busy_timeout por si un respaldo coincide con una escritura.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000');
  return {
    uno: async (sql, ...v) => preparada(sql).get(...v),
    todos: async (sql, ...v) => preparada(sql).all(...v),
    correr: async (sql, ...v) => ({ id: Number(preparada(sql).run(...v).lastInsertRowid) }),
    guion: async (sql) => db.exec(sql),
    cerrar: () => db.close(),
    // Copia completa y consistente de la base, aunque esté en uso.
    copiar: (destino) => db.exec(`VACUUM INTO '${destino.replaceAll("'", "''")}'`),
  };
}
async function abrirTurso(url, token) {
  const { createClient } = await import('@libsql/client/web');
  const cliente = createClient({ url, authToken: token });
  const filas = (r) => r.rows.map((fila) => Object.fromEntries(r.columns.map((c, i) => [c, fila[i]])));
  const ejecutar = (sql, args) => cliente.execute({ sql, args });
  return {
    uno: async (sql, ...v) => filas(await ejecutar(sql, v))[0],
    todos: async (sql, ...v) => filas(await ejecutar(sql, v)),
    correr: async (sql, ...v) => ({ id: Number((await ejecutar(sql, v)).lastInsertRowid) }),
    guion: (sql) => cliente.executeMultiple(sql),
    cerrar: () => cliente.close(),
  };
}

async function prepararBase(db) {
  await db.guion(`CREATE TABLE IF NOT EXISTS arboles (
    id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, clave TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL, tono TEXT NOT NULL, creado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS regalos (
    id INTEGER PRIMARY KEY, de TEXT NOT NULL, mensaje TEXT NOT NULL, forma TEXT NOT NULL,
    papel TEXT NOT NULL, color TEXT NOT NULL, cinta TEXT NOT NULL,
    creado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, arbol_id INTEGER REFERENCES arboles(id));
  CREATE TABLE IF NOT EXISTS limites (clave TEXT PRIMARY KEY, n INTEGER NOT NULL, hasta INTEGER NOT NULL);`);
  const columnasDe = async (tabla) => new Set((await db.todos(`PRAGMA table_info(${tabla})`)).map((c) => c.name));
  // Los árboles anteriores a la decoración quedan con '{}' y se dibujan con la de por defecto.
  if (!(await columnasDe('arboles')).has('decoracion'))
    await db.guion("ALTER TABLE arboles ADD COLUMN decoracion TEXT NOT NULL DEFAULT '{}'");
  // La primera versión tenía un único árbol: sus regalos pasan a uno llamado ANIA.
  if (!(await columnasDe('regalos')).has('arbol_id')) {
    await db.guion('ALTER TABLE regalos ADD COLUMN arbol_id INTEGER REFERENCES arboles(id)');
    if ((await db.uno('SELECT count(*) AS n FROM regalos')).n) {
      const { id, codigo, clave } = await crearArbol(db, 'ANIA', 'nieve');
      await db.correr('UPDATE regalos SET arbol_id = ?', id);
      console.log(`Regalos anteriores movidos a /a/${codigo} · clave para abrirlos: ${clave}`);
    }
  }
  await db.guion('CREATE INDEX IF NOT EXISTS regalos_por_arbol ON regalos(arbol_id)');
  // Columnas que llegaron después: moño, etiqueta y dibujo.
  const columnas = await columnasDe('regalos');
  for (const [nombre, tipo] of [['mono', "TEXT NOT NULL DEFAULT 'clasico'"], ['etiqueta', 'INTEGER NOT NULL DEFAULT 0'], ['dibujo', 'TEXT']])
    if (!columnas.has(nombre)) await db.guion(`ALTER TABLE regalos ADD COLUMN ${nombre} ${tipo}`);
  return db;
}
async function crearArbol(db, nombre, tono, adornos = '{}') {
  const codigo = aleatorio(8), clave = aleatorio(16).replace(/(.{4})(?=.)/g, '$1-');
  const { id } = await db.correr('INSERT INTO arboles (codigo, clave, nombre, tono, decoracion) VALUES (?, ?, ?, ?, ?)',
    codigo, huella(clave), nombre, tono, adornos);
  return { id, codigo, clave };
}

// La aplicación sin el servidor: atender(req, res) sirve igual en Docker que como función de Vercel.
// archivo: base en un archivo. turso: { url, token } para la base en internet (Vercel).
// confiarProxy: detrás de un proxy (ngrok, Vercel, Caddy) la IP real viene en una cabecera; sin proxy no hay que creerla.
export function crearApp({ archivo, turso, abre, ahora = Date.now, limites = LIMITES, maxArboles = 50_000, confiarProxy = false, estaticos = true }) {
  // Se toma la última IP de X-Forwarded-For: la que agrega el proxy. Las anteriores las pudo inventar la visita.
  const ipDe = (req) => (confiarProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  const fecha = new Date(abre);
  if (Number.isNaN(fecha.getTime())) throw new Error(`ABRE no es una fecha válida: ${abre}`);
  const base = (turso?.url ? abrirTurso(turso.url, turso.token)
    : archivo ? abrirArchivo(archivo)
    : Promise.reject(new ErrorPeticion(503, 'Falta conectar la base de datos (Turso).'))).then(prepararBase);
  base.catch(() => {});                                     // el error se muestra en cada petición, no tumba el proceso
  const limitador = crearLimitador(limites, base);
  // El dibujo no va en la lista (pesaría MB al recargar cada 30 s): solo si hay uno, y se pide aparte.
  const CAJAS = 'SELECT id, forma, papel, color, cinta, mono, etiqueta FROM regalos WHERE arbol_id = ? ORDER BY id';
  const COMPLETOS = 'SELECT id, forma, papel, color, cinta, mono, etiqueta, de, mensaje, dibujo IS NOT NULL AS dibujo FROM regalos WHERE arbol_id = ? ORDER BY id';
  const esPropio = (req, arbol) => huella(req.headers.authorization?.replace(/^Bearer /, '')) === arbol.clave;

  async function atender(req, res) {
    const db = await base;
    const json = (estado, datos) => {
      res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(datos));
    };
    const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname), ip = ipDe(req);

    if (ruta === '/api/salud') return json(200, { ok: true });
    if (ruta.startsWith('/api/')) await limitador.contar('api', ip);
    if (ruta === '/api/arboles' && req.method === 'POST') {
      await limitador.contar('arboles', ip);
      const datos = await leerJson(req);
      const nombre = texto(datos?.nombre, MAX_NOMBRE, 'Escribe tu nombre.', `El nombre admite ${MAX_NOMBRE} caracteres.`);
      const tono = tonoDe(datos.tono), adornos = datos.decoracion === undefined ? '{}' : decoracion(datos.decoracion);
      if ((await db.uno('SELECT count(*) AS n FROM arboles')).n >= maxArboles) throw new ErrorPeticion(409, 'Ya no caben más árboles.');
      const { codigo, clave } = await crearArbol(db, nombre, tono, adornos);
      return json(201, { codigo, clave });
    }
    if (ruta === '/api/entrar' && req.method === 'POST') {
      await limitador.contar('entrar', ip);                 // frena a quien prueba claves al azar
      const arbol = await db.uno('SELECT codigo FROM arboles WHERE clave = ?', huella((await leerJson(req))?.clave));
      if (!arbol) throw new ErrorPeticion(404, 'Ninguna clave coincide. Revisa que esté completa.');
      return json(200, arbol);
    }
    const [, codigo, resto, idRegalo] = ruta.match(/^\/api\/arboles\/([a-z0-9]+)(\/regalos|\/decoracion|\/regalos\/(\d+)\/dibujo)?$/) ?? [];
    if (codigo) {
      const arbol = await db.uno('SELECT * FROM arboles WHERE codigo = ?', codigo);
      if (!arbol) throw new ErrorPeticion(404, 'Este árbol no existe.');
      if (!resto && req.method === 'GET') {
        const abierto = ahora() >= fecha.getTime();
        const propio = esPropio(req, arbol);
        // Remitente y mensaje solo salen del servidor para quien tiene la clave, y desde la fecha.
        const regalos = (await db.todos(abierto && propio ? COMPLETOS : CAJAS, arbol.id))
          .map((r) => ({ ...r, id: Number(r.id), etiqueta: Number(r.etiqueta) === 1, ...('dibujo' in r && { dibujo: Number(r.dibujo) === 1 }) }));
        return json(200, { nombre: arbol.nombre, tono: arbol.tono, decoracion: JSON.parse(arbol.decoracion), abre: fecha.toISOString(), abierto, propio, regalos });
      }
      if (idRegalo && req.method === 'GET') {
        if (!esPropio(req, arbol) || ahora() < fecha.getTime()) throw new ErrorPeticion(403, 'Este dibujo todavía no se puede ver.');
        const fila = await db.uno('SELECT dibujo FROM regalos WHERE id = ? AND arbol_id = ?', Number(idRegalo), arbol.id);
        const [, tipo, datos] = fila?.dibujo?.match(/^data:(image\/\w+);base64,(.*)$/) ?? [];
        if (!datos) throw new ErrorPeticion(404, 'Ese regalo no trae dibujo.');
        res.writeHead(200, { 'content-type': tipo, 'cache-control': 'private, max-age=31536000, immutable' });
        return res.end(Buffer.from(datos, 'base64'));
      }
      if (resto === '/decoracion' && req.method === 'POST') {
        await limitador.contar('decorar', ip);
        if (!esPropio(req, arbol)) throw new ErrorPeticion(403, 'Solo quien tiene la clave puede decorar este árbol.');
        const datos = await leerJson(req);
        await db.correr('UPDATE arboles SET tono = ?, decoracion = ? WHERE id = ?', tonoDe(datos?.tono), decoracion(datos?.decoracion), arbol.id);
        return json(200, { ok: true });
      }
      if (resto === '/regalos' && req.method === 'POST') {
        await limitador.contar('regalos', ip);
        const valores = validarRegalo(await leerJson(req));
        if ((await db.uno('SELECT count(*) AS n FROM regalos WHERE arbol_id = ?', arbol.id)).n >= MAX_REGALOS)
          throw new ErrorPeticion(409, 'Este árbol ya está lleno.');
        const { id } = await db.correr('INSERT INTO regalos (de, mensaje, forma, papel, color, cinta, mono, etiqueta, dibujo, arbol_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          ...valores, arbol.id);
        return json(201, { id });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ErrorPeticion(405, 'Método no permitido.');
    if (!estaticos) throw new ErrorPeticion(404, 'No encontrado.');     // en Vercel la página la sirve su CDN

    const raiz = ruta.startsWith('/vendor/') ? join(RAIZ, 'node_modules/three') : join(RAIZ, 'public');
    const relativa = normalize(ruta === '/' || /^\/a\/[^/]+$/.test(ruta) ? '/index.html' : ruta.replace(/^\/vendor/, ''));
    const archivo = await estatico(join(raiz, relativa));
    const comun = {
      'content-type': TIPOS[extname(relativa)] ?? 'application/octet-stream', etag: archivo.etag, vary: 'accept-encoding',
      'cache-control': ruta.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache',
    };
    if (req.headers['if-none-match'] === archivo.etag) { res.writeHead(304, comun); return res.end(); }
    const acepta = req.headers['accept-encoding'] ?? '';
    const [cuerpo, codificacion] = archivo.br && /\bbr\b/.test(acepta) ? [archivo.br, 'br']
      : archivo.gz && /\bgzip\b/.test(acepta) ? [archivo.gz, 'gzip'] : [archivo.cuerpo];
    res.writeHead(200, { ...comun, ...(codificacion && { 'content-encoding': codificacion }) });
    res.end(req.method === 'HEAD' ? undefined : cuerpo);
  }

  // Los archivos de la página no cambian mientras corre el servidor: se leen y comprimen una vez.
  const leidos = new Map();
  async function estatico(ruta) {
    if (leidos.has(ruta)) return leidos.get(ruta);
    const cuerpo = await readFile(ruta).catch(() => { throw new ErrorPeticion(404, 'No encontrado.'); });
    const texto = /\.(html|js|css|svg)$/.test(ruta);
    const archivo = {
      cuerpo, etag: `"${createHash('sha1').update(cuerpo).digest('base64url')}"`,
      br: texto ? brotliCompressSync(cuerpo, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9 } }) : null,
      gz: texto ? gzipSync(cuerpo, { level: 9 }) : null,
    };
    leidos.set(ruta, archivo);
    return archivo;
  }

  return {
    base,
    cerrar: () => { limitador.cerrar(); base.then((db) => db.cerrar(), () => {}); },
    atender: (req, res) => {
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('x-frame-options', 'DENY');
      return atender(req, res).catch((error) => {
      const estado = error.estado ?? (error instanceof URIError ? 400 : 500);
      if (estado === 500) console.error(error);
      if (res.headersSent) return res.destroy();
      // Si el cuerpo no se leyó entero (413), la conexión queda a medias: mejor cerrarla.
      res.writeHead(estado, {
        'content-type': 'application/json; charset=utf-8', ...(estado === 413 && { connection: 'close' }),
        ...(error.espera && { 'retry-after': String(error.espera) }),
      });
      res.end(JSON.stringify({ error: estado === 500 ? 'Error interno.' : error.message }));
      });
    },
  };
}

// El servidor de siempre (Docker o la compu), con la base en un archivo.
export function crear(opciones) {
  const app = crearApp(opciones);
  const servidor = createServer(app.atender);
  servidor.on('close', app.cerrar);
  // Copia de la base; deja solo las «guardar» más recientes.
  servidor.respaldar = async (carpeta, guardar = 8) => {
    const db = await app.base;
    mkdirSync(carpeta, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    let destino = join(carpeta, `regalos-${sello}.db`);
    for (let n = 2; existsSync(destino); n++) destino = join(carpeta, `regalos-${sello}-${n}.db`);
    db.copiar(destino);
    for (const viejo of readdirSync(carpeta).filter((n) => /^regalos-.*\.db$/.test(n)).sort().reverse().slice(guardar))
      rmSync(join(carpeta, viejo));
    return destino;
  };
  return servidor;
}

if (import.meta.main) {
  const servidor = crear({
    archivo: process.env.ARCHIVO ?? '/data/regalos.db',
    abre: process.env.ABRE ?? '2026-12-25T00:00:00-06:00',
    maxArboles: Number(process.env.MAX_ARBOLES) || 50_000,
    confiarProxy: process.env.CONFIAR_PROXY === '1',
  });
  servidor.listen(8080, () => console.log('Árbol de regalos escuchando en el puerto 8080'));
  // Respaldo al minuto de arrancar y luego cada 6 horas.
  const carpeta = process.env.RESPALDOS ?? '/data/respaldos';
  const respaldar = () => servidor.respaldar(carpeta).then((archivo) => console.log('Respaldo:', archivo), (e) => console.error('Respaldo falló:', e));
  setTimeout(respaldar, 60_000).unref();
  setInterval(respaldar, 6 * 3_600_000).unref();
  process.on('SIGTERM', () => { servidor.close(() => process.exit(0)); servidor.closeIdleConnections(); });
}
