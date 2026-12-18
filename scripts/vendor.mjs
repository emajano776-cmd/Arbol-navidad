// Para Vercel: copia a public/vendor/ las partes de three.js que usa la página
// (en Docker las sirve servidor.js directo desde node_modules).
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const raiz = join(import.meta.dirname, '..'), origen = join(raiz, 'node_modules/three'), destino = join(raiz, 'public/vendor');
const ARCHIVOS = ['build/three.module.js', 'build/three.core.js', 'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/environments/RoomEnvironment.js', 'examples/jsm/math/MeshSurfaceSampler.js', 'examples/jsm/utils/BufferGeometryUtils.js'];
rmSync(destino, { recursive: true, force: true });
for (const archivo of ARCHIVOS) cpSync(join(origen, archivo), join(destino, archivo));
console.log(`three.js copiado a public/vendor (${ARCHIVOS.length} archivos)`);
