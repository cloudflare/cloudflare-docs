import { expect, test } from "vitest";

import { toRSSHtml } from "./rss-html";

test("toRSSHtml removes build-machine paths and makes links absolute", async () => {
	const html = await toRSSHtml(
		`<table><tbody><tr><td><rule-id id="4dc034ab293145e4b0b27e20154b29a0" data-astro-cid-abc><button class="px-0"><code>...154b29a0</code></button></rule-id><script type="module" src="/home/runner/work/cloudflare-docs/src/components/RuleID.astro?astro&type=script&index=0&lang.ts"></script></td><td><a href="/waf/">WAF</a></td></tr></tbody></table>`,
	);

	expect(html).toBe(
		`<table><tbody><tr><td>4dc034ab293145e4b0b27e20154b29a0</td><td><a href="https://developers.cloudflare.com/waf/">WAF</a></td></tr></tbody></table>`,
	);
});
