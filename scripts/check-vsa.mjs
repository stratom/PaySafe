import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectStructure, inspectSpecChanges, getChanges } from './vsa-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const args = process.argv.slice(2);
  const known = new Set(['--structure-only', '--base', '--ci']);
  for (let index = 0; index < args.length; index++) {
    if (!known.has(args[index])) throw new Error(`Argumento desconocido: ${args[index]}`);
    if (args[index] === '--base' && !args[++index]) throw new Error('--base requiere una referencia.');
  }
  const baseIndex = args.indexOf('--base');
  let base = baseIndex >= 0 ? args[baseIndex + 1] : undefined;
  if (args.includes('--ci')) {
    if (args.includes('--structure-only')) throw new Error('CI no admite omitir revisión de cambios.');
    base ??= process.env.VSA_BASE_SHA;
    if (!base) throw new Error('CI requiere --base o VSA_BASE_SHA; no se omite la revisión silenciosamente.');
    if (/^0+$/.test(base)) base = 'EMPTY';
  }
  const structure = inspectStructure(root);
  const errors = [...structure.errors];
  let affected = [];
  if (!args.includes('--structure-only')) {
    const changes = getChanges(root, base);
    const review = inspectSpecChanges(root, structure, changes);
    errors.push(...review.errors);
    affected = review.affected;
    console.log(`Base de revisión: ${changes.baseline}; ${changes.changed.length} archivos cambiados.`);
  }
  if (errors.length) {
    console.error(errors.map((error) => `ERROR ${error}`).join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`VSA OK: ${structure.modules.length} módulos, ${structure.sourceFiles.length} archivos JS/TS; ${affected.length} módulos revisados por cambios.`);
    console.log('La conformidad semántica con reglas de negocio requiere pruebas y revisión humana.');
  }
} catch (error) {
  console.error(`ERROR ${error.message}`);
  process.exitCode = 1;
}
