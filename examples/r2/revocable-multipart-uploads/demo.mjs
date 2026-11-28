import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { issueGrant, sampleData, uploadRequest } from "./client.mjs";

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { revoke: { type: "boolean" } },
});
const origin = positionals[0] ?? "http://localhost:5173";
const secret = process.env.UPLOAD_SIGNING_SECRET;
const adminToken = process.env.UPLOAD_ADMIN_TOKEN;
assert.ok(secret, "Set UPLOAD_SIGNING_SECRET in .dev.vars.");
if (values.revoke)
	assert.ok(adminToken, "Set UPLOAD_ADMIN_TOKEN in .dev.vars.");
const { grant, token } = issueGrant(sampleData, secret);

async function call(method, path, body) {
	const response = await uploadRequest(origin, token, method, path, { body });
	if (!response.ok)
		throw new Error(`${response.status}: ${await response.text()}`);
	return response.json();
}

const { partSize, partCount } = await call("POST");
await call("PUT", "/uploads/part?number=1", sampleData.subarray(0, partSize));
if (values.revoke) {
	await revokeUpload();
} else {
	await resumeUpload();
}

async function revokeUpload() {
	const revoked = await uploadRequest(
		origin,
		token,
		"POST",
		"/uploads/revoke",
		{
			headers: { "X-Upload-Admin-Token": adminToken },
		},
	);
	assert.equal(revoked.status, 204, await revoked.text());
	console.log("204: Backend revoked the upload.");

	const resumed = await uploadRequest(
		origin,
		token,
		"PUT",
		"/uploads/part?number=2",
		{
			body: sampleData.subarray(partSize),
		},
	);
	const message = await resumed.text();
	assert.equal(resumed.status, 410, message);
	console.log(`${resumed.status}: ${message}`);
}

async function resumeUpload() {
	const { parts } = await call("GET");
	assert.deepEqual(
		parts.map(({ partNumber }) => partNumber),
		[1],
	);
	const uploaded = new Set(parts.map(({ partNumber }) => partNumber));

	for (let partNumber = 1; partNumber <= partCount; partNumber++) {
		if (uploaded.has(partNumber)) continue;
		const body = sampleData.subarray(
			(partNumber - 1) * partSize,
			partNumber * partSize,
		);
		await call("PUT", `/uploads/part?number=${partNumber}`, body);
	}

	const receipt = await call("POST", "/uploads/complete");
	assert.equal(receipt.size, grant.bytes);
	assert.equal(receipt.sha256, grant.sha256);
	assert.deepEqual(await call("POST", "/uploads/complete"), receipt);
	assert.deepEqual(await call("GET"), receipt);
	console.log("Resumed the upload after part 1. Verified the receipt:");
	console.log(JSON.stringify(receipt, null, 2));
}
