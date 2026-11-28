# Revocable multipart uploads with R2 and Workers

This project demonstrates a Worker that validates a signed upload grant and a Durable Object that tracks upload state. The Worker only accepts the object when its SHA-256 digest matches the grant. This example does not include user authentication or an endpoint that serves the staged object.

Use Node.js 24.22 or later in the 24.x series. Install the project dependencies with `npm install`.

1. Create a `.dev.vars` file with different, randomly generated values for `UPLOAD_SIGNING_SECRET` and `UPLOAD_ADMIN_TOKEN`.
2. Start the local Worker with `npm run dev`.
3. In another terminal, run `npm run demo -- http://localhost:5173` to upload a two-part object, resume after its first part, and verify the receipt. Use the address printed by the dev server if it differs.
4. Run `npm run demo -- http://localhost:5173 --revoke` to revoke another upload after its first part. The Worker returns `410 Gone` when the client tries to send the second part.
5. Run `npm test` against the local Worker to exercise invalid grants, invalid parts, resume, duplicate completion, cancellation, revocation, and incorrect checksums. Set `UPLOAD_ORIGIN` if the dev server uses a different address.

Run `npm run typecheck` to generate Workers types and check the Worker before modifying it. See the [R2 tutorial](https://developers.cloudflare.com/r2/tutorials/revocable-multipart-uploads/) for deployment and cleanup.
