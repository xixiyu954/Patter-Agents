// Stage 3 (PR-6B) Electron Fuses hardening — experiment-gated.
//
// Default: immediate no-op. Only when PATTER_ENABLE_FUSES is strictly
// "1" do we load @electron/fuses and flip the two fuses approved by
// the xhigh pre-review for the first experiment batch:
//   - EnableNodeOptionsEnvironmentVariable = false
//   - EnableNodeCliInspectArguments        = false
// RunAsNode, EnableCookieEncryption, EnableEmbeddedAsarIntegrityValidation
// and OnlyLoadAppFromAsar are NOT flipped here: each needs isolated
// verification (CLI/MCP/subprocess, login state, build-chain embedding)
// before it can join a default build (audit risk ④, P0/G10).
// A flip or read-back mismatch fails the experiment build.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

function resolveElectronBinary(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const productFilename =
    packager?.appInfo?.productFilename || packager?.config?.productName || "Patter 淅语";
  const candidates = [];
  if (electronPlatformName === "darwin" || electronPlatformName === "mas") {
    candidates.push(
      path.join(appOutDir, `${productFilename}.app`, "Contents", "MacOS", productFilename)
    );
  } else if (electronPlatformName === "win32") {
    candidates.push(path.join(appOutDir, `${productFilename}.exe`));
    candidates.push(path.join(appOutDir, "Patter 淅语.exe"));
  } else {
    candidates.push(path.join(appOutDir, productFilename));
    candidates.push(path.join(appOutDir, "patter"));
    candidates.push(path.join(appOutDir, "Patter"));
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`afterPackFuses: cannot locate Electron binary in ${appOutDir}`);
}

module.exports = async function afterPackFuses(context) {
  if (process.env.PATTER_ENABLE_FUSES !== "1") {
    return; // default build: fuses untouched
  }
  const { flipFuses, FuseVersion, FuseV1Options, getCurrentFuseWire } = require("@electron/fuses");
  const electronBinary = resolveElectronBinary(context);
  await flipFuses(electronBinary, {
    version: FuseVersion.V1,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
  });
  const wire = await getCurrentFuseWire(electronBinary);
  const nodeOptions = wire[FuseV1Options.EnableNodeOptionsEnvironmentVariable];
  const cliInspect = wire[FuseV1Options.EnableNodeCliInspectArguments];
  // Fuse wire values: 0x30 = disabled ('0'), 0x31 = enabled ('1').
  const isDisabled = (v) => v === 0x30 || v === "0" || v === false;
  if (!isDisabled(nodeOptions) || !isDisabled(cliInspect)) {
    throw new Error(
      `afterPackFuses: read-back mismatch nodeOptions=${nodeOptions} cliInspect=${cliInspect}`
    );
  }
  console.log(`afterPackFuses: flipped NodeOptions+NodeCliInspect off on ${electronBinary}`);
};
