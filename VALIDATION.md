# Verification And Known Limits

## Build And Runtime

- App: Node 24.24.0, npm 11.21.3, no JavaScript dependencies fetched; lockfile install, deterministic build, all 61 Worker tests pass, zero skipped.
- Native MCP discovery exported 54 tool definitions from the built Worker. All 11 SQL migrations applied from an empty memory-only SQLite database implementing the production D1-style interface. Migration tests also exercise prior synthetic persisted records.
- Anonymous production UI/data and private tool calls denied; discovery returns static schema only. Production bundle verified not to contain a demo identity or seeded projects. Private payload SHA/raster, isolation, owner route, safe Markdown, idempotency and stale/changed candidate cases covered by the Worker suite.
- Guide: original reusable renderer, newly generated fictional capture catalog (20 current/legacy captures and 12 stable references), five native Chromium profiles, private packed-storage seed/append/rollback/hash/multipart/authorization tests passed. Companion manifest verified independently.
- Browser tools: Python 3.12, Playwright 1.62.0, Pillow 13.0.0, Chromium 138.0.7204.0. All 12 native app browser suites pass across 42 viewport/workflow profiles (including targeted corrected test reruns). Actual headless Chromium tests use isolated loopback servers and synthetic state. Native browser assertions have been updated to match current input normalization and responsive UI, not altered to bypass persistence or authorization checks.

The included build artifacts are identity-free. The packaged source is derived from the current application behavior with only portable identity/configuration substitutions, documentation, generated fixtures and test improvements. This release does not alter existing live workspaces.

## Integration Limits

- Hosted deployment, fresh hosted-plugin installation, physical mobile/tablet devices, non-Chromium browser behavior, and real remote services are not claimed verified by these local tests. Verify actual managed identity, SQL and private object-storage bindings after provisioning.
- The local demo impersonates only a synthetic owner and cannot validate the provider's managed identity and account ACL enforcement. The production package depends on that owner-only hosting boundary and is not multi-tenant.
- Workbench records authority and verified evidence; it does not deploy, merge, open GitHub issues, launch workers, or schedule itself without a separate trusted external integration.
- **Known current issue-intake gap:** a directly published standalone issue-draft gate (including a verified chat/voice approval) does not carry an Issue Request identity and its generic handled receipt does not automatically append an approved created issue to the managed queue. The normal request-bound receipt flow does. Integrators should use the exact request-bound workflow for reliable automatic queue entry. This package does not claim chat/voice and browser intake parity without an external source-mapping integration.
- **Known current dispatch gap:** a queue root reserved against a worker task that is later permanently paused cannot be completed solely by recording a different worker's completion. The original dispatch record is immutable; completion requires its exact task to be completed. No fabricated completion or silent queue bypass is acceptable. Keep the root verification-pending until an explicitly verified continuation mechanism exists.
- The Guide captures and release history demonstrate its reusable renderer using fictional content and newly rendered screenshots; they are not visual evidence of a real deployment. The optional packed adapter requires recipient-supplied trusted identity and private storage bindings.

## Privacy

Every bundled path is listed in `MANIFEST.sha256`. Real identity-bearing configuration, live state, original owner artifacts, historical screenshots, credentials and private service identifiers were excluded. Source, fixture data, decoded Guide transport and image metadata were checked before packaging. The package ships third-party notices with the vendored source. Never repurpose the synthetic approval or example links as evidence of real owner authority.
