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

When the `global_fetch_strictly_public` compatibility flag is enabled, the global [`fetch()` function](/workers/runtime-apis/fetch/) routes requests as if they were made from the public Internet.

Requests to a Worker's own zone route through Cloudflare's public front door so Cloudflare WAF, Access, and Worker routes apply — including potentially looping back to the same Worker — rather than bypassing Cloudflare directly to the zone's origin server. When `global_fetch_strictly_public` is not enabled, same-zone global `fetch()` requests go directly to the zone's origin server, ignoring Workers mapped to the URL and bypassing Cloudflare security settings.

This flag applies only to global `fetch()` calls on deployed Workers. It does not affect requests made through bindings (such as service bindings) and has no effect in local `workerd`.

Regardless of whether `global_fetch_strictly_public` is enabled, Cloudflare's edge blocks outbound `fetch()` requests to private, loopback, link-local, and internal Cloudflare IP addresses. Public IP literals remain allowed. For exact status codes, blocked CIDR ranges, and redirect handling guidance for untrusted URLs, refer to [Outbound `fetch()` IP protections](/workers/runtime-apis/fetch/#outbound-fetch-ip-protections).
