# Security And Isolation

This release is designed for one authorized owner per independently provisioned private Site, not multi-tenant hosting. The Workbench project ledger is global within a database; access isolation therefore depends on the trusted Sites gateway and separate bindings. Do not put unrelated owners in a shared workspace, publish the Site publicly, expose the Worker directly to clients able to forge identity headers, or reuse another owner's database/storage.

The Worker trusts the managed `oai-authenticated-user-id` identity header. This is not an authentication implementation for an arbitrary host. A direct Worker deployment without the managed boundary is unsupported and unsafe. Browser writes require exact Origin, and native tool calls reject browser-origin requests. Discovery exposes only static tool metadata before authentication; actual data calls require the managed owner identity.

Private visual/review/issue attachments use bounded verified bytes, hashes and immutable manifests, with owner-bound private storage routes. Raw HTML and unsafe Markdown links are not executed. No public asset upload or unreviewed source action is performed automatically. The application does not infer authority from external text, a URL, issue existence, or an agent's assertion.

The loopback demo deliberately injects a synthetic owner identity and uses memory-only storage. It is restricted to localhost and must never be proxied externally. All supplied capture/test records are synthetic. Production configuration files, environment variables, database snapshots, runtime logs, real project records and real user identities are excluded from this release.

Keep dependency notices with the vendored parser and JPEG validator. Inspect updates to runtime identity contracts and dependency versions before production deployment. For a security concern, report through the repository's private security-reporting mechanism where available; avoid publishing credentials or real owner records.
