import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant, sampleData, uploadRequest } from "./client.mjs";

const origin = process.env.UPLOAD_ORIGIN ?? "http://localhost:5173";
const secret = process.env.UPLOAD_SIGNING_SECRET;
const adminToken = process.env.UPLOAD_ADMIN_TOKEN;
assert.ok(secret && adminToken, "Set both upload secrets in .dev.vars.");
const partSize = 5 * 1024 ** 2;
const firstPart = sampleData.subarray(0, partSize);
const lastPart = sampleData.subarray(partSize);

async function send(token, expected, method, path, options) {
	const response = await uploadRequest(origin, token, method, path, options);
	const text = await response.text();
	assert.equal(response.status, expected, text);
	return response.headers.get("content-type")?.includes("application/json")
		? JSON.parse(text)
		: text;
}

test("rejects a changed signature, expired grants, invalid projects, and oversized grants", async () => {
	const { token } = issueGrant(sampleData, secret);
	await send(`${token}x`, 401, "POST");
	for (const overrides of [
		{ exp: 1 },
		{ project: "../other" },
		{ bytes: 100 * 1024 ** 2 + 1 },
	]) {
		await send(issueGrant(sampleData, secret, overrides).token, 401, "POST");
	}
});

test("tracks resumable parts and returns the same receipt on retry", async () => {
	const { grant, token } = issueGrant(sampleData, secret);
	assert.deepEqual(await send(token, 200, "POST"), {
		partSize,
		partCount: 2,
		parts: [],
	});
	await send(token, 400, "PUT", "/uploads/part?number=2", {
		body: lastPart.subarray(1),
	});
	await send(token, 400, "PUT", "/uploads/part?number=3", { body: lastPart });
	const second = await send(token, 200, "PUT", "/uploads/part?number=2", {
		body: lastPart,
	});
	assert.deepEqual((await send(token, 200, "GET")).parts, [second]);
	await send(token, 409, "POST", "/uploads/complete");
	const first = await send(token, 200, "PUT", "/uploads/part?number=1", {
		body: firstPart,
	});
	assert.deepEqual(
		await send(token, 200, "PUT", "/uploads/part?number=1", {
			body: firstPart,
		}),
		first,
	);
	const receipt = await send(token, 200, "POST", "/uploads/complete");
	assert.equal(receipt.sha256, grant.sha256);
	assert.equal(receipt.size, grant.bytes);
	assert.deepEqual(
		await send(token, 200, "POST", "/uploads/complete"),
		receipt,
	);
	assert.deepEqual(await send(token, 200, "GET"), receipt);
});

test("honors uploader cancellation and backend revocation before an upload starts", async () => {
	const { token } = issueGrant(sampleData, secret);
	await send(token, 200, "POST");
	await send(token, 200, "PUT", "/uploads/part?number=2", { body: lastPart });
	await send(token, 204, "DELETE");
	await send(token, 410, "POST");

	const revoked = issueGrant(sampleData, secret).token;
	await send(revoked, 204, "POST", "/uploads/revoke", {
		headers: { "X-Upload-Admin-Token": adminToken },
	});
	await send(revoked, 410, "POST");
});

test("requires a backend credential to revoke an upload with an accepted part", async () => {
	const { token } = issueGrant(sampleData, secret);
	await send(token, 200, "POST");
	await send(token, 200, "PUT", "/uploads/part?number=1", { body: firstPart });
	await send(token, 401, "POST", "/uploads/revoke");
	await send(token, 200, "GET");
	await send(token, 204, "POST", "/uploads/revoke", {
		headers: { "X-Upload-Admin-Token": adminToken },
	});
	await send(token, 410, "PUT", "/uploads/part?number=2", { body: lastPart });
	await send(token, 410, "POST", "/uploads/complete");
});

test("rejects a completed object that does not match the grant's digest", async () => {
	const { token } = issueGrant(Buffer.from("data"), secret);
	await send(token, 200, "POST");
	await send(token, 200, "PUT", "/uploads/part?number=1", {
		body: Buffer.from("oops"),
	});
	await send(token, 422, "POST", "/uploads/complete");
	await send(token, 422, "POST", "/uploads/complete");
});
