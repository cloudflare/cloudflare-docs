---
name: "Reject redirects in fetch"
sort_date: "2026-12-22"
enable_date: "2026-12-22"
enable_flag: "fetch_redirect_error"
disable_flag: "no_fetch_redirect_error"
---

With `redirect: "error"`, [`fetch()`](/workers/runtime-apis/fetch/) sends the initial request. If the server responds with status `301`, `302`, `303`, `307`, or `308`, `fetch()` rejects with a `TypeError` instead of following the redirect. This also applies if the response has no `Location` header. Use `redirect: "manual"` instead if you need to inspect the redirect response.

For compatibility dates before December 22, 2026, add `fetch_redirect_error` to opt in. For dates on or after December 22, 2026, add `no_fetch_redirect_error` to opt out. When disabled, constructing a [`Request`](/workers/runtime-apis/request/) with `redirect: "error"` throws a `TypeError` before any request is sent.
