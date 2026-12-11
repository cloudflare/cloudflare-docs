---
name: "Disposing a pending RPC call cancels it"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "rpc_dispose_cancels_call"
disable_flag: "no_rpc_dispose_cancels_call"
---

When `rpc_dispose_cancels_call` is enabled, disposing the promise returned by a [Workers RPC](/workers/runtime-apis/rpc/) call while the call is still in progress cancels the call. The promise rejects with an `AbortError`. This lets a caller stop waiting for a call it no longer needs, for example when a `using` declaration goes out of scope before the call has returned:

```js
{
	using pending = env.MY_SERVICE.slowMethod();
	// ...
} // If slowMethod() has not returned yet, the call is canceled here.
```

The flag only changes the caller's behavior. When a call is canceled, the callee releases the caller's capabilities right away, disposing the stubs it received as arguments, so the callee's [execution context](/workers/runtime-apis/rpc/lifecycle/#end-of-event-handler--execution-context) can end unless it holds other stubs or has pending [`ctx.waitUntil()`](/workers/runtime-apis/context/#waituntil) tasks. The method's JavaScript is not interrupted, but when the callee is a stateless Worker, its pending I/O is canceled when its execution context ends, the same as when an HTTP client disconnects. A canceled call is reported with a `canceled` outcome, like a `fetch()` handler whose client went away.

A [Durable Object](/durable-objects/)'s pending I/O belongs to the object, not to the call that started it, so canceling a call does not stop the work: the method runs to completion, just as a Durable Object's `fetch()` handler keeps running when its client disconnects. If a Durable Object method needs to stop early, pass it an [`AbortSignal`](/workers/runtime-apis/web-standards/#abortcontroller-and-abortsignal), which needs the [`enable_abortsignal_rpc`](/workers/configuration/compatibility-flags/#pass-abortsignal-over-rpc) flag, and abort the signal when you dispose the call. Refer to [Canceling calls](/workers/runtime-apis/rpc/lifecycle/#canceling-calls) for an example.

For compatibility dates before `2027-01-12`, add `rpc_dispose_cancels_call` to opt in. For compatibility dates on or after `2027-01-12`, add `no_rpc_dispose_cancels_call` to opt out.

When disabled, disposing a pending RPC promise does not cancel the call. The call runs to completion, and its result is disposed when it arrives.
