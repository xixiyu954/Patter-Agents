// Split rolldown CJS bundles (main + preload) back into per-module CommonJS files.
// Safety basis (verified by analysis, see BASELINE.md): no duplicate top-level names,
// no circular imports, no cross-module assignments, no exported binding reassigned
// after module evaluation. Therefore destructured require() imports are faithful.
const fs = require('fs'); const path = require('path');
const acorn = require('acorn'); const eslintScope = require('eslint-scope');

const SRC_ROOT = process.argv[2]; // installer/asar-extracted
const OUT_ROOT = process.argv[3]; // reconstructed
const PREFIX = 'D:/反重力/antigravity/scratch/patter/';

function parseBundle(file) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const mods = []; let cur = { name: '<preamble>', startLine: 0 };
  lines.forEach((l, i) => { const m = l.match(/^\/\/ (D:\/.*)$/); if (m) { cur.endLine = i; mods.push(cur); cur = { name: m[1], startLine: i }; } });
  cur.endLine = lines.length; mods.push(cur);
  const offsets = []; let o = 0; for (const l of lines) { offsets.push(o); o += l.length + 1; }
  const modOf = p => { let a = 0; mods.forEach((m, i) => { if (offsets[m.startLine] <= p) a = i; }); return a; };
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true, ranges: true });
  const sm = eslintScope.analyze(ast, { ecmaVersion: 2024, sourceType: 'script' });
  const topVars = new Map();
  for (const v of sm.scopes[0].variables) topVars.set(v.name, { mod: modOf(v.defs[0].name.start), variable: v });
  const edges = new Map(); // from -> Map(to -> Set(names))
  for (const scope of sm.scopes) for (const ref of scope.references) {
    if (!ref.resolved) continue;
    const t = topVars.get(ref.identifier.name);
    if (!t || t.variable !== ref.resolved) continue;
    const from = modOf(ref.identifier.start);
    if (from === t.mod) continue;
    if (!edges.has(from)) edges.set(from, new Map());
    if (!edges.get(from).has(t.mod)) edges.get(from).set(t.mod, new Set());
    edges.get(from).get(t.mod).add(ref.identifier.name);
  }
  mods.forEach((m, i) => {
    m.text = lines.slice(m.startLine, m.endLine).join('\n');
    m.decls = [...topVars.entries()].filter(([, v]) => v.mod === i).map(([n]) => n);
    m.imports = edges.get(i) || new Map();
  });
  // preamble: map var name -> require line
  const preambleReq = {};
  for (const l of lines.slice(0, mods[1].startLine)) {
    const m = l.match(/^let (\w+) = require\(("(?:[^"\\]|\\.)*")\);/);
    if (m) preambleReq[m[1]] = m[2];
  }
  return { mods, preambleReq };
}

function outPathFor(modName) {
  // src/main/x.ts -> out/main/x.js ; src/shared/x.ts -> out/shared/x.js ; src/preload/index.ts -> out/preload/index.js
  const rel = modName.slice(PREFIX.length).replace(/^src\//, '').replace(/\.ts$/, '.js');
  return 'out/' + rel;
}

const DIRNAME_FIXES = {
  'out/main/desktop/desktopLifecycleService.js': [['"../../resources/brand"', '"../../../resources/brand"']],
  'out/main/services/skills/skillRegistry.js': [
    ['"../../resources/builtin-skills"', '"../../../../resources/builtin-skills"'],
    ['"../../../resources/builtin-skills"', '"../../../../../resources/builtin-skills"'],
  ],
};

const stats = { files: [], externalRequires: 0, internalImports: 0, importedNames: 0, exportedNames: 0 };
const written = new Map(); // outRel -> source module name

function emit(bundle, bundleLabel, entryModName) {
  const { mods, preambleReq } = bundle;
  mods.forEach((m, i) => {
    if (i === 0) return;
    const outRel = outPathFor(m.name);
    if (written.has(outRel)) { // shared/ipcChannels appears in both bundles; verified identical
      stats.files.push({ outRel, from: bundleLabel, skippedDuplicate: true });
      return;
    }
    written.set(outRel, m.name);
    const header = [
      '// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the',
      '// installer/ originals; this file is the editable baseline. See BASELINE.md.',
      '// Original module: ' + m.name,
    ];
    const reqLines = [];
    // external (preamble) requires first, in original preamble order
    const extNames = m.imports.has(0) ? [...m.imports.get(0)] : [];
    for (const name of Object.keys(preambleReq)) {
      if (extNames.includes(name)) { reqLines.push(`let ${name} = require(${preambleReq[name]});`); stats.externalRequires++; }
    }
    // internal imports sorted by target module order in bundle
    const internal = [...m.imports.entries()].filter(([to]) => to !== 0).sort((a, b) => a[0] - b[0]);
    for (const [to, names] of internal) {
      const targetRel = outPathFor(mods[to].name);
      let rel = path.posix.relative(path.posix.dirname(outRel), targetRel);
      if (!rel.startsWith('.')) rel = './' + rel;
      const sorted = [...names].sort();
      reqLines.push(`const { ${sorted.join(', ')} } = require("${rel}");`);
      stats.internalImports++; stats.importedNames += sorted.length;
    }
    let body = m.text.replace(/\n+$/, '\n');
    for (const [from, to] of (DIRNAME_FIXES[outRel] || [])) {
      const count = body.split(from).length - 1;
      if (count !== 1) throw new Error(`__dirname fix expected 1 occurrence of ${from} in ${outRel}, got ${count}`);
      body = body.replace(from, to);
      body = body.replace(to, to + ' /* Phase0: __dirname depth adjusted for split layout, was ' + from + ' */');
    }
    const isEntry = m.name === entryModName;
    let footer = '';
    if (!isEntry && m.decls.length) {
      footer = `\nmodule.exports = { ${m.decls.join(', ')} };\n`;
      stats.exportedNames += m.decls.length;
    }
    const content = header.join('\n') + '\n' + (reqLines.length ? reqLines.join('\n') + '\n' : '') + body + footer;
    const abs = path.join(OUT_ROOT, outRel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    stats.files.push({ outRel, from: bundleLabel, decls: m.decls.length, bytes: Buffer.byteLength(content), entry: isEntry });
  });
}

const main = parseBundle(path.join(SRC_ROOT, 'out/main/index.js'));
const preload = parseBundle(path.join(SRC_ROOT, 'out/preload/index.js'));
emit(main, 'main', PREFIX + 'src/main/index.ts');
// Preload runs sandboxed (webPreferences.sandbox=true): Electron only allows
// require('electron'|'events'|'timers'|'url') there, so it must stay a single
// self-contained file exactly as shipped (ipcChannels inlined). Do not split.
{
  const orig = fs.readFileSync(path.join(SRC_ROOT, 'out/preload/index.js'), 'utf8');
  const header = '// Reconstructed baseline: shipped v5.0.0 preload bundle kept verbatim as a single file.\n'
    + '// Sandboxed preload cannot require() local files, so src/shared/ipcChannels.ts stays inlined\n'
    + '// here (identical copy also lives at out/shared/ipcChannels.js for the main process). See BASELINE.md.\n';
  const abs = path.join(OUT_ROOT, 'out/preload/index.js');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, header + orig);
  stats.files.push({ outRel: 'out/preload/index.js', from: 'preload-verbatim', decls: 0, bytes: Buffer.byteLength(header + orig), entry: true });
}
console.log(JSON.stringify(stats, null, 1));
