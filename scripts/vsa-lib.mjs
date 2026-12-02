import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import ts from 'typescript';

const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const unsupportedSource = /\.(?:vue|svelte|py|go|cs|java|rs|php)$/i;
const ignored = new Set(['node_modules', '.git', '.cache', 'coverage', 'dist', 'build']);
const posix = (value) => value.split(path.sep).join('/');
const read = (file) => fs.readFileSync(file, 'utf8');
const exists = (file) => fs.existsSync(file);
const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');
const normalizeLines = (value) => value === null ? null : value.replace(/\r\n/g, '\n');
const normalizeSpec = (value) => value.replace(/\s+/g, ' ').trim();
const production = (file) => sourcePattern.test(file) && !/(?:^|\/)(?:tests?|__tests__|fixtures)(?:\/|$)|\.(?:test|spec)\.[^/]+$|\.d\.[cm]?ts$/i.test(file);

export function walk(root) {
  if (!exists(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (ignored.has(entry.name)) return [];
    const file = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`No se analizan enlaces simbólicos: ${file}`);
    return entry.isDirectory() ? walk(file) : [file];
  }).sort();
}

function owner(file) {
  return /^src\/features\/([^/]+)\//.exec(file)?.[1];
}

function sourceHash(root, moduleName) {
  const files = walk(path.join(root, 'src/features', moduleName))
    .map((file) => posix(path.relative(root, file))).filter(production);
  return digest(JSON.stringify(files.map((file) => [file, normalizeLines(read(path.join(root, file)))])));
}

export function reviewFingerprint(root, moduleName) {
  return {
    sourceSha256: sourceHash(root, moduleName),
    specSha256: digest(normalizeLines(read(path.join(root, 'src/features', moduleName, 'SPEC.md')))),
  };
}

function cycleErrors(graph) {
  const visiting = new Set();
  const visited = new Set();
  const result = [];
  function visit(node, trail) {
    if (visiting.has(node)) {
      result.push(`VSA_CYCLE: ${[...trail.slice(trail.indexOf(node)), node].join(' -> ')}`);
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of graph.get(node) ?? []) visit(next, [...trail, node]);
    visiting.delete(node);
    visited.add(node);
  }
  for (const node of graph.keys()) visit(node, []);
  return result;
}

function importsOf(source, errors, file) {
  const result = [];
  const add = (argument, node, runtime = true) => {
    if (argument && ts.isStringLiteralLike(argument)) result.push({ specifier: argument.text, node, runtime });
    else errors.push(`VSA_DYNAMIC_IMPORT: ${file}; usa rutas literales auditables para import/require.`);
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier) {
      const clause = node.importClause;
      const onlyTypes = clause?.isTypeOnly || (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((binding) => binding.isTypeOnly));
      add(node.moduleSpecifier, node, !onlyTypes);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const onlyTypes = node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length > 0 && node.exportClause.elements.every((binding) => binding.isTypeOnly));
      add(node.moduleSpecifier, node, !onlyTypes);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression, node, !node.isTypeOnly);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal, node, false);
    else if (ts.isCallExpression(node)) {
      const target = node.expression;
      if (target.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(target) && target.text === 'require')) add(node.arguments[0], node);
      else if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression) && target.expression.text === 'require' && target.name.text === 'resolve') add(node.arguments[0], node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}

export function inspectStructure(root) {
  const errors = [];
  const config = JSON.parse(read(path.join(root, 'vsa.config.json')));
  const files = walk(root);
  const moduleRoot = path.join(root, 'src/features');
  const modules = exists(moduleRoot) ? fs.readdirSync(moduleRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
  const allModules = new Set(modules);
  const graph = new Map(modules.map((moduleName) => [moduleName, new Set()]));
  const consumers = new Map(modules.map((moduleName) => [moduleName, new Set()]));
  if (!exists(path.join(root, 'AGENTS.md'))) errors.push('VSA_AGENTS: falta AGENTS.md general.');
  for (const moduleName of modules) {
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(moduleName)) errors.push(`VSA_NAME: nombre de módulo inválido ${moduleName}.`);
    if (!Array.isArray(config.moduleImports?.[moduleName])) errors.push(`VSA_CONFIG: declara moduleImports.${moduleName} en vsa.config.json (puede ser []).`);
    const spec = path.join(moduleRoot, moduleName, 'SPEC.md');
    if (!exists(spec)) { errors.push(`SPEC_MISSING: ${moduleName}/SPEC.md.`); continue; }
    const body = read(spec);
    for (const [label, pattern] of [
      ['título', /^#\s+\S/m],
      ['integración/disponibilidad', /^##\s+Integración y disponibilidad\s*$/mi],
      ['responsabilidad', /^##\s+.*(?:Ownership|Responsabilidad|Alcance)/mi],
      ['aceptación', /^##\s+.*(?:Aceptación|Verificación)/mi],
    ]) if (!pattern.test(body)) errors.push(`SPEC_SECTION: ${moduleName}/SPEC.md necesita ${label}.`);
    if (body.trim().length < 200) errors.push(`SPEC_EMPTY: ${moduleName}/SPEC.md no contiene una especificación suficiente.`);
    for (const dep of config.moduleImports?.[moduleName] ?? []) {
      if (!allModules.has(dep) || dep === moduleName) errors.push(`VSA_CONFIG: dependencia inválida ${moduleName} -> ${dep}.`);
    }
    // A submodule spec is optional, but when present its parent must link to it.
    const nested = walk(path.join(moduleRoot, moduleName)).filter((file) => path.basename(file) === 'SPEC.md' && file !== spec);
    for (const child of nested) {
      let parentDir = path.dirname(path.dirname(child));
      while (parentDir !== path.dirname(spec) && !exists(path.join(parentDir, 'SPEC.md'))) parentDir = path.dirname(parentDir);
      const parent = path.join(parentDir, 'SPEC.md');
      const expected = posix(path.relative(parentDir, child));
      const links = [...read(parent).matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1].replace(/^\.\//, ''));
      if (!links.includes(expected)) errors.push(`SPEC_SUBMODULE: ${posix(path.relative(root, parent))} debe enlazar ${expected}.`);
    }
  }
  for (const configured of Object.keys(config.moduleImports ?? {})) {
    if (!allModules.has(configured)) errors.push(`VSA_CONFIG: módulo configurado ausente ${configured}; actualiza configuración y decisión de retirada.`);
  }
  for (const file of files) {
    const relative = posix(path.relative(root, file));
    if (/^docs\/specs\/.*\.md$/i.test(relative)) errors.push(`SPEC_DUPLICATE: mueve ${relative} al SPEC.md del módulo.`);
    if (relative.startsWith('src/') && unsupportedSource.test(relative)) errors.push(`VSA_LANGUAGE: añade analizador para ${relative} antes de incorporarlo; cobertura actual JS/TS.`);
    if (relative.startsWith('src/features/') && sourcePattern.test(file) && !owner(relative)) errors.push(`VSA_PLACEMENT: ${relative} debe pertenecer a un módulo.`);
    if (!file.endsWith('.md')) continue;
    for (const match of read(file).matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1].replace(/^<|>$/g, '').split('#')[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      if (!exists(path.resolve(path.dirname(file), decodeURIComponent(target)))) errors.push(`DOC_LINK: ${relative} -> ${target}.`);
    }
  }

  let compilerOptions = {
    allowJs: true, jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, baseUrl: root,
    paths: config.aliases ?? {}, resolveJsonModule: true,
  };
  const tsconfig = path.join(root, 'tsconfig.json');
  if (exists(tsconfig)) {
    const parsedConfig = ts.readConfigFile(tsconfig, ts.sys.readFile);
    if (parsedConfig.error) errors.push(`VSA_TSCONFIG: ${ts.flattenDiagnosticMessageText(parsedConfig.error.messageText, ' ')}`);
    else {
      const parsed = ts.parseJsonConfigFileContent(parsedConfig.config, ts.sys, root);
      for (const error of parsed.errors.filter((error) => error.code !== 18003)) errors.push(`VSA_TSCONFIG: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`);
      compilerOptions = { ...compilerOptions, ...parsed.options, paths: { ...config.aliases, ...parsed.options.paths } };
    }
  }
  const sourceFiles = files.filter((file) => posix(path.relative(root, file)).startsWith('src/') && sourcePattern.test(file));
  const fileGraph = new Map();
  const runtimeGraph = new Map();
  const clientSeeds = [];
  const serverFiles = new Set();
  const serverExternal = new Set();
  const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
  for (const file of sourceFiles) {
    const relative = posix(path.relative(root, file));
    const body = read(file);
    const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true);
    for (const diagnostic of source.parseDiagnostics) errors.push(`VSA_PARSE: ${relative}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
    fileGraph.set(file, new Set());
    runtimeGraph.set(file, new Set());
    if (/(?:^|\/)(?:ui|client|shells)(?:\/|$)|\.client\.[^/]+$/.test(relative) || source.statements.some((node) => ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && node.expression.text === 'use client')) clientSeeds.push(file);
    if (/(?:^|\/)server(?:\/|$)|\.server\.[^/]+$/.test(relative)) serverFiles.add(file);
    const fromOwner = owner(relative);
    for (const { specifier, runtime } of importsOf(source, errors, relative)) {
      if (builtins.has(specifier) || specifier === 'server-only') { if (runtime) serverExternal.add(file); continue; }
      // Only real, relative static assets are exempt from JS/TS module resolution.
      // Code imports, missing files and arbitrary alias paths remain checked.
      if (/^\.{1,2}\//.test(specifier) && /\.(?:css|svg|png|jpe?g|webp|woff2?)$/.test(specifier)) {
        const asset = path.resolve(path.dirname(file), specifier);
        const assetRelative = posix(path.relative(root, asset));
        if (assetRelative.startsWith('../') || path.isAbsolute(assetRelative)) errors.push(`VSA_OUTSIDE: ${relative} importa un recurso fuera del proyecto.`);
        else if (!exists(asset)) errors.push(`VSA_UNRESOLVED: recurso inexistente ${relative} -> ${specifier}.`);
        else if (fromOwner && owner(assetRelative) && fromOwner !== owner(assetRelative)) errors.push(`VSA_INTERNAL: ${relative} importa un recurso privado de otro módulo: ${assetRelative}.`);
        continue;
      }
      const resolved = ts.resolveModuleName(specifier, file, compilerOptions, ts.sys).resolvedModule;
      if (!resolved) { errors.push(`VSA_UNRESOLVED: ${relative} -> ${specifier}; instala la dependencia o declara el alias correcto.`); continue; }
      const target = path.resolve(resolved.resolvedFileName);
      if (resolved.isExternalLibraryImport && target.includes(`${path.sep}node_modules${path.sep}`)) continue;
      const targetRelative = posix(path.relative(root, target));
      if (targetRelative.startsWith('../') || path.isAbsolute(targetRelative)) { errors.push(`VSA_OUTSIDE: ${relative} importa código fuera del proyecto: ${specifier}.`); continue; }
      fileGraph.get(file).add(target);
      if (runtime) runtimeGraph.get(file).add(target);
      const toOwner = owner(targetRelative);
      if (fromOwner && targetRelative.startsWith('src/app/')) errors.push(`VSA_DIRECTION: ${relative} no puede depender de app/composición.`);
      if (/^src\/(?:platform|shared|ui)\//.test(relative) && /^src\/(?:features|app)\//.test(targetRelative)) errors.push(`VSA_DIRECTION: infraestructura/UI genérica ${relative} depende de negocio/composición.`);
      if (!toOwner || fromOwner === toOwner) continue;
      const withinTarget = targetRelative.slice(`src/features/${toOwner}/`.length);
      const isContract = withinTarget.startsWith('contracts/');
      if (fromOwner) {
        graph.get(fromOwner)?.add(toOwner);
        consumers.get(toOwner)?.add(fromOwner);
        if (!(config.moduleImports?.[fromOwner] ?? []).includes(toOwner)) errors.push(`VSA_UNDECLARED: ${fromOwner} -> ${toOwner}; declara y justifica la dependencia.`);
        if (!isContract) errors.push(`VSA_INTERNAL: ${relative} importa ${targetRelative}; entre módulos usa contracts/.`);
      } else if (relative.startsWith('src/app/') && !isContract && !(config.publicCompositionEntries ?? []).includes(withinTarget)) {
        errors.push(`VSA_COMPOSITION: ${relative} debe usar contracts/ o un punto público de composición de ${toOwner}.`);
      }
      if (fromOwner && relative.includes('/contracts/') && !isContract) errors.push(`VSA_CONTRACT: contrato ${relative} expone implementación de otro módulo.`);
    }
    // A public contract must not re-export/import its own private implementation.
    if (relative.includes('/contracts/')) {
      for (const target of fileGraph.get(file)) {
        const targetRelative = posix(path.relative(root, target));
        if (owner(targetRelative) === fromOwner && !targetRelative.startsWith(`src/features/${fromOwner}/contracts/`)) errors.push(`VSA_CONTRACT: ${relative} referencia implementación privada ${targetRelative}.`);
      }
    }
  }
  errors.push(...cycleErrors(graph));
  for (const seed of clientSeeds) {
    const seen = new Set();
    const queue = [seed];
    while (queue.length) {
      const current = queue.pop();
      if (seen.has(current)) continue;
      seen.add(current);
      const currentRelative = posix(path.relative(root, current));
      if (serverFiles.has(current) || serverExternal.has(current) || /(?:^|\/)server(?:\/|$)|\.server\.[^/]+$/.test(currentRelative)) errors.push(`VSA_CLIENT_SERVER: ${posix(path.relative(root, seed))} alcanza código de servidor ${currentRelative}.`);
      queue.push(...(runtimeGraph.get(current) ?? []));
    }
  }
  return { errors: [...new Set(errors)], modules, sourceFiles, consumers, graph };
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
}

export function getChanges(root, base) {
  // Git expands Windows 8.3 names; compare canonical paths on both sides.
  root = fs.realpathSync.native(root);
  let gitRoot;
  try { gitRoot = fs.realpathSync.native(git(root, ['rev-parse', '--show-toplevel']).trim()); }
  catch { throw new Error('SPEC_GIT: se requiere Git para revisar cambios; --structure-only ejecuta únicamente controles estáticos.'); }
  const prefix = posix(path.relative(gitRoot, root));
  const pathspec = prefix ? `${prefix}/` : '.';
  let baseline;
  if (base === 'EMPTY') baseline = null;
  else if (base) {
    const commit = git(root, ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`]).trim();
    baseline = git(root, ['merge-base', commit, 'HEAD']).trim();
  } else {
    try { baseline = git(root, ['rev-parse', '--verify', 'HEAD']).trim(); }
    catch { baseline = null; }
  }
  const relativePath = (file) => prefix ? file.slice(prefix.length + 1) : file;
  const tracked = git(gitRoot, ['ls-files', '-z', '--', pathspec]).split('\0').filter(Boolean);
  const untracked = git(gitRoot, ['ls-files', '--others', '--exclude-standard', '-z', '--', pathspec]).split('\0').filter(Boolean);
  const diff = baseline ? git(gitRoot, ['diff', '--name-only', '--no-renames', '-z', baseline, '--', pathspec]).split('\0').filter(Boolean) : tracked;
  const changed = [...new Set([...diff, ...untracked].map(relativePath))];
  const baselineRead = (file) => {
    if (!baseline) return null;
    const gitPath = prefix ? `${prefix}/${file}` : file;
    try { return git(gitRoot, ['show', `${baseline}:${gitPath}`]); } catch { return null; }
  };
  return { changed, baselineRead, baseline: baseline ?? 'EMPTY' };
}

export function inspectSpecChanges(root, structure, changes) {
  const errors = [];
  const affected = new Set();
  const contractOwners = new Set();
  const changedProduction = changes.changed.filter((file) => file.startsWith('src/') && production(file));
  for (const file of changedProduction) {
    const moduleName = owner(file);
    if (moduleName) affected.add(moduleName);
    if (moduleName && file.startsWith(`src/features/${moduleName}/contracts/`)) contractOwners.add(moduleName);
  }
  const pendingConsumers = [...contractOwners];
  const visitedConsumers = new Set();
  while (pendingConsumers.length) {
    const moduleName = pendingConsumers.pop();
    if (visitedConsumers.has(moduleName)) continue;
    visitedConsumers.add(moduleName);
    for (const consumer of structure.consumers.get(moduleName) ?? []) {
      affected.add(consumer);
      pendingConsumers.push(consumer);
    }
  }
  // The context binds review records to the entire changeset, including changed producer contracts.
  const contextSha256 = digest(JSON.stringify(changedProduction.sort().map((file) => [file, normalizeLines(changes.baselineRead(file)), exists(path.join(root, file)) ? normalizeLines(read(path.join(root, file))) : null])));
  for (const moduleName of affected) {
    const specPath = `src/features/${moduleName}/SPEC.md`;
    if (!structure.modules.includes(moduleName)) {
      const decisionFile = 'docs/DECISIONS.md';
      const before = changes.baselineRead(decisionFile);
      if (!exists(path.join(root, decisionFile)) || normalizeSpec(read(path.join(root, decisionFile))) === normalizeSpec(before ?? '')) errors.push(`SPEC_REMOVAL: retirada de ${moduleName} requiere actualizar docs/DECISIONS.md y resolver datos/consumidores.`);
      continue;
    }
    if (!exists(path.join(root, specPath))) continue; // Structural check reports the missing spec.
    const current = read(path.join(root, specPath));
    const before = changes.baselineRead(specPath);
    if (before === null || normalizeSpec(before) !== normalizeSpec(current)) continue;
    const reviewPath = `src/features/${moduleName}/SPEC_REVIEW.json`;
    try {
      const reviewText = read(path.join(root, reviewPath));
      const review = JSON.parse(reviewText);
      const fingerprint = reviewFingerprint(root, moduleName);
      if (!changes.changed.includes(reviewPath) || reviewText === changes.baselineRead(reviewPath) || review.kind !== 'non-behavioral' || typeof review.reason !== 'string' || review.reason.trim().length < 30 || !Array.isArray(review.verification) || review.verification.length === 0 || review.verification.some((item) => typeof item !== 'string' || item.trim().length < 5) || review.contextSha256 !== contextSha256 || review.sourceSha256 !== fingerprint.sourceSha256 || review.specSha256 !== fingerprint.specSha256) throw new Error('revisión ausente, incompleta u obsoleta');
    } catch {
      errors.push(`SPEC_REVIEW: ${moduleName} cambió o consume un contrato modificado. Actualiza SPEC.md (no solo espacios) o registra un refactor sin cambio funcional con npm run spec:review -- ${moduleName} --reason "justificación detallada" --verification "validación realizada".`);
    }
    // Nested specs own changes in their subtree, in addition to the module-level review.
  }
  for (const file of changedProduction) {
    const moduleName = owner(file);
    if (!moduleName) continue;
    let dir = path.dirname(file);
    while (posix(dir) !== `src/features/${moduleName}` && posix(dir) !== 'src') {
      const nested = posix(path.join(dir, 'SPEC.md'));
      if (exists(path.join(root, nested))) {
        const before = changes.baselineRead(nested);
        if (before !== null && normalizeSpec(before) === normalizeSpec(read(path.join(root, nested)))) errors.push(`SPEC_SUBMODULE_REVIEW: actualiza ${nested} para el cambio en ${file}.`);
        break;
      }
      dir = path.dirname(dir);
    }
  }
  return { errors, affected: [...affected], contextSha256 };
}

export function createReview(root, moduleName, reason, verification, base) {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(moduleName)) throw new Error('Nombre de módulo inválido.');
  if (!reason || reason.trim().length < 30 || !verification || verification.trim().length < 5) throw new Error('Se requiere --reason de al menos 30 caracteres y --verification con evidencia de validación.');
  const structure = inspectStructure(root);
  if (structure.errors.length) throw new Error(structure.errors.join('\n'));
  if (!structure.modules.includes(moduleName)) throw new Error(`Módulo desconocido: ${moduleName}`);
  const changes = getChanges(root, base);
  const review = inspectSpecChanges(root, structure, changes);
  if (!review.affected.includes(moduleName)) throw new Error(`No hay cambios de implementación/contrato que revisar para ${moduleName}.`);
  return {
    kind: 'non-behavioral', reason: reason.trim(), verification: [verification.trim()],
    ...reviewFingerprint(root, moduleName), contextSha256: review.contextSha256,
  };
}
