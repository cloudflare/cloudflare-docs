import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const workerName = "revocable-multipart-uploads";

export default defineConfig({
	worker: {
		name: workerName,
		compatibilityDate: "2026-11-19",
		entrypoint,
		exports: { UploadSession: exports.durableObject({ storage: "sqlite" }) },
		env: {
			MY_BUCKET: bindings.r2({ name: "private-upload-staging" }),
			UPLOAD_SESSIONS: bindings.durableObject({
				worker: workerName,
				exportName: "UploadSession",
			}),
			UPLOAD_SIGNING_SECRET: bindings.secret(),
			UPLOAD_ADMIN_TOKEN: bindings.secret(),
		},
	},
});
