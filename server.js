import { createHash, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants as zlib } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { extname, join, normalize } from 'node:path';
import {
  FORMAS, PAPELES, COLORES, CINTAS, MONOS, TONOS, esHex, validarDecoracion, MAX_NOMBRE, MAX_DE, MAX_MENSAJE, MAX_DIBUJO,
} from './public/catalogo.js';

const RAIZ = import.meta.dirname;
const MAX_CUERPO = 400_000;   // cabe un dibujo
const MAX_REGALOS = 300;
// Límites por persona (dirección IP): [cuántas veces, en cuánto tiempo]. «api» cuenta toda petición a /api.
export const LIMITES = {
  arboles: [10, 3_600_000], regalos: [40, 600_000], entrar: [20, 600_000], decorar: [120, 600_000], api: [600, 60_000],
};
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

class ErrorPeticion extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}

// Contadores en memoria por ventana fija de tiempo. Se reinician si el servidor se reinicia, lo cual basta aquí.
function crearLimitador(limites) {
  const cuentas = new Map();
  const limpieza = setInterval(() => {
    const ahora = Date.now();
    for (const [clave, c] of cuentas) if (c.hasta <= ahora) cuentas.delete(clave);
  }, 60_000);
  limpieza.unref();
  return {
    contar(tipo, ip) {
      const [maximo, ventana] = limites[tipo], ahora = Date.now(), clave = `${tipo}:${ip}`;
      let c = cuentas.get(clave);
      if (!c || c.hasta <= ahora) cuentas.set(clave, c = { n: 0, hasta: ahora + ventana });
      if (++c.n > maximo)
        throw Object.assign(new ErrorPeticion(429, 'Demasiados intentos seguidos. Espera unos minutos.'), { espera: Math.ceil((c.hasta - ahora) / 1000) });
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

function abrirBase(archivo) {
  const db = new DatabaseSync(archivo);
  // WAL: las lecturas no esperan a las escrituras. busy_timeout por si un respaldo coincide con una escritura.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000');
  db.exec(`CREATE TABLE IF NOT EXISTS arboles (
    id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, clave TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL, tono TEXT NOT NULL, creado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS regalos (
    id INTEGER PRIMARY KEY, de TEXT NOT NULL, mensaje TEXT NOT NULL, forma TEXT NOT NULL,
    papel TEXT NOT NULL, color TEXT NOT NULL, cinta TEXT NOT NULL,
    creado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, arbol_id INTEGER REFERENCES arboles(id))`);
  // Los árboles anteriores a la decoración quedan con '{}' y se dibujan con la de por defecto.
  if (!db.prepare('PRAGMA table_info(arboles)').all().some((c) => c.name === 'decoracion'))
    db.exec("ALTER TABLE arboles ADD COLUMN decoracion TEXT NOT NULL DEFAULT '{}'");
  const insertar = db.prepare('INSERT INTO arboles (codigo, clave, nombre, tono, decoracion) VALUES (?, ?, ?, ?, ?)');
  const crearArbol = (nombre, tono, adornos = '{}') => {
    const codigo = aleatorio(8), clave = aleatorio(16).replace(/(.{4})(?=.)/g, '$1-');
    const { lastInsertRowid } = insertar.run(codigo, huella(clave), nombre, tono, adornos);
    return { id: lastInsertRowid, codigo, clave };
  };
  // La primera versión tenía un único árbol: sus regalos pasan a uno llamado ANIA.
  if (!db.prepare('PRAGMA table_info(regalos)').all().some((c) => c.name === 'arbol_id')) {
    db.exec('BEGIN; ALTER TABLE regalos ADD COLUMN arbol_id INTEGER REFERENCES arboles(id)');
    if (db.prepare('SELECT count(*) AS n FROM regalos').get().n) {
      const { id, codigo, clave } = crearArbol('ANIA', 'nieve');
      db.prepare('UPDATE regalos SET arbol_id = ?').run(id);
      console.log(`Regalos anteriores movidos a /a/${codigo} · clave para abrirlos: ${clave}`);
    }
    db.exec('COMMIT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS regalos_por_arbol ON regalos(arbol_id)');
  // Columnas que llegaron después: moño, etiqueta y dibujo.
  const columnas = new Set(db.prepare('PRAGMA table_info(regalos)').all().map((c) => c.name));
  for (const [nombre, tipo] of [['mono', "TEXT NOT NULL DEFAULT 'clasico'"], ['etiqueta', 'INTEGER NOT NULL DEFAULT 0'], ['dibujo', 'TEXT']])
    if (!columnas.has(nombre)) db.exec(`ALTER TABLE regalos ADD COLUMN ${nombre} ${tipo}`);
  return { db, crearArbol };
}

// confiarProxy: detrás de un proxy (ngrok, Cloudflare, Caddy) la IP real viene en una cabecera; sin proxy no hay que creerla.
export function crear({ archivo, abre, ahora = Date.now, limites = LIMITES, maxArboles = 50_000, confiarProxy = false }) {
  const limitador = crearLimitador(limites);
  // Se toma la última IP de X-Forwarded-For: la que agrega el proxy. Las anteriores las pudo inventar la visita.
  const ipDe = (req) => (confiarProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  const fecha = new Date(abre);
  if (Number.isNaN(fecha.getTime())) throw new Error(`ABRE no es una fecha válida: ${abre}`);
  const { db, crearArbol } = abrirBase(archivo);
  const porCodigo = db.prepare('SELECT * FROM arboles WHERE codigo = ?');
  const porClave = db.prepare('SELECT codigo FROM arboles WHERE clave = ?');
  const contarArboles = db.prepare('SELECT count(*) AS n FROM arboles');
  const cajas = db.prepare('SELECT id, forma, papel, color, cinta, mono, etiqueta FROM regalos WHERE arbol_id = ? ORDER BY id');
  // El dibujo no va en la lista (pesaría MB al recargar cada 30 s): solo si hay uno, y se pide aparte.
  const completos = db.prepare('SELECT id, forma, papel, color, cinta, mono, etiqueta, de, mensaje, dibujo IS NOT NULL AS dibujo FROM regalos WHERE arbol_id = ? ORDER BY id');
  const dibujoDe = db.prepare('SELECT dibujo FROM regalos WHERE id = ? AND arbol_id = ?');
  const contar = db.prepare('SELECT count(*) AS n FROM regalos WHERE arbol_id = ?');
  const insertar = db.prepare('INSERT INTO regalos (de, mensaje, forma, papel, color, cinta, mono, etiqueta, dibujo, arbol_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

  const cambiarDecoracion = db.prepare('UPDATE arboles SET tono = ?, decoracion = ? WHERE id = ?');
  const esPropio = (req, arbol) => huella(req.headers.authorization?.replace(/^Bearer /, '')) === arbol.clave;

  async function atender(req, res) {
    const json = (estado, datos) => {
      res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(datos));
    };
    const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname), ip = ipDe(req);

    if (ruta === '/api/salud') return json(200, { ok: true });
    if (ruta.startsWith('/api/')) limitador.contar('api', ip);
    if (ruta === '/api/arboles' && req.method === 'POST') {
      limitador.contar('arboles', ip);
      const datos = await leerJson(req);
      const nombre = texto(datos?.nombre, MAX_NOMBRE, 'Escribe tu nombre.', `El nombre admite ${MAX_NOMBRE} caracteres.`);
      const tono = tonoDe(datos.tono), adornos = datos.decoracion === undefined ? '{}' : decoracion(datos.decoracion);
      if (contarArboles.get().n >= maxArboles) throw new ErrorPeticion(409, 'Ya no caben más árboles.');
      const { codigo, clave } = crearArbol(nombre, tono, adornos);
      return json(201, { codigo, clave });
    }
    if (ruta === '/api/entrar' && req.method === 'POST') {
      limitador.contar('entrar', ip);                       // frena a quien prueba claves al azar
      const arbol = porClave.get(huella((await leerJson(req))?.clave));
      if (!arbol) throw new ErrorPeticion(404, 'Ninguna clave coincide. Revisa que esté completa.');
      return json(200, arbol);
    }
    const [, codigo, resto, idRegalo] = ruta.match(/^\/api\/arboles\/([a-z0-9]+)(\/regalos|\/decoracion|\/regalos\/(\d+)\/dibujo)?$/) ?? [];
    if (codigo) {
      const arbol = porCodigo.get(codigo);
      if (!arbol) throw new ErrorPeticion(404, 'Este árbol no existe.');
      if (!resto && req.method === 'GET') {
        const abierto = ahora() >= fecha.getTime();
        const propio = esPropio(req, arbol);
        // Remitente y mensaje solo salen del servidor para quien tiene la clave, y desde la fecha.
        const regalos = (abierto && propio ? completos : cajas).all(arbol.id)
          .map((r) => ({ ...r, etiqueta: r.etiqueta === 1, ...('dibujo' in r && { dibujo: r.dibujo === 1 }) }));
        return json(200, { nombre: arbol.nombre, tono: arbol.tono, decoracion: JSON.parse(arbol.decoracion), abre: fecha.toISOString(), abierto, propio, regalos });
      }
      if (idRegalo && req.method === 'GET') {
        if (!esPropio(req, arbol) || ahora() < fecha.getTime()) throw new ErrorPeticion(403, 'Este dibujo todavía no se puede ver.');
        const [, tipo, datos] = dibujoDe.get(Number(idRegalo), arbol.id)?.dibujo?.match(/^data:(image\/\w+);base64,(.*)$/) ?? [];
        if (!datos) throw new ErrorPeticion(404, 'Ese regalo no trae dibujo.');
        res.writeHead(200, { 'content-type': tipo, 'cache-control': 'private, max-age=31536000, immutable' });
        return res.end(Buffer.from(datos, 'base64'));
      }
      if (resto === '/decoracion' && req.method === 'POST') {
        limitador.contar('decorar', ip);
        if (!esPropio(req, arbol)) throw new ErrorPeticion(403, 'Solo quien tiene la clave puede decorar este árbol.');
        const datos = await leerJson(req);
        cambiarDecoracion.run(tonoDe(datos?.tono), decoracion(datos?.decoracion), arbol.id);
        return json(200, { ok: true });
      }
      if (resto === '/regalos' && req.method === 'POST') {
        limitador.contar('regalos', ip);
        const valores = validarRegalo(await leerJson(req));
        if (contar.get(arbol.id).n >= MAX_REGALOS) throw new ErrorPeticion(409, 'Este árbol ya está lleno.');
        return json(201, { id: Number(insertar.run(...valores, arbol.id).lastInsertRowid) });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ErrorPeticion(405, 'Método no permitido.');

    const base = ruta.startsWith('/vendor/') ? join(RAIZ, 'node_modules/three') : join(RAIZ, 'public');
    const relativa = normalize(ruta === '/' || /^\/a\/[^/]+$/.test(ruta) ? '/index.html' : ruta.replace(/^\/vendor/, ''));
    const archivo = await estatico(join(base, relativa));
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
  const estaticos = new Map();
  async function estatico(ruta) {
    if (estaticos.has(ruta)) return estaticos.get(ruta);
    const cuerpo = await readFile(ruta).catch(() => { throw new ErrorPeticion(404, 'No encontrado.'); });
    const texto = /\.(html|js|css|svg)$/.test(ruta);
    const archivo = {
      cuerpo, etag: `"${createHash('sha1').update(cuerpo).digest('base64url')}"`,
      br: texto ? brotliCompressSync(cuerpo, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9 } }) : null,
      gz: texto ? gzipSync(cuerpo, { level: 9 }) : null,
    };
    estaticos.set(ruta, archivo);
    return archivo;
  }

  const servidor = createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    atender(req, res).catch((error) => {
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
  });
  servidor.on('close', () => { limitador.cerrar(); db.close(); });
  // Copia completa y consistente de la base, aunque esté en uso; deja solo las «guardar» más recientes.
  servidor.respaldar = (carpeta, guardar = 8) => {
    mkdirSync(carpeta, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    let destino = join(carpeta, `regalos-${sello}.db`);
    for (let n = 2; existsSync(destino); n++) destino = join(carpeta, `regalos-${sello}-${n}.db`);
    db.exec(`VACUUM INTO '${destino.replaceAll("'", "''")}'`);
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
  const respaldar = () => { try { console.log('Respaldo:', servidor.respaldar(carpeta)); } catch (e) { console.error('Respaldo falló:', e); } };
  setTimeout(respaldar, 60_000).unref();
  setInterval(respaldar, 6 * 3_600_000).unref();
  process.on('SIGTERM', () => { servidor.close(() => process.exit(0)); servidor.closeIdleConnections(); });
}
