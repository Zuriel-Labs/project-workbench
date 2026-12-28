# Private Packed Storage (Optional)

Default use remains static. This folder contains server-side reusable logic; do not deploy it as ordinary static assets. A supported Workers-style host requires an authenticated server request context, a private R2-compatible object binding supplied as `env.GUIDE_ARCHIVE`, Web Crypto/Fetch APIs, conditional immutable writes, metadata, HEAD and bounded range reads. Verify provider capabilities and limits on your own authorized host first.

The packaged migration and read-only modules use injected `getOwnerId(request, env)`. **Your host must verify a trusted server-side authenticated identity is the designated owner**, and return its stable identifier only for that owner; otherwise return null. Never derive this directly from a client-supplied header, query string or unverified browser data. If unavailable the adapter denies requests. The owner hash anchor further restricts subsequent seeded reads. Do not expose a seed deployment before owner authentication and private access are verified.

## Prepare

```sh
python3 storage/pack.py dist private-storage/initial
python3 storage/pack.py dist private-storage/next --parent private-storage/initial/manifest.json
npm run test:storage
```

The second command is for an independently prepared next guide after preserving all historical capture paths; it fails if those are dropped or overwritten. The generated manifest binds exact path, MIME, length, SHA-256 and pack slices. The builder allows only static known extensions, rejects symlinks/path traversal and >4 MiB ordinary assets; only the digest-named encoded catalog/index transport can span two bounded parts (max 8 MiB). Older immutable packs are not rewritten. Generated packs are deliberately excluded from this distribution.

## Integrate and Verify

A trusted server-side entrypoint imports `makeGuideWorker` from `runtime.mjs` for the temporary seed mode and `makeReadOnlyGuideWorker` from `readonly.mjs` for normal operation. Supply the verified manifest envelope and your verified `getOwnerId` callback as one object, plus the private storage binding. The migration only accepts exact predeclared same-origin pack bytes with manifest scope, digest, size, conditional writes and receipts; no arbitrary objects or deletion. Initial migration must complete before using the read-only viewer. An append requires the prior sealed archive; existing paths remain served by the seed worker until full sealing; switch the exact final read-only worker only after verification. Keep the preceding manifest and objects for rollback. Disable the migration route in the final deployment (the read-only module does this). Never put owner identity, credentials, actual storage objects or private history in source.

`node tests/test_storage.mjs` exercises both real reusable server modules against an in-memory R2-like fixture, including seed, idempotent upload, append, preserved prior paths and rollback, exact MIME/hash, denial without authenticated owner, read-only enforcement and a two-part integrity corruption test. The synthetic oversized transport is test-only. Actual provider provisioning, authentication wiring and production traffic are deliberately unconfigured and unverified; those require the recipient's own private environment and explicit deployment approval.
