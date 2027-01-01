---
name: "Reject redirects in fetch"
sort_date: "2026-12-22"
enable_date: "2026-12-22"
enable_flag: "fetch_redirect_error"
disable_flag: "no_fetch_redirect_error"
---

When `fetch_redirect_error` is enabled, [`fetch()`](/workers/runtime-apis/fetch/) and [`Request`](/workers/runtime-apis/request/) support `redirect: "error"`, aligning Workers with all three redirect modes defined by the [WHATWG Fetch Standard](https://fetch.spec.whatwg.org/#requestredirect) (`follow`, `manual`, and `error`).

With `redirect: "error"`, `fetch()` sends the initial request. If the server responds with a redirect status (`301`, `302`, `303`, `307`, or `308`), `fetch()` rejects with a `TypeError` instead of following the redirect, even if the response has no `Location` header. Non-redirect `3xx` status codes, such as `300` and `304`, resolve normally. Use `redirect: "error"` when a request should fail closed on any redirect (for example, to protect sensitive headers or prevent server-side request forgery redirect hops), or use `redirect: "manual"` if you need to inspect the redirect response.

For compatibility dates before `2026-12-22`, add `fetch_redirect_error` to opt in. For compatibility dates on or after `2026-12-22`, add `no_fetch_redirect_error` to opt out.

When disabled, constructing a `Request` with `redirect: "error"` throws a `TypeError` immediately, and `fetch(url, { redirect: "error" })` rejects with a `TypeError` before sending any request. Passing a `Request` with `redirect: "error"` over RPC to a Worker that does not have `fetch_redirect_error` enabled also throws a `TypeError` during deserialization.
