"use strict";
/**
 * Stage 5+6+7 renderer build (route d): AST-anchored seams into a
 * GENERATED copy of the v5.0.0 renderer. The original out/renderer/
 * is never modified (cold fallback when all extension flags are off).
 *
 * Seams (budget: <=10 src segments / <=16 write points;
 * actual: 2 segments / 5 write points):
 *  1. file head: import the independently compiled extension factory.
 *  2. RichMessageBody segment head: instantiate stage5 panel +
 *     stage67 extension with host React + jsx runtime (single React).
 *  3. RichMessageBody segment end: wrap RichMessageBody so OpenUI /
 *     Diagram segments route through the single message pipeline
 *     (markdown/code segments still render via the original).
 *  4+5. main.tsx segment: MotionConfig children become a Fragment
 *     [App, Stage5Panel, Stage67Panel] (panels are App siblings,
 *     fixed overlays; both render null while their flags are off).
 * Original files are verified against
 * _integration/stage5-renderer.lock.json (digests from the
 * reconstructed v5.0.0 shipped renderer); mismatch aborts the build.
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
const RICH_SEGMENT = "src/renderer/src/components/chat/RichMessageBody.tsx";
const MAIN_SEGMENT = "src/renderer/src/main.tsx";

function fail(message) {
  throw new Error(message);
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

// 2. Compile the extension: shared OpenUI segmenter + stage5 panel +
//    stage67 panel, transpiled separately then concatenated into one
//    ESM file (host React injected; contains no React copy).
function transpile(rel) {
  const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const out = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: path.basename(rel),
    reportDiagnostics: true
  });
  const errors = (out.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) {
    fail(`${rel} transpile errors: ${errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")).join("; ")}`);
  }
  return out.outputText;
}
function stripModuleSyntax(js, rel) {
  const lines = js.split("\n").filter((line) => {
    if (/^\s*import\s/.test(line)) fail(`${rel} must not import (host-injected extension): ${line.trim()}`);
    if (/^\s*export\s*\{/.test(line)) return false;
    return true;
  });
  return lines
    .join("\n")
    .replace(/^export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, "");
}
const extensionParts = [
  ["src/shared/ecosystem/openUiSegmenter.ts", transpile("src/shared/ecosystem/openUiSegmenter.ts")],
  ["renderer-extension/stage5Panel.ts", transpile("renderer-extension/stage5Panel.ts")],
  ["renderer-extension/cockpit/types.ts", transpile("renderer-extension/cockpit/types.ts")],
  ["renderer-extension/cockpit/motion.ts", transpile("renderer-extension/cockpit/motion.ts")],
  ["renderer-extension/cockpit/moonGate.ts", transpile("renderer-extension/cockpit/moonGate.ts")],
  ["renderer-extension/cockpit/quotaViews.ts", transpile("renderer-extension/cockpit/quotaViews.ts")],
  ["renderer-extension/cockpit/approvalGate.ts", transpile("renderer-extension/cockpit/approvalGate.ts")],
  ["renderer-extension/cockpit/diffReviewer.ts", transpile("renderer-extension/cockpit/diffReviewer.ts")],
  ["renderer-extension/cockpit/orcaFleetView.ts", transpile("renderer-extension/cockpit/orcaFleetView.ts")],
  ["renderer-extension/cockpit/secondaryViews.ts", transpile("renderer-extension/cockpit/secondaryViews.ts")],
  ["renderer-extension/cockpit/suzhouCockpit.ts", transpile("renderer-extension/cockpit/suzhouCockpit.ts")],
  // 6.2.0: pre-packaged OpenUI react-lang vendor (factory, host
  // React injected at runtime) + celadon component library +
  // licenses/switches views. Vendor is generated JS, not transpiled.
  ["renderer-extension/openuiVendor.js", fs.readFileSync(path.join(ROOT, "renderer-extension/openuiVendor.js"), "utf8")],
  ["renderer-extension/openuiComponents.ts", transpile("renderer-extension/openuiComponents.ts")],
  ["renderer-extension/licenses620.ts", transpile("renderer-extension/licenses620.ts")],
  ["renderer-extension/stage67Panel.ts", transpile("renderer-extension/stage67Panel.ts")]
].map(([rel, js]) => `// ---- ${rel} ----\n${rel.endsWith("openuiVendor.js") ? js : stripModuleSyntax(js, rel)}`);
const extensionJs =
  extensionParts.join("\n") +
  "\nexport { createStage5Panel, createStage67Extension, segmentMessage, parseOpenUiStream, p6ParseUnifiedDiff, createOpenUiVendor620, createPatterOpenUiLibrary, patterOpenUiExampleDsl, PATTER_OPENUI_COMPONENT_NAMES };\n";
// The OpenUI vendor factory contains require("react") served by the
// host-React shim (no React copy bundled); every other part must
// stay import-free.
const nonVendorJs = extensionParts.filter((part) => !part.includes("openuiVendor.js")).join("\n");
if (/from\s+["']react["']|require\(["']react["']\)/.test(nonVendorJs)) {
  fail("extension must not import its own React copy");
}
if (/posthog|cloudfront\.net/i.test(extensionJs)) {
  fail("extension must not contain telemetry endpoints (offline guarantee)");
}
acorn.parse(extensionJs, { ecmaVersion: "latest", sourceType: "module" });

// 3. Locate seams in the original bundle.
const bundleSource = fs.readFileSync(path.join(SRC_DIR, BUNDLE), "utf8");
const richSegAt = bundleSource.indexOf(RICH_SEGMENT);
const mainSegAt = bundleSource.indexOf(MAIN_SEGMENT);
if (richSegAt < 0 || mainSegAt < 0 || mainSegAt <= richSegAt) fail("RichMessageBody/main segment anchors not found");
const richCommentAt = bundleSource.lastIndexOf("//", richSegAt);
if (richCommentAt < 0) fail("RichMessageBody segment comment anchor invalid");

const displayNameAnchor = 'RichMessageBody.displayName = "RichMessageBody";';
const displayNameCount = bundleSource.split(displayNameAnchor).length - 1;
if (displayNameCount !== 1) fail(`expected exactly 1 RichMessageBody.displayName anchor, found ${displayNameCount}`);
const displayNameAt = bundleSource.indexOf(displayNameAnchor);
if (displayNameAt <= richSegAt || displayNameAt >= mainSegAt) fail("RichMessageBody.displayName outside its segment");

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
const appElements = [];
walk(ast, (node) => {
  if (
    node.type === "CallExpression" &&
    node.start > mainSegAt &&
    node.callee.type === "MemberExpression" &&
    node.callee.property.name === "jsx" &&
    node.arguments[0] && node.arguments[0].type === "Identifier" &&
    node.arguments[0].name === "App"
  ) appElements.push(node);
});
if (appElements.length !== 1) fail(`expected exactly 1 jsx(App) in main segment, found ${appElements.length}`);
const appElement = appElements[0];

// 4. Apply the five write points (descending offsets).
const hostArg = "{ React: import_react, jsx: import_jsx_runtime.jsx, jsxs: import_jsx_runtime.jsxs, Fragment: import_react.Fragment }";
const edits = [
  {
    at: appElement.end,
    text: ", import_jsx_runtime.jsx(__PatterStage5Panel, {}), import_jsx_runtime.jsx(__PatterStage67Panel, {})] })",
    point: "main-fragment-close"
  },
  {
    at: appElement.start,
    text: "import_jsx_runtime.jsxs(import_react.Fragment, { children: [",
    point: "main-fragment-open"
  },
  {
    at: displayNameAt + displayNameAnchor.length,
    text: "\nRichMessageBody = __PatterStage67.wrapRichMessageBody(RichMessageBody);",
    point: "rich-message-wrap"
  },
  {
    at: richCommentAt,
    text:
      `const __PatterStage5Panel = createStage5Panel(${hostArg});\n` +
      `const __PatterStage67 = createStage67Extension(${hostArg});\n` +
      "const __PatterStage67Panel = __PatterStage67.Panel;\n",
    point: "extension-factory"
  },
  {
    at: 0,
    text: 'import { createStage5Panel, createStage67Extension } from "./extension-v55.js";\n',
    point: "file-head-import"
  }
];
let output = bundleSource;
for (const edit of [...edits].sort((a, b) => b.at - a.at)) {
  output = output.slice(0, edit.at) + edit.text + output.slice(edit.at);
}
// 5. Re-parse generated bundle; verify seam markers.
acorn.parse(output, { ecmaVersion: "latest", sourceType: "module" });
for (const [marker, expected] of [
  ["createStage5Panel", 2],
  ["createStage67Extension", 2],
  ["__PatterStage5Panel", 2],
  ["__PatterStage67Panel", 2],
  ["wrapRichMessageBody", 1]
]) {
  const count = output.split(marker).length - 1;
  if (count !== expected) fail(`seam marker ${marker} count ${count}, expected ${expected}`);
}

// 6. Publish out/renderer-v55 as a whole (staging + swap).
const staging = path.join(ROOT, "out", `.renderer-v55-staging-${process.pid}`);
const previous = path.join(ROOT, "out", `.renderer-v55-previous-${process.pid}`);
fs.rmSync(staging, { recursive: true, force: true });
fs.rmSync(previous, { recursive: true, force: true });
try {
  fs.cpSync(SRC_DIR, staging, { recursive: true });
  fs.writeFileSync(path.join(staging, "assets", "index-v55.js"), output);
  fs.writeFileSync(path.join(staging, "assets", "extension-v55.js"), extensionJs);
  for (const css of ["stage5-contract.css", "suzhou-contract.css", "suzhou-cockpit.css"]) {
    fs.copyFileSync(path.join(ROOT, "renderer-extension", css), path.join(staging, "assets", css));
  }
  // Ship Fontsource's offline unicode subsets and licenses. The original
  // hand-built font binaries aren't included in a public checkout.
  const fontDir = path.join(staging, "assets", "fonts");
  fs.mkdirSync(fontDir, { recursive: true });
  const sheets = [];
  for (const pkg of ["@fontsource/ma-shan-zheng", "@fontsource-variable/noto-serif-sc", "@fontsource-variable/jetbrains-mono"]) {
    const srcDir = path.dirname(require.resolve(pkg + "/index.css"));
    fs.copyFileSync(path.join(srcDir, "LICENSE"), path.join(fontDir, path.basename(pkg) + "-LICENSE.txt"));
    const sheet = fs.readFileSync(path.join(srcDir, "index.css"), "utf8")
      .replace(/ Variable'/g, "'")
      .replace(/, url\(\.\/files\/[\w-]+\.woff\) format\('woff'\)/g, "")
      .replace(/url\(\.\/files\/([\w-]+\.woff2)\)/g, (_, name) => {
        fs.copyFileSync(path.join(srcDir, "files", name), path.join(fontDir, name));
        return "url(./fonts/" + name + ")";
      });
    if (!sheet.includes("url(./fonts/") || sheet.includes("url(./files/")) throw new Error("Unexpected font CSS: " + pkg);
    sheets.push(sheet);
  }
  fs.writeFileSync(path.join(staging, "assets", "fonts.css"), sheets.join("\n"));
  let html = fs.readFileSync(path.join(staging, "index.html"), "utf8");
  if (!html.includes("./assets/index-CugCbnOX.js")) fail("index.html bundle reference not found");
  html = html.replace("./assets/index-CugCbnOX.js", "./assets/index-v55.js");
  const cssLink = '<link rel="stylesheet" crossorigin href="./assets/index-B-I931l_.css">';
  if (!html.includes(cssLink)) fail("index.html css reference not found");
  html = html.replace(
    cssLink,
    cssLink +
      '\n    <link rel="stylesheet" crossorigin href="./assets/fonts.css">' +
      '\n    <link rel="stylesheet" crossorigin href="./assets/stage5-contract.css">' +
      '\n    <link rel="stylesheet" crossorigin href="./assets/suzhou-contract.css">' +
      '\n    <link rel="stylesheet" crossorigin href="./assets/suzhou-cockpit.css">'
  );
  fs.writeFileSync(path.join(staging, "index.html"), html);
  for (const rel of [
    "assets/index-v55.js", "assets/extension-v55.js",
    "assets/stage5-contract.css", "assets/suzhou-contract.css", "assets/suzhou-cockpit.css",
    "assets/index-B-I931l_.css", "assets/rolldown-runtime-C78Zp_UF.js",
    "assets/fonts.css"
  ]) {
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
  segmentsTouched: [RICH_SEGMENT, MAIN_SEGMENT],
  segmentCount: 2,
  writePoints: edits.map((e) => e.point),
  writePointCount: edits.length,
  budget: { maxSegments: 10, maxWritePoints: 16 },
  originalBundleSha256: LOCK.files[BUNDLE],
  generatedBundleSha256: sha256(Buffer.from(output)),
  extensionSha256: sha256(Buffer.from(extensionJs))
};
fs.writeFileSync(
  path.join(ROOT, "_integration", "stage67-renderer-manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n"
);
console.log(`build-renderer-v55: 2 segments / ${edits.length} write points -> out/renderer-v55/`);
