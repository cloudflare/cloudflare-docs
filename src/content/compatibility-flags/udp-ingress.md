---
name: "UDP ingress"
sort_date: "2026-12-16"
enable_date: "2026-12-16"
enable_flag: "udp_ingress"
disable_flag: "no_udp_ingress"
---

This flag lets your Worker receive User Datagram Protocol (UDP) flows in its `connect()` handler. Spectrum groups datagrams from the same client IP address and source port into one flow per `connect()` invocation. Use `socket.protocol` to distinguish UDP sockets (`"udp"`) from TCP sockets (`"tcp"`).

Each chunk on a UDP socket corresponds to one UDP datagram (including empty datagrams). `socket.readable` yields `Uint8Array` chunks, and `socket.writable` accepts `ArrayBuffer` or `ArrayBufferView` values (such as `Uint8Array`).
