---
_build:
  publishResources: false
  render: never
  list: never

name: "Decode invalid UTF-8 in URLSearchParams"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "url_search_params_utf8_standard"
disable_flag: "url_search_params_utf8_legacy"
---

When the `url_search_params_utf8_standard` flag is set, `URLSearchParams` replaces percent-encoded bytes that are not valid UTF-8 with the replacement character U+FFFD when it parses a query, as the [WHATWG URL Standard](https://url.spec.whatwg.org/#urlencoded-parsing) requires and as browsers and Node.js do. This applies to `new URLSearchParams(string)`, `url.searchParams`, and setting `url.search` or `url.href`.

```js
const params = new URLSearchParams("%E4%B8");
params.toString(); // "%EF%BF%BD="
params.has("\uFFFD"); // true
```

Without the flag, the invalid bytes are kept and serialized back unchanged, so `toString()` returns `"%E4%B8="` and looking up the entry by `"\uFFFD"` fails.
