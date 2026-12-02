import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectStructure, inspectSpecChanges, getChanges, createReview } from '../scripts/vsa-lib.mjs';

const spec = `# Módulo de prueba

## Integración y disponibilidad
Capacidad de ejemplo con dependencias explícitas; comunica su indisponibilidad y conserva los datos históricos.

## Ownership y slices
Posee su comportamiento y publica contratos mínimos. No modifica datos privados de otro módulo.

## Aceptación
La operación válida produce un resultado observable; acceso indebido y entradas inválidas son rechazados.
`;

function fixture(t, modules = ['a', 'b']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peysec-vsa-test-'));
  t.after(() => {
    const absolute = path.resolve(root);
    assert.ok(absolute.startsWith(`${path.resolve(os.tmpdir())}${path.sep}peysec-vsa-test-`));
    fs.rmSync(absolute, { recursive: true, force: true });
  });
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  write('AGENTS.md', '# Reglas de prueba');
  write('vsa.config.json', JSON.stringify({ aliases: { '@/*': ['src/*'] }, publicCompositionEntries: ['index.ts', 'server/index.ts'], moduleImports: Object.fromEntries(modules.map((name) => [name, modules.filter((other) => other !== name)])) }));
  for (const name of modules) write(`src/features/${name}/SPEC.md`, spec);
  return { root, write };
}

const codes = (root) => inspectStructure(root).errors.join('\n');
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function commit(root) {
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=Architecture Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture']);
}
function tracked(t) {
  const f = fixture(t);
  f.write('src/features/a/task.ts', 'export const amount = 1;\n');
  git(f.root, ['init', '-q']);
  commit(f.root);
  return f;
}
function checkChanges(root) {
  return inspectSpecChanges(root, inspectStructure(root), getChanges(root));
}

test('existing specs and zero source code are valid', (t) => {
  const { root } = fixture(t);
  assert.deepEqual(inspectStructure(root).errors, []);
});
test('new module without spec or allowlist fails', (t) => {
  const { root, write } = fixture(t);
  write('src/features/new-module/task.ts', 'export {};');
  assert.match(codes(root), /SPEC_MISSING/);
  assert.match(codes(root), /VSA_CONFIG/);
});
test('spec needs responsibility, availability and acceptance', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/SPEC.md', '# A\nUna descripción breve.');
  assert.match(codes(root), /SPEC_SECTION/);
});
test('private imports fail through aliases, relative paths, require and reexports', (t) => {
  for (const instruction of ["import { x } from '@/features/b/private';", "export { x } from '../b/private';", "const x = require('../b/private');", "type X = import('../b/private').X;"]) {
    const { root, write } = fixture(t);
    write('src/features/b/private.ts', 'export const x = 1; export type X = number;');
    write('src/features/a/task.ts', instruction);
    assert.match(codes(root), /VSA_INTERNAL/, instruction);
  }
});
test('comments and ordinary strings do not create false imports', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/task.ts', `// import x from '../b/private';\nconst text = "require('../b/private')"; export {};`);
  assert.equal(codes(root), '');
});
test('public contracts work, with declared dependency and no leaked implementation', (t) => {
  const { root, write } = fixture(t);
  write('src/features/b/contracts/index.ts', 'export type Result = { ok: boolean };');
  write('src/features/a/task.ts', "import type { Result } from '@/features/b/contracts';");
  assert.equal(codes(root), '');
  write('src/features/b/private.ts', 'export type Result = boolean;');
  write('src/features/b/contracts/index.ts', "export type { Result } from '../private';");
  assert.match(codes(root), /VSA_CONTRACT/);
});
test('undeclared dependency is rejected even through public contract', (t) => {
  const { root, write } = fixture(t);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vsa.config.json')));
  config.moduleImports.a = [];
  write('vsa.config.json', JSON.stringify(config));
  write('src/features/b/contracts/index.ts', 'export const x = 1;');
  write('src/features/a/task.ts', "import { x } from '../b/contracts';");
  assert.match(codes(root), /VSA_UNDECLARED/);
});
test('module dependency cycles include type-only imports', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/contracts/index.ts', 'export type A = number;');
  write('src/features/b/contracts/index.ts', 'export type B = number;');
  write('src/features/a/task.ts', "import type { B } from '../b/contracts';");
  write('src/features/b/task.ts', "import type { A } from '../a/contracts';");
  assert.match(codes(root), /VSA_CYCLE/);
});
test('platform cannot depend on business; module cannot depend on composition', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/contracts/index.ts', 'export const x = 1;');
  write('src/platform/db.ts', "import { x } from '../features/a/contracts';");
  write('src/app/composition.ts', 'export const x = 1;');
  write('src/features/b/task.ts', "import { x } from '../../app/composition';");
  assert.match(codes(root), /VSA_DIRECTION/);
});
test('composition can use public UI entries but not arbitrary internals', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/index.ts', 'export const x = 1;');
  write('src/app/main.ts', "import { x } from '../features/a';");
  assert.equal(codes(root), '');
  write('src/features/a/private.ts', 'export const x = 1;');
  write('src/app/main.ts', "import { x } from '../features/a/private';");
  assert.match(codes(root), /VSA_COMPOSITION/);
});
test('transitive client-to-server access and node builtins fail', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/ui/panel.ts', "import '../helper';");
  write('src/features/a/helper.ts', "import './server/key';");
  write('src/features/a/server/key.ts', 'export const secret = 1;');
  assert.match(codes(root), /VSA_CLIENT_SERVER/);
  write('src/features/a/helper.ts', "import fs from 'node:fs';");
  assert.match(codes(root), /VSA_CLIENT_SERVER/);
});
test('erased type-only references do not count as server runtime in a client', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/server/types.ts', 'export type Shape = { id: string };');
  write('src/features/a/ui/panel.ts', "import type { Shape } from '../server/types'; export type View = Shape;");
  assert.equal(codes(root), '');
});
test('JSON secrets in server directories cannot enter a client through imports', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/server/config.json', '{"example":"not-a-real-secret"}');
  write('src/features/a/ui/panel.ts', "import config from '../server/config.json';");
  assert.match(codes(root), /VSA_CLIENT_SERVER/);
});
test('dynamic imports must be literal and syntax errors are surfaced', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/task.ts', 'const p = "x"; import(p);');
  assert.match(codes(root), /VSA_DYNAMIC_IMPORT/);
  write('src/features/a/task.ts', 'export const = ;');
  assert.match(codes(root), /VSA_PARSE/);
});
test('tsconfig aliases are resolved, missing imports fail', (t) => {
  const { root, write } = fixture(t);
  write('tsconfig.json', JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '#b/*': ['src/features/b/*'] } } }));
  write('src/features/b/private.ts', 'export const x = 1;');
  write('src/features/a/task.ts', "import { x } from '#b/private';");
  assert.match(codes(root), /VSA_INTERNAL/);
  write('src/features/a/task.ts', "import './missing';");
  assert.match(codes(root), /VSA_UNRESOLVED/);
});
test('nested specs must be linked and unsupported languages cannot silently pass', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/sub/SPEC.md', spec);
  write('src/features/a/task.vue', '<template/>');
  assert.match(codes(root), /SPEC_SUBMODULE/);
  assert.match(codes(root), /VSA_LANGUAGE/);
  write('src/features/a/SPEC.md', `${spec}\n[Submódulo](sub/SPEC.md)\n`);
  fs.unlinkSync(path.join(root, 'src/features/a/task.vue'));
  assert.equal(codes(root), '');
});
test('duplicate specs and broken local documentation links fail', (t) => {
  const { root, write } = fixture(t);
  write('docs/specs/a.md', '# Copia');
  write('README.md', '[No existe](missing.md)');
  assert.match(codes(root), /SPEC_DUPLICATE/);
  assert.match(codes(root), /DOC_LINK/);
});
test('Git detects untracked implementation and ignores whitespace-only spec updates', (t) => {
  const { root, write } = tracked(t);
  write('src/features/a/new-task.ts', 'export const y = 2;');
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_REVIEW/);
  write('src/features/a/SPEC.md', `${spec}\n\n`);
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_REVIEW/);
  write('src/features/a/SPEC.md', `${spec}\nLa nueva operación produce dos unidades.\n`);
  assert.deepEqual(checkChanges(root).errors, []);
});
test('non-behavioral review is accepted only for exact sources, spec and changeset', (t) => {
  const { root, write } = tracked(t);
  write('src/features/a/task.ts', 'export const amount = 1; // Refactor sin cambio de comportamiento\n');
  const record = createReview(root, 'a', 'Se cambia únicamente documentación interna sin alterar el comportamiento observable.', 'Pruebas de comportamiento existentes ejecutadas.');
  write('src/features/a/SPEC_REVIEW.json', JSON.stringify(record));
  assert.deepEqual(checkChanges(root).errors, []);
  write('src/features/a/task.ts', fs.readFileSync(path.join(root, 'src/features/a/task.ts'), 'utf8').replace(/\n/g, '\r\n'));
  write('src/features/a/SPEC.md', spec.replace(/\n/g, '\r\n'));
  assert.deepEqual(checkChanges(root).errors, [], 'review hashes are portable across Windows/Linux line endings');
  write('src/features/a/task.ts', 'export const amount = 4;');
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_REVIEW/);
});
test('changed public contract also requires reviewing its actual consumer', (t) => {
  const { root, write } = tracked(t);
  write('src/features/b/contracts/index.ts', 'export type B = number;');
  write('src/features/a/task.ts', "import type { B } from '../b/contracts';");
  commit(root);
  write('src/features/b/contracts/index.ts', 'export type B = string;');
  write('src/features/b/SPEC.md', `${spec}\nContrato B ahora es texto.\n`);
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_REVIEW: a/);
});
test('new module does not require pre-existing baseline; tests alone do not force spec edits', (t) => {
  const { root, write } = tracked(t);
  write('src/features/a/task.test.ts', 'export const testCase = true;');
  assert.deepEqual(checkChanges(root).errors, []);
  assert.throws(() => getChanges(root, 'non-existent-base-for-test'), /./);
  const initial = inspectSpecChanges(root, inspectStructure(root), getChanges(root, 'EMPTY'));
  assert.deepEqual(initial.errors, []);
});
test('nested implementation updates require updating its own nested spec', (t) => {
  const { root, write } = tracked(t);
  write('src/features/a/sub/SPEC.md', spec);
  write('src/features/a/SPEC.md', `${spec}\n[Submódulo](sub/SPEC.md)\n`);
  write('src/features/a/sub/task.ts', 'export const x = 1;');
  commit(root);
  write('src/features/a/sub/task.ts', 'export const x = 2;');
  write('src/features/a/SPEC.md', `${spec}\n[Submódulo](sub/SPEC.md)\nSe actualiza la capacidad.\n`);
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_SUBMODULE_REVIEW/);
  fs.unlinkSync(path.join(root, 'src/features/a/sub/task.ts'));
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_SUBMODULE_REVIEW/, 'deleted implementation still requires nested spec review');
});
test('Git changes are scoped correctly when the project lives in a parent repository', (t) => {
  const { root, write } = fixture(t);
  // Turn the fixture into the same parent-repository layout as pey/peysec.
  git(root, ['init', '-q']);
  write('project with spaces/README.md', '# Subproyecto');
  commit(root);
  write('project with spaces/new file.md', '# Cambio');
  write('unrelated.md', '# Otro proyecto');
  const changes = getChanges(path.join(root, 'project with spaces'));
  assert.deepEqual(changes.changed, ['new file.md']);
});
test('removing a module requires updating its architectural decision', (t) => {
  const { root, write } = tracked(t);
  write('docs/DECISIONS.md', '# Decisiones\nVersión inicial.');
  commit(root);
  fs.unlinkSync(path.join(root, 'src/features/a/task.ts'));
  fs.unlinkSync(path.join(root, 'src/features/a/SPEC.md'));
  fs.rmdirSync(path.join(root, 'src/features/a'));
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vsa.config.json')));
  delete config.moduleImports.a;
  config.moduleImports.b = [];
  write('vsa.config.json', JSON.stringify(config));
  assert.match(checkChanges(root).errors.join('\n'), /SPEC_REMOVAL/);
  write('docs/DECISIONS.md', '# Decisiones\nRetirada de a; datos y consumidores resueltos según política.');
  assert.deepEqual(checkChanges(root).errors, []);
});
test('existing relative static styles and images are allowed but missing or escaping assets fail', (t) => {
  const { root, write } = fixture(t);
  write('src/features/a/theme.css', ':root { color: black; }');
  write('src/features/a/task.ts', "import './theme.css';");
  assert.equal(codes(root), '');
  write('src/features/a/task.ts', "import './missing.css';");
  assert.match(codes(root), /VSA_UNRESOLVED/);
  write('src/features/a/task.ts', "import '../../../../outside.svg';");
  assert.match(codes(root), /VSA_OUTSIDE/);
  write('src/features/b/private.css', ':root { color: red; }');
  write('src/features/a/task.ts', "import '../b/private.css';");
  assert.match(codes(root), /VSA_INTERNAL/);
});
