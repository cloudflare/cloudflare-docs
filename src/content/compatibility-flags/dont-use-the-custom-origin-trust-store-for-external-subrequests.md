---
_build:
  publishResources: false
  render: never
  list: never

name: "Do not use the Custom Origin Trust Store for external subrequests"
sort_date: "2022-03-08"
enable_date: "2022-03-08"
enable_flag: "no_cots_on_external_fetch"
disable_flag: "cots_on_external_fetch"
---

The `no_cots_on_external_fetch` flag disables the use of the [Custom Origin Trust Store](/ssl/origin-configuration/custom-origin-trust-store/) for subrequests from a Cloudflare Worker to hostnames outside the Worker's zone. This covers:

- External (grey-clouded) hostnames.
- Proxied hostnames on another zone, including zones in other accounts. For these subrequests, Cloudflare validates the destination zone's origin certificate against the public trust store instead of the destination zone's Custom Origin Trust Store. If that origin uses a certificate from a private certificate authority, these subrequests can fail with [error 526](/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-526/).

Subrequests to hostnames in the Worker's own zone are not affected.

To use the Custom Origin Trust Store for these subrequests, set the `cots_on_external_fetch` flag on the Worker that makes the subrequest. The owner of the destination zone cannot change this setting.
