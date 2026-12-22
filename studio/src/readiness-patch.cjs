'use strict'
// The local manager reports ext: ids. Use the same canonical identifiers
// as the fleet's two built-in CLI adapters. Keep readiness checks intact.
// Shared by build.cjs (patches the staged app) and the unit tests (patch
// the pinned runtime source in memory), so a clean clone can run tests
// before any build output exists.
const ALIASES = '\n  "ext:codex": "codex_cli",\n  "ext:claude-code": "claude_cli",'
function patchReadiness(text, once) {
  const map = 'const ID_MAP = Object.freeze({'
  return once(text, map, map + ALIASES)
}
module.exports = { patchReadiness, ALIASES }
