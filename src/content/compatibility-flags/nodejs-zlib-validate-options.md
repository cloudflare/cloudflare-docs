---
_build:
  publishResources: false
  render: never
  list: never

name: "Validate `node:zlib` one-shot options like Node.js"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "nodejs_zlib_validate_options"
disable_flag: "nodejs_zlib_lenient_options"
---

With the `nodejs_zlib_validate_options` flag, the [`node:zlib`](/workers/runtime-apis/nodejs/zlib/) one-shot functions, such as `deflate()`, `gzipSync()` and `brotliCompress()`, check their options the same way Node.js does.

A bad option now throws from the call, including for the asynchronous functions, which before passed the error to the callback. Number options given as strings, such as `{ level: "5" }`, throw `ERR_INVALID_ARG_TYPE`. Out-of-range values, such as `flush: 6`, `strategy: 5` or `windowBits: 8` for gzip, throw `ERR_OUT_OF_RANGE`. A Brotli or Zstd `dictionary` that is not binary data throws `ERR_INVALID_ARG_TYPE`. A `maxOutputLength` above 128 MiB is accepted and limits the output to 128 MiB.

```js
import zlib from "node:zlib";

// Throws ERR_OUT_OF_RANGE. Before, the callback received the error.
zlib.deflate("hello", { level: -2 }, (err, result) => {});

// Throws ERR_INVALID_ARG_TYPE. Before, "5" was read as 5.
zlib.deflateSync("hello", { level: "5" });
```

Without the flag, the options are passed to the runtime as given, which accepts some of these values and reports others with different errors.

This flag is automatically enabled for Workers using a compatibility date of 2027-01-12 or later when [`nodejs_compat`](/workers/runtime-apis/nodejs/) is enabled.
