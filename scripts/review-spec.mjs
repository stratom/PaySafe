import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReview } from './vsa-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const [moduleName, ...args] = process.argv.slice(2);
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    if (!['--reason', '--verification', '--base'].includes(args[index]) || !args[index + 1]) throw new Error('Uso: npm run spec:review -- modulo --reason "motivo sin cambio funcional" --verification "validación realizada" [--base referencia]');
    options[args[index]] = args[index + 1];
  }
  const result = createReview(root, moduleName ?? '', options['--reason'], options['--verification'], options['--base']);
  fs.writeFileSync(path.join(root, 'src/features', moduleName, 'SPEC_REVIEW.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Revisión no funcional registrada para ${moduleName}. No acredita automáticamente que las pruebas indicadas se hayan ejecutado. Incluye el archivo en el cambio.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
