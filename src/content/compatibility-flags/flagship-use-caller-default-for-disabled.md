---
_build:
  publishResources: false
  render: never
  list: never

name: "Flagship binding returns caller default for disabled flags"
sort_date: "2027-01-12"
enable_date: "2027-01-12"
enable_flag: "flagship_use_caller_default_for_disabled"
disable_flag: "no_flagship_use_caller_default_for_disabled"
---

When `flagship_use_caller_default_for_disabled` is enabled, evaluating a disabled [Flagship](/flagship/) feature flag (`enabled: false`) through the [Flagship Workers binding](/flagship/binding/) (`env.FLAGS`) returns the caller's `defaultValue` and skips `TYPE_MISMATCH` checks against the stored variation, matching OpenFeature and OpenFeature Remote Evaluation Protocol (OFREP) semantics:

- `*Details` methods (`getBooleanDetails`, `getStringDetails`, `getNumberDetails`, `getObjectDetails`, and `getDetails`) return `{ flagKey, value: defaultValue, reason: "DISABLED" }`, preserve flag `metadata` when present, and omit `variant`.
- `*Value` methods (`getBooleanValue`, `getStringValue`, `getNumberValue`, `getObjectValue`, and `getValue`) return `defaultValue` directly (only `*Details` methods include `reason` and `metadata`).
- The deprecated `get()` method returns `defaultValue` when provided and falls back to the stored `default_variation` when omitted.

When `flagship_use_caller_default_for_disabled` is enabled, all `*Details` and `*Value` methods also check for `defaultValue` before evaluating the flag. Omitting `defaultValue` or passing `undefined` at runtime (for example, in untyped JavaScript) throws an error for both enabled and disabled flags, not only disabled ones.

```js
// Flag "new-checkout" is disabled (enabled: false) with default_variation "off" (false),
// and the caller passes true as defaultValue.
const value = await env.FLAGS.getBooleanValue("new-checkout", true);
// With the flag:    true
// Without the flag: false

const details = await env.FLAGS.getBooleanDetails("new-checkout", true);
// With the flag:    { flagKey: "new-checkout", value: true, reason: "DISABLED" }
// Without the flag: { flagKey: "new-checkout", value: false, variant: "off", reason: "DISABLED" }
```

For compatibility dates before `2027-01-12`, add `flagship_use_caller_default_for_disabled` to opt in. For compatibility dates on or after `2027-01-12`, add `no_flagship_use_caller_default_for_disabled` to opt out.

When `no_flagship_use_caller_default_for_disabled` is set (or on compatibility dates before `2027-01-12`), `*Value` methods return the flag's configured `default_variation` value directly, `*Details` methods return that value along with `variant` and `reason: "DISABLED"`, and typed accessors check the type of the stored variation against the requested method.
