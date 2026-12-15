---
name: "Pass `AbortSignal` over RPC"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "enable_abortsignal_rpc"
disable_flag: "disable_abortsignal_rpc"
---

When `enable_abortsignal_rpc` is enabled, an [`AbortSignal`](/workers/runtime-apis/web-standards/#abortcontroller-and-abortsignal) can be passed over [Workers RPC](/workers/runtime-apis/rpc/), on its own, inside another value, or as the `signal` of a [`Request`](/workers/runtime-apis/request/). The receiver gets a signal of its own, which aborts with the sender's reason when the sender's signal aborts, even if that happens after the call has returned.

For most code, this is not the right way to cancel an RPC call. Disposing the call's promise, with [`rpc_dispose_cancels_call`](/workers/configuration/compatibility-flags/#disposing-a-pending-rpc-call-cancels-it), cancels a stateless Worker's work without any code in the callee. Pass a signal when the callee has to stop work itself, such as a Durable Object method, or work that continues after the call returns. Refer to [Canceling calls](/workers/runtime-apis/rpc/lifecycle/#canceling-calls) for examples of both.

Only the sending Worker needs the flag. A `Request` sends its signal if you gave it one. The signal of an incoming request is still not sent, unless the `request_signal_passthrough` flag is enabled.

For compatibility dates before `2027-01-12`, add `enable_abortsignal_rpc` to opt in. For compatibility dates on or after `2027-01-12`, add `disable_abortsignal_rpc` to opt out.

When disabled, sending an `AbortSignal` over RPC, or a `Request` whose signal you created, throws a `DataCloneError`.
