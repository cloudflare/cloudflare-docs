---
_build:
  publishResources: false
  render: never
  list: never

name: "Encode `node:zlib` string input as UTF-8"
sort_date: "2027-01-19"
enable_date: "2027-01-19"
enable_flag: "zlib_string_utf8_standard"
disable_flag: "zlib_string_utf8_legacy"
---

When `zlib_string_utf8_standard` is enabled, strings passed to the one-shot `node:zlib` functions (such as `deflateSync()`, `gzip()`, `brotliCompressSync()` and `zstdCompressSync()`) and to `crc32()` are encoded as UTF-8 the same way `Buffer.from(str, 'utf8')` does, matching Node.js. A lone surrogate is replaced with U+FFFD (`ef bf bd`).

Before this flag, a lone surrogate was encoded as its WTF-8 bytes (for example `ed a0 80` for `"\ud800"`), so the compressed output and checksum differed from Node.js:

```js
import { crc32 } from "node:zlib";

crc32("\ud800"); // 2339517385 with the flag, 499426600 without it
```

Strings that contain only well-formed UTF-16 are encoded the same either way.
