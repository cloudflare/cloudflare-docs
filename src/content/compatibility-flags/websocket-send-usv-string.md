---
_build:
  publishResources: false
  render: never
  list: never

name: "WebSocket send() converts strings to USVString"
sort_date: "2027-01-26"
enable_date: "2027-01-26"
enable_flag: "websocket_send_usv_string"
disable_flag: "websocket_send_legacy_string"
---

When `websocket_send_usv_string` is enabled, `WebSocket.send()` converts a string message to a USVString, as the [WHATWG WebSockets Standard](https://websockets.spec.whatwg.org/#dom-websocket-send) requires. Each unpaired surrogate in the string is sent as U+FFFD (the replacement character).

Without the flag, an unpaired surrogate is sent as its raw WTF-8 bytes. That makes the text frame invalid UTF-8, and a compliant peer closes the connection.

```js
// Sent as "a�b" with the flag, which the peer accepts.
ws.send("a\uD800b");
```

This flag is also implied by `pedantic_wpt` from the same date.
