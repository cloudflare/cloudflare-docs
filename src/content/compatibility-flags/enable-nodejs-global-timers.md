---
_build:
  publishResources: false
  render: never
  list: never

name: "Enable Node.js-compatible global timers"
sort_date: "2026-02-10"
enable_date: "2026-08-04"
enable_flag: "enable_nodejs_global_timers"
disable_flag: "no_nodejs_global_timers"
---

This flag replaces the global `setTimeout`, `setInterval`, `clearTimeout`, and `clearInterval` with their `node:timers` implementations. `setTimeout` and `setInterval` return Node.js-compatible `Timeout` objects instead of numeric IDs. `clearTimeout` and `clearInterval` still return `undefined`.

For compatibility dates of `2026-08-04` or later, [`nodejs_compat`](/workers/configuration/compatibility-flags/#nodejs-compatibility-flag) is enabled by default and automatically enables this flag. Starting with `2026-02-10`, enabling `nodejs_compat` also enables this flag. You can set `enable_nodejs_global_timers` explicitly on any compatibility date, even without `nodejs_compat`.

Refer to [Global timers](/workers/runtime-apis/nodejs/timers/#global-timers) for details about `Timeout` methods and how to keep Web-standard global timers.
