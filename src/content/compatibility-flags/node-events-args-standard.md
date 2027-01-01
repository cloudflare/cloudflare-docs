---
_build:
  publishResources: false
  render: never
  list: never

name: "Node.js-compatible argument validation in node:events"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "node_events_args_standard"
disable_flag: "node_events_args_legacy"
---

When `node_events_args_standard` is enabled, `listenerCount()`, `getMaxListeners()` and `setMaxListeners()` in `node:events` validate their arguments the way Node.js does.

The static `listenerCount()` and `getMaxListeners()` throw a `TypeError` with code `ERR_INVALID_ARG_TYPE` when the emitter is not an `EventEmitter` or `EventTarget`. Without the flag, they return `0` and the default listener limit. `setMaxListeners()`, both the static helper and the `EventEmitter` method, throws a `TypeError` with code `ERR_INVALID_ARG_TYPE` when the limit is not a number, and a `RangeError` with code `ERR_OUT_OF_RANGE` and the Node.js message when it is negative.

```js
import { listenerCount } from "node:events";

listenerCount({}, "foo"); // throws TypeError [ERR_INVALID_ARG_TYPE]
```
