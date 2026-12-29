'use strict'
// Disposable probe. Only test sentinels, never enumerate the user environment.
const leaked=!!process.env.PATTER_JOB_FIXTURE
process.exit(leaked?1:0)
