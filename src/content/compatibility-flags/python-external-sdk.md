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

Starting `2026-04-21`, [Python Workers](/workers/languages/python/) expect the `workers-runtime-sdk` package (`workers-py` version `1.9` or later) to be bundled by `pywrangler` rather than provided implicitly by the Workers runtime.

When uploading a Python Worker directly through the Cloudflare API without vendored SDK files, include `"disable_python_external_sdk"` in `compatibility_flags`. Otherwise, compatibility dates on or after `2026-04-21` fail at runtime with `ModuleNotFoundError: No module named 'workers'`.
