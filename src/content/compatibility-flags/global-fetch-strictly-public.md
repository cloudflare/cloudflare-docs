---
_build:
  publishResources: false
  render: never
  list: never

name: "Global fetch() strictly public"
sort_date: "2024-11-08"
enable_flag: "global_fetch_strictly_public"
disable_flag: "global_fetch_private_origin"
---

When the `global_fetch_strictly_public` compatibility flag is turned on, the global [`fetch()` function](/workers/runtime-apis/fetch/) routes requests as if they were made from the public Internet.

With this flag on, requests to the Worker's own zone pass through Cloudflare's front door instead of going directly to the origin server. Cloudflare WAF, Access, and Worker routes apply, which means a request can loop back to the same Worker. Without this flag, same-zone global `fetch()` calls go straight to the origin server, skipping Workers and Cloudflare security settings.

This flag applies only to global `fetch()` calls on deployed Workers. It does not affect requests made through bindings (such as service bindings) and has no effect in local `workerd`.

Regardless of this flag, Cloudflare's edge blocks direct IP literals (except Cloudflare's `1.1.1.1` resolver endpoints) and hostnames that resolve to private, loopback, link-local, broadcast, or internal Cloudflare IP ranges. For status codes, blocked ranges, and redirect guidance, refer to [Outbound `fetch()` IP protections](/workers/runtime-apis/fetch/#outbound-fetch-ip-protections).
