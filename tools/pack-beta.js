"use strict";
const { build, Platform, Arch } = require("electron-builder");
const path = require("node:path");

// Use the normal app identity and profile. Publish only by a separate action.
build({
  targets: Platform.WINDOWS.createTarget(["nsis"], Arch.x64),
  publish: "never",
  config: {
    extraMetadata: { version: "6.2.1-beta.1" },
    directories: { output: "release/beta" },
    electronDist: path.dirname(require("electron")),
    generateUpdatesFilesForAllChannels: false,
    win: { signExecutable: false },
    nsis: { runAfterFinish: false }
  }
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
