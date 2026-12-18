# Árboles de regalos de ANIA

Cada persona crea su árbol y comparte el enlace. Los demás le dejan regalos con un mensaje, y solo quien tiene
la clave del árbol puede abrirlos, a partir del 25 de diciembre.

## Levantarlo

```bash
docker compose up -d
```

Queda en <http://localhost:8090>. El mismo comando reconstruye la imagen si cambió el código.

## Ajustes

Van en un archivo `.env` junto a `compose.yaml`; después, repite el comando.

| Variable | Por defecto | Para qué |
|---|---|---|
| `BIND` | `127.0.0.1` | Con `0.0.0.0`, el resto de la red puede entrar. Comparte los enlaces entrando por la IP o el nombre del equipo, no por `localhost` |
| `PUERTO` | `8090` | Puerto en tu equipo |
| `ABRE` | `2026-12-25T00:00:00-06:00` | Cuándo se pueden leer los mensajes |

## Datos

Los regalos se guardan en SQLite, en el volumen `regalos_datos`. `docker compose down` los conserva;
**`docker compose down -v` los borra**.

No hay cuentas. Al crear un árbol se genera una clave, que queda guardada en ese navegador y sirve para entrar
desde otro. El servidor solo guarda su hash, así que **una clave perdida no se puede recuperar**. Cualquiera con el
enlace puede dejar regalos. Quien administra el servidor puede leer los mensajes en la base de datos.

## Qué tiene

- **Decorar el árbol** (solo quien tiene la clave): color con rueda, forma, adornos (esferas, estrellas, campanas,
  bastones, copos, corazones), combinaciones de colores, texturas, luces con brillo, punta, guirnalda, nieve y
  escenario (noche, montañas, pueblo, bosque, aurora). Se guarda en `arboles.decoracion` como JSON; el catálogo y su
  validación están en `public/catalogo.js`, que comparten el servidor y el navegador.
- **Dejar un regalo** (cualquiera con el enlace): forma, papel, color y cinta (también con rueda), moño, etiqueta
  «Para …», mensaje y un dibujo con stickers. El dibujo se guarda como imagen PNG o WebP en `regalos.dibujo`.
- Los regalos se apilan en columnas de hasta 3 alrededor del árbol.
- Los escenarios están en `public/fondos.js` y el árbol 3D en `public/escena.js` (three.js).

## Rendimiento

No hay resplandor de pantalla completa (bloom): las luces llevan un halo propio, que es mucho más barato. Si va lento,
la página baja la resolución sola, y sin tarjeta gráfica arranca en la calidad más baja.

- `?fps` muestra cuadros por segundo, el escalón de calidad y la gráfica que usa el navegador.
- `?calidad=0` … `?calidad=3` deja fijo un escalón, para comparar.

## En Vercel

Vercel no guarda archivos, así que ahí la base vive en **Turso** (SQLite en internet). El mismo código sirve para los dos:

- `api/servidor.js` es la función que atiende `/api/*`; `vercel.json` le manda esas rutas y `/a/:codigo` a `index.html`.
- `npm run build` copia three.js a `public/vendor/`, y Vercel sirve `public/` tal cual.
- Variables: `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` (las pone Vercel al conectar Turso desde *Storage*).
  Opcionales: `ABRE` y `MAX_ARBOLES`. Sin Turso, la API responde 503.
- Los límites por persona se cuentan en la base (tabla `limites`), porque Vercel corre varias copias a la vez.
- Para probar contra un Turso local: `docker run -p 8095:8080 ghcr.io/tursodatabase/libsql-server` y
  `PRUEBA_TURSO=http://127.0.0.1:8095 npm test`.

## Para publicarlo

- **Límites por persona (IP):** 100 árboles por hora, 300 regalos cada 10 min, 100 intentos de clave cada 10 min y
  3000 peticiones por minuto. Son holgados porque en una oficina todos comparten la misma IP. Pasado eso responde 429 con `Retry-After`. Se ajustan en `LIMITES` de `servidor.js`.
- **`CONFIAR_PROXY=1`** solo si hay un proxy delante (ngrok, Cloudflare Tunnel, Caddy…): toma la IP real de la última
  entrada de `X-Forwarded-For`. Sin proxy déjalo en 0, o cualquiera podría inventarse la IP.
- **`MAX_ARBOLES`** (50 000 por defecto) y 300 regalos por árbol.
- **Respaldos:** al minuto de arrancar y cada 6 horas se copia la base a `/data/respaldos` (quedan los 8 últimos).
  Están en el mismo volumen, así que conviene sacarlos de vez en cuando:
  `docker compose cp regalos:/data/respaldos ./respaldos`.
- Los dibujos no van en la lista del árbol: se piden uno por uno en `/api/arboles/:codigo/regalos/:id/dibujo`
  (solo con la clave y desde la fecha de apertura).
- Los archivos de la página salen comprimidos (brotli o gzip) y con ETag. Una visita nueva baja unos 590 KB.

Prueba de carga (contenedor con 1 CPU y 1 GB, cada visita con su IP: baja la página, deja un regalo, la mitad con
dibujo, y revisa el árbol cada 5–7 s): con 1000 visitas a la vez las respuestas tardan 1–2 ms (95 %: 10 ms), sin
errores y con 40 MB de memoria. Con 3000 llegando en los mismos 5 s el servidor usó ~12 % del núcleo.

## Pruebas

`node --test` (Node 24 o posterior).

three.js se usa bajo licencia MIT. Logotipo y tipografías: kit de marca de ANIA.
