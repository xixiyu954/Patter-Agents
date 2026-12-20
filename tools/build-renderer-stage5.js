"use strict";
/**
 * Stage 5 renderer build (route d): AST-anchored seam into a GENERATED
 * copy of the v5.0.0 renderer. The original out/renderer/ is never
 * modified (cold fallback when workstationStudio is off).
 *
 * Seams (budget: <=10 src segments / <=16 write points; actual: 2 / 4):
 *  1. file head: import the independently compiled extension factory.
 *  2. App.tsx segment end (before main.tsx): instantiate the panel with
 *     host React + jsx runtime (single React, no second copy).
 *  3+4. main.tsx segment: wrap MotionConfig's App element in a Fragment
 *     with the panel as App's sibling (fixed overlay; independent of
 *     App shell reconciliation). The panel renders null while the
 *     studio capability is disabled.
 * Original files are verified against _integration/stage5-renderer.lock.json
 * (digests taken from the reconstructed v5.0.0 shipped renderer); any
 * mismatch aborts the build instead of fuzzy-matching.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const acorn = require("acorn");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const SRC_DIR = path.join(ROOT, "out", "renderer");
const DEST_DIR = path.join(ROOT, "out", "renderer-v55");
const LOCK = JSON.parse(
  fs.readFileSync(path.join(ROOT, "_integration", "stage5-renderer.lock.json"), "utf8")
);
const BUNDLE = "assets/index-CugCbnOX.js";
const APP_SEGMENT = "src/renderer/src/App.tsx";
const MAIN_SEGMENT = "src/renderer/src/main.tsx";

function fail(message) {
  console.error(`build-renderer-stage5: ${message}`);
  process.exit(1);
}
function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// 1. Verify originals against the lock.
for (const [rel, expected] of Object.entries(LOCK.files)) {
  const file = path.join(SRC_DIR, rel);
  if (!fs.existsSync(file)) fail(`missing original renderer file ${rel}`);
  const actual = sha256(fs.readFileSync(file));
  if (actual !== expected) {
    fail(`original ${rel} digest mismatch (lock ${expected.slice(0, 12)}… got ${actual.slice(0, 12)}…); refusing fuzzy seam`);
  }
}

// 2. Compile the extension panel TS -> single ESM file (no imports, host
//    React injected by the factory call; contains no React copy).
const panelSource = fs.readFileSync(path.join(ROOT, "renderer-extension", "stage5Panel.ts"), "utf8");
const transpiled = ts.transpileModule(panelSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  fileName: "stage5Panel.ts",
  reportDiagnostics: true
});
const errors = (transpiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
if (errors.length) fail(`panel transpile errors: ${errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")).join("; ")}`);
const extensionJs = transpiled.outputText;
if (/from\s+["']react["']|require\(["']react["']\)/.test(extensionJs)) {
  fail("extension must not import its own React copy");
}
acorn.parse(extensionJs, { ecmaVersion: "latest", sourceType: "module" });

// 3. Locate seams in the original bundle.
const bundleSource = fs.readFileSync(path.join(SRC_DIR, BUNDLE), "utf8");
const appSegAt = bundleSource.indexOf(APP_SEGMENT);
const mainSegAt = bundleSource.indexOf(MAIN_SEGMENT);
if (appSegAt < 0 || mainSegAt < 0 || mainSegAt <= appSegAt) fail("App/main segment anchors not found");
const mainCommentAt = bundleSource.lastIndexOf("//", mainSegAt);
if (mainCommentAt <= appSegAt) fail("main.tsx segment comment anchor invalid");

const ast = acorn.parse(bundleSource, { ecmaVersion: "latest", sourceType: "module" });
function walk(node, visitor) {
  if (!node || typeof node.type !== "string") return;
  visitor(node);
  for (const key of Object.keys(node)) {
    if (key === "start" || key === "end" || key === "loc") continue;
    const child = node[key];
    if (Array.isArray(child)) child.forEach((c) => walk(c, visitor));
    else if (child && typeof child === "object") walk(child, visitor);
  }
}
// Locate the unique jsx(App, {}) element in the main.tsx segment
// (MotionConfig children). App() itself must exist exactly once in
// the App segment as an anchor sanity check.
const appFunctions = [];
const appElements = [];
walk(ast, (node) => {
  if (
    node.type === "FunctionDeclaration" &&
    node.id && node.id.name === "App" &&
    node.start > appSegAt && node.start < mainSegAt
  ) appFunctions.push(node);
  if (
    node.type === "CallExpression" &&
    node.start > mainSegAt &&
    node.callee.type === "MemberExpression" &&
    node.callee.property.name === "jsx" &&
    node.arguments[0] && node.arguments[0].type === "Identifier" &&
    node.arguments[0].name === "App"
  ) appElements.push(node);
});
if (appFunctions.length !== 1) fail(`expected exactly 1 App() in App segment, found ${appFunctions.length}`);
if (appElements.length !== 1) fail(`expected exactly 1 jsx(App) in main segment, found ${appElements.length}`);
const appElement = appElements[0];

// 4. Apply the four write points (descending offsets).
const edits = [
  { at: appElement.end, text: ", import_jsx_runtime.jsx(__PatterStage5Panel, {})] })", point: "main-fragment-close" },
  { at: appElement.start, text: "import_jsx_runtime.jsxs(import_react.Fragment, { children: [", point: "main-fragment-open" },
  {
    at: mainCommentAt,
    text: "const __PatterStage5Panel = createStage5Panel({ React: import_react, jsx: import_jsx_runtime.jsx, jsxs: import_jsx_runtime.jsxs, Fragment: import_react.Fragment });\n",
    point: "app-segment-factory"
  },
  { at: 0, text: 'import { createStage5Panel } from "./stage5-extension.js";\n', point: "file-head-import" }
];
let output = bundleSource;
for (const edit of [...edits].sort((a, b) => b.at - a.at)) {
  output = output.slice(0, edit.at) + edit.text + output.slice(edit.at);
}
// 5. Re-parse generated bundle; verify seam markers exactly once.
acorn.parse(output, { ecmaVersion: "latest", sourceType: "module" });
for (const marker of ["createStage5Panel", "__PatterStage5Panel"]) {
  const count = output.split(marker).length - 1;
  const expected = marker === "createStage5Panel" ? 2 : 2;
  if (count !== expected) fail(`seam marker ${marker} count ${count}, expected ${expected}`);
}

// 6. Publish out/renderer-v55 as a whole (staging + swap).
const staging = path.join(ROOT, "out", `.renderer-v55-staging-${process.pid}`);
const previous = path.join(ROOT, "out", `.renderer-v55-previous-${process.pid}`);
fs.rmSync(staging, { recursive: true, force: true });
fs.rmSync(previous, { recursive: true, force: true });
try {
  fs.cpSync(SRC_DIR, staging, { recursive: true });
  fs.writeFileSync(path.join(staging, "assets", "index-stage5.js"), output);
  fs.writeFileSync(path.join(staging, "assets", "stage5-extension.js"), extensionJs);
  fs.copyFileSync(
    path.join(ROOT, "renderer-extension", "stage5-contract.css"),
    path.join(staging, "assets", "stage5-contract.css")
  );
  let html = fs.readFileSync(path.join(staging, "index.html"), "utf8");
  if (!html.includes("./assets/index-CugCbnOX.js")) fail("index.html bundle reference not found");
  html = html.replace("./assets/index-CugCbnOX.js", "./assets/index-stage5.js");
  if (!html.includes("./assets/index-B-I931l_.css")) fail("index.html css reference not found");
  html = html.replace(
    '<link rel="stylesheet" crossorigin href="./assets/index-B-I931l_.css">',
    '<link rel="stylesheet" crossorigin href="./assets/index-B-I931l_.css">\n    <link rel="stylesheet" crossorigin href="./assets/stage5-contract.css">'
  );
  fs.writeFileSync(path.join(staging, "index.html"), html);
  // Resource closure: every local reference in html + extension import.
  for (const rel of ["assets/index-stage5.js", "assets/stage5-extension.js", "assets/stage5-contract.css",
                     "assets/index-B-I931l_.css", "assets/rolldown-runtime-C78Zp_UF.js"]) {
    if (!fs.existsSync(path.join(staging, rel))) fail(`resource closure missing ${rel}`);
  }
  if (fs.existsSync(DEST_DIR)) fs.renameSync(DEST_DIR, previous);
  try {
    fs.renameSync(staging, DEST_DIR);
  } catch (err) {
    if (fs.existsSync(previous)) fs.renameSync(previous, DEST_DIR);
    throw err;
  }
  fs.rmSync(previous, { recursive: true, force: true });
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}

const manifest = {
  generatedAt: new Date().toISOString(),
  route: "d",
  segmentsTouched: [APP_SEGMENT, MAIN_SEGMENT],
  segmentCount: 2,
  writePoints: edits.map((e) => e.point),
  writePointCount: edits.length,
  budget: { maxSegments: 10, maxWritePoints: 16 },
  originalBundleSha256: LOCK.files[BUNDLE],
  generatedBundleSha256: sha256(Buffer.from(output)),
  extensionSha256: sha256(Buffer.from(extensionJs))
};
fs.writeFileSync(
  path.join(ROOT, "_integration", "stage5-renderer-manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n"
);
console.log(`build-renderer-stage5: 2 segments / ${edits.length} write points -> out/renderer-v55/`);
