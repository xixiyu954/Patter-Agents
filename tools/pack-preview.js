"use strict";
const { build, Platform, Arch } = require("electron-builder");
const path = require("node:path");

// Use the installed runtime and produce a side-by-side build. Never publish it.
build({
  targets: Platform.WINDOWS.createTarget(["dir"], Arch.x64),
  publish: "never",
  config: {
    productName: "Patter-Preview",
    appId: "com.patter.desktop.preview",
    extraFiles: [{ from: "FLEET-PREVIEW.md", to: "FLEET-PREVIEW.md" }],
    extraMetadata: { patterPreview: true },
    directories: { output: "release/preview" },
    electronDist: path.dirname(require("electron")),
    win: { signExecutable: false, icon: "resources/brand/patter.ico" }
  }
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
