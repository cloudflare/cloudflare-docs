---
_build:
  publishResources: false
  render: never
  list: never

name: "Convert Blob and File string parts as USVString"
sort_date: "2027-01-26"
enable_date: "2027-01-26"
enable_flag: "blob_string_parts_usvstring"
disable_flag: "blob_string_parts_wtf8"
---

When `blob_string_parts_usvstring` is enabled, string parts passed to the `Blob` and `File` constructors are converted as a [USVString](https://webidl.spec.whatwg.org/#idl-USVString), as the [File API](https://w3c.github.io/FileAPI/#constructorBlob) requires. Unpaired surrogates in a string part are replaced with U+FFFD (the replacement character), encoded in UTF-8 as `EF BF BD`.

Previously, an unpaired surrogate was encoded as its WTF-8 bytes. For example, `"\ud800"` became `ED A0 80`, which is not valid UTF-8. Both encodings are three bytes long, so the `size` of a `Blob` does not change, but its contents (and anything derived from them, such as a hash digest) do.

```js
const blob = new Blob(["\ud800"]);
new Uint8Array(await blob.arrayBuffer());
// With the flag:    Uint8Array [0xEF, 0xBF, 0xBD]
// Without the flag: Uint8Array [0xED, 0xA0, 0x80]
```
