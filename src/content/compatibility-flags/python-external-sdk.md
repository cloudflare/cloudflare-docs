---
_build:
  publishResources: false
  render: never
  list: never

name: "Python external SDK"
sort_date: "2026-04-21"
enable_date: "2026-04-21"
enable_flag: "enable_python_external_sdk"
disable_flag: "disable_python_external_sdk"
---

Starting `2026-04-21`, [Python Workers](/workers/languages/python/) load the `workers` SDK from the bundled `workers-runtime-sdk` package instead of the Workers runtime. Projects deployed with `pywrangler` (`workers-py` `1.9` or later) bundle this package automatically.

If you upload a Python Worker directly through the Cloudflare API without vendoring `workers-runtime-sdk`, include `"disable_python_external_sdk"` in `compatibility_flags`. Without it, Workers using a compatibility date of `2026-04-21` or later fail with `ModuleNotFoundError: No module named 'workers'`.
