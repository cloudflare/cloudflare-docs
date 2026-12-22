---
_build:
  publishResources: false
  render: never
  list: never

name: "`node:assert` uses loose equality for `equal()` and `deepEqual()`"
sort_date: "2027-01-26"
enable_date: "2027-01-26"
enable_flag: "node_assert_loose_equality"
disable_flag: "no_node_assert_loose_equality"
---

When you enable the `node_assert_loose_equality` compatibility flag along with the [`nodejs_compat`](/workers/runtime-apis/nodejs/) flag, the `equal()`, `notEqual()`, `deepEqual()` and `notDeepEqual()` functions exported from `node:assert` use loose comparison, as they do in Node.js. Before this flag they behaved like `strictEqual()`, `notStrictEqual()`, `deepStrictEqual()` and `notDeepStrictEqual()`.

```js
import assert from "node:assert";

assert.equal(1, "1"); // passes with the flag, throws without it
assert.deepEqual({ a: 1 }, { a: "1" }); // passes with the flag, throws without it
```

`node:assert/strict` and `assert.strict` are not affected and keep using strict comparison.

To keep the strict behavior after the compatibility date, set the `no_node_assert_loose_equality` flag.
