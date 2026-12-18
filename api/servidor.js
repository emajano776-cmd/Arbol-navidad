// Función de Vercel: atiende todo lo que empieza con /api. La página (public/) la sirve el CDN de Vercel.
// Necesita una base Turso: TURSO_DATABASE_URL y TURSO_AUTH_TOKEN (las pone Vercel al conectar Turso).
import { crearApp } from '../servidor.js';

const app = crearApp({
  turso: { url: process.env.TURSO_DATABASE_URL, token: process.env.TURSO_AUTH_TOKEN },
  abre: process.env.ABRE || '2026-12-25T00:00:00-06:00',
  maxArboles: Number(process.env.MAX_ARBOLES) || 50_000,
  confiarProxy: true,          // Vercel pone la IP real de la visita en X-Forwarded-For
  estaticos: false,
});

export default function (req, res) {
  // vercel.json reescribe /api/<ruta> → /api/servidor?ruta=<ruta>; se recupera la ruta original.
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/servidor') req.url = `/api/${url.searchParams.get('ruta') ?? ''}`;
  return app.atender(req, res);
}
