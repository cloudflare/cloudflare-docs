import { createHash, createHmac, randomUUID } from "node:crypto";

export const sampleData = Buffer.concat([
	Buffer.alloc(5 * 1024 ** 2, 0x34),
	Buffer.from("sensor run: recovered after interruption\n"),
]);

export function issueGrant(bytes, secret, overrides = {}) {
	const grant = {
		project: "sensors",
		sessionId: randomUUID(),
		bytes: bytes.length,
		sha256: createHash("sha256").update(bytes).digest("hex"),
		exp: Math.floor(Date.now() / 1000) + 900,
		...overrides,
	};
	const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
	const signature = createHmac("sha256", secret)
		.update(payload)
		.digest("base64url");
	return { grant, token: `${payload}.${signature}` };
}

export function uploadRequest(
	origin,
	token,
	method,
	path = "/uploads",
	options = {},
) {
	return fetch(new URL(path, origin), {
		...options,
		method,
		headers: { Authorization: `Bearer ${token}`, ...options.headers },
	});
}
