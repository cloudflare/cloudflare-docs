import { DurableObject } from "cloudflare:workers";

interface Env {
	MY_BUCKET: R2Bucket;
	UPLOAD_SESSIONS: DurableObjectNamespace<UploadSession>;
	UPLOAD_SIGNING_SECRET: string;
	UPLOAD_ADMIN_TOKEN: string;
}

interface Grant {
	project: string;
	sessionId: string;
	bytes: number;
	sha256: string;
	exp: number;
}

interface Receipt {
	key: string;
	size: number;
	etag: string;
	sha256: string;
}

interface Session {
	grant: Grant;
	key: string;
	uploadId?: string;
	parts: R2UploadedPart[];
	closed?: "canceled" | "failed";
	receipt?: Receipt;
}

type Action = "start" | "part" | "status" | "complete" | "cancel";
const partSize = 5 * 1024 ** 2;
const routes: Record<string, Action | undefined> = {
	"POST /uploads": "start",
	"PUT /uploads/part": "part",
	"GET /uploads": "status",
	"POST /uploads/complete": "complete",
	"DELETE /uploads": "cancel",
	"POST /uploads/revoke": "cancel",
};

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(
		atob(value.replace(/-/g, "+").replace(/_/g, "/")),
		(character) => character.charCodeAt(0),
	);
}

async function verifyGrant(
	header: string | null,
	secret: string,
): Promise<Grant | null> {
	const match = /^Bearer ([\w-]{1,512})\.([\w-]{43})$/i.exec(header ?? "");
	if (!match) return null;

	try {
		const [, payload, signature] = match;
		const key = await crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode(secret),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["verify"],
		);
		const valid = await crypto.subtle.verify(
			"HMAC",
			key,
			decodeBase64Url(signature),
			new TextEncoder().encode(payload),
		);
		if (!valid) return null;

		const grant: Grant = JSON.parse(
			new TextDecoder().decode(decodeBase64Url(payload)),
		);
		const now = Math.floor(Date.now() / 1000);
		if (
			typeof grant.project !== "string" ||
			!/^[a-z0-9-]{1,64}$/.test(grant.project) ||
			typeof grant.sessionId !== "string" ||
			!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(grant.sessionId) ||
			!Number.isSafeInteger(grant.bytes) ||
			grant.bytes < 1 ||
			grant.bytes > 20 * partSize ||
			typeof grant.sha256 !== "string" ||
			!/^[a-f0-9]{64}$/.test(grant.sha256) ||
			!Number.isSafeInteger(grant.exp) ||
			grant.exp <= now ||
			grant.exp > now + 3600
		)
			return null;

		return grant;
	} catch {
		return null;
	}
}

function retry(message: string, status: number): Response {
	return new Response(message, { status, headers: { "Retry-After": "1" } });
}

async function sha256(body: ReadableStream): Promise<string> {
	const stream = new crypto.DigestStream("SHA-256");
	const [, digest] = await Promise.all([body.pipeTo(stream), stream.digest]);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

export class UploadSession extends DurableObject<Env> {
	private busy = false;

	async handle(
		grant: Grant,
		action: Action,
		partNumber: number,
		body: ReadableStream | null,
	): Promise<Response> {
		if (Date.now() >= grant.exp * 1000) {
			return new Response("Upload grant expired. Request a new upload.", {
				status: 401,
			});
		}
		if (this.busy)
			return retry("An upload operation is in progress. Retry.", 409);
		this.busy = true;
		try {
			return await this.run(grant, action, partNumber, body);
		} catch (error) {
			console.error("Multipart upload operation failed", error);
			return retry("Upload operation failed. Retry the same request.", 503);
		} finally {
			this.busy = false;
		}
	}

	private async run(
		grant: Grant,
		action: Action,
		partNumber: number,
		body: ReadableStream | null,
	): Promise<Response> {
		const storage = this.ctx.storage;
		const bucket = this.env.MY_BUCKET;
		const saved = await storage.get<Session>("session");
		const session: Session = saved ?? {
			grant,
			key: `staging/${grant.project}/${grant.sessionId}`,
			parts: [],
		};
		const partCount = Math.ceil(grant.bytes / partSize);
		if (
			session.grant.bytes !== grant.bytes ||
			session.grant.sha256 !== grant.sha256 ||
			session.grant.exp !== grant.exp
		) {
			return new Response("Grant does not match this upload session.", {
				status: 403,
			});
		}

		if (session.receipt) {
			if (action === "complete" || action === "status" || action === "start") {
				return Response.json(session.receipt);
			}
			return new Response("Upload already completed.", { status: 409 });
		}
		if (action === "cancel") {
			if (!saved) await storage.setAlarm(grant.exp * 1000 + 60_000);
			session.closed = "canceled";
			await storage.put("session", session);
			await this.discard(session);
			return new Response(null, { status: 204 });
		}
		if (session.closed === "canceled") {
			return new Response("Upload canceled. Request a new upload.", {
				status: 410,
			});
		}
		if (session.closed === "failed") {
			return new Response(
				"Upload failed integrity verification. Request a new upload.",
				{ status: 422 },
			);
		}
		if (action === "start") {
			if (!session.uploadId) {
				await storage.setAlarm(grant.exp * 1000 + 60_000);
				const upload = await bucket.createMultipartUpload(session.key);
				session.uploadId = upload.uploadId;
				await storage.put("session", session);
			}
			return Response.json({ partCount, partSize, parts: session.parts });
		}
		if (!session.uploadId) {
			return new Response("Upload not started. Send POST /uploads first.", {
				status: 404,
			});
		}
		if (action === "status")
			return Response.json({ partCount, partSize, parts: session.parts });

		const upload = bucket.resumeMultipartUpload(session.key, session.uploadId);
		if (action === "part" && body) {
			const existing = session.parts.find(
				(part) => part.partNumber === partNumber,
			);
			if (existing) return Response.json(existing);
			const length = Math.min(
				partSize,
				grant.bytes - (partNumber - 1) * partSize,
			);
			const { readable, writable } = new FixedLengthStream(length);
			const stop = new AbortController();
			const transfer = body.pipeTo(writable, {
				signal: AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]),
			});
			const write = upload.uploadPart(partNumber, readable).catch((error) => {
				stop.abort();
				throw error;
			});
			const [piped, uploaded] = await Promise.allSettled([transfer, write]);
			if (piped.status === "rejected") throw piped.reason;
			if (uploaded.status === "rejected") throw uploaded.reason;
			session.parts.push(uploaded.value);
			await storage.put("session", session);
			return Response.json(uploaded.value);
		}
		if (session.parts.length !== partCount) {
			return new Response(
				"Upload is missing parts. Check GET /uploads and retry.",
				{ status: 409 },
			);
		}
		const parts = session.parts.toSorted(
			(left, right) => left.partNumber - right.partNumber,
		);
		const completed =
			(await bucket.head(session.key)) ?? (await upload.complete(parts));
		const object = await bucket.get(session.key);
		if (object?.version !== completed.version) {
			await object?.body.cancel();
			return retry(
				"Could not read the completed object. Retry completion.",
				503,
			);
		}
		const digest =
			object.size === grant.bytes ? await sha256(object.body) : null;
		if (digest !== grant.sha256) {
			if (digest === null) await object.body.cancel();
			session.closed = "failed";
			await storage.put("session", session);
			await bucket.delete(session.key);
			return new Response(
				"Upload failed integrity verification. Request a new upload.",
				{ status: 422 },
			);
		}

		session.receipt = {
			key: object.key,
			size: object.size,
			etag: object.httpEtag,
			sha256: digest,
		};
		await storage.put("session", session);
		return Response.json(session.receipt);
	}

	private async discard(session: Session): Promise<void> {
		const bucket = this.env.MY_BUCKET;
		if (session.uploadId) {
			await bucket.resumeMultipartUpload(session.key, session.uploadId).abort();
		}
		await bucket.delete(session.key);
	}

	async alarm(): Promise<void> {
		const storage = this.ctx.storage;
		if (this.busy) {
			await storage.setAlarm(Date.now() + 60_000);
			return;
		}
		this.busy = true;
		try {
			const session = await storage.get<Session>("session");
			if (session && !session.receipt) await this.discard(session);
			await storage.deleteAll();
		} finally {
			this.busy = false;
		}
	}
}

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		const action = routes[`${request.method} ${url.pathname}`];
		if (!action) return new Response("Unknown upload route.", { status: 404 });
		if (url.pathname === "/uploads/revoke") {
			const encoder = new TextEncoder();
			const token = encoder.encode(
				request.headers.get("x-upload-admin-token") ?? "",
			);
			const secret = encoder.encode(env.UPLOAD_ADMIN_TOKEN);
			if (
				secret.length === 0 ||
				token.length !== secret.length ||
				!crypto.subtle.timingSafeEqual(token, secret)
			) {
				return new Response("Invalid revocation credential.", { status: 401 });
			}
		}

		const grant = await verifyGrant(
			request.headers.get("authorization"),
			env.UPLOAD_SIGNING_SECRET,
		);
		if (!grant)
			return new Response("Invalid or expired upload grant.", { status: 401 });
		let partNumber = 0;
		if (action === "part") {
			const number = url.searchParams.get("number") ?? "";
			partNumber = Number(number);
			if (
				!/^[1-9][0-9]*$/.test(number) ||
				partNumber > Math.ceil(grant.bytes / partSize)
			) {
				return new Response("Part number is outside the upload plan.", {
					status: 400,
				});
			}
			const length = Math.min(
				partSize,
				grant.bytes - (partNumber - 1) * partSize,
			);
			if (
				!request.body ||
				request.headers.get("content-length") !== String(length)
			) {
				return new Response(
					`Part ${partNumber} requires exactly ${length} bytes.`,
					{ status: 400 },
				);
			}
		} else if (request.body && request.headers.get("content-length") !== "0") {
			return new Response("This upload route does not accept a request body.", {
				status: 400,
			});
		}

		const session = env.UPLOAD_SESSIONS.getByName(
			`${grant.project}/${grant.sessionId}`,
		);
		return session.handle(
			grant,
			action,
			partNumber,
			action === "part" ? request.body : null,
		);
	},
} satisfies ExportedHandler<Env>;
