# Development Field Guide — Portable Template

A complete small, static, versioned example with an interactive capture index, Full/Tablet/Mobile profiles, independent orientations, measured bidirectional visual references, search, stable selection, feedback drafts, exact clipboard payloads, capture provenance, release notes, and a separate legacy release. The sample is fictional. Its 20 PNG files were captured from the included original example page using an isolated native Chromium browser at five CSS viewport sizes; no physical phones or tablets were tested. No actual project captures, history, credentials or deployed configuration are included.

## Run Locally

Requirements: Python 3.10+, a modern browser with ES modules, Web Crypto, ResizeObserver, Clipboard API and DecompressionStream; Node.js 22+ for optional npm commands and packed-storage tests. No framework or dependency install is needed to view the already built example.

```sh
python3 scripts/serve.py
# Open http://127.0.0.1:8765
```

Use localhost (secure browser context) or HTTPS for Clipboard/Web Crypto. The development server is loopback-only; it is not production authentication. Use an independently configured private authenticated origin for confidential guide content; a metadata audience label alone is not access control.

## Reuse For A Project

- Start an independent current-release screen inventory. Record actual applicable screen/state/profile combinations, not only screens changed by the latest patch. Preserve exact historical releases, asset bytes and stable IDs. Mark unavailable profiles explicitly; never stretch or mislabel old captures.
- Replace the example identity in `dist/index.html`, and in `data/guide-index.json`. Replace the sample catalog and screenshot directory with authorized new project evidence. Keep capture provenance, measured DOM/control coordinates (percentage bounds), actual source/build, native size and digest. Separate Guide version from application version. Use the synthetic generator to learn the JSON shape, not to fabricate actual application captures.
- `data/reference-catalog.json` owns permanent screen/reference IDs; `data/guide-index.json` maps release, current/legacy classification, screen, orientation and actual capture ID. Capture IDs and raster paths are immutable. Each current release includes every applicable screen. On unchanged reuse document and verify exact source/render equivalence. On real captures review sensitive content, remove unrelated account information and preserve truthfully labeled original provenance.
- Verify every reference in both directions, exact copied reference context, feedback drafts, and layout at desktop, tablet and mobile. Measure visual reference rectangles on actual capture, not guessed coordinates. Full is default. The viewer supports historical Full captures; legacy profile availability is not inferred from current captures.
- Run `npm run build` (or `python3 scripts/build_transport.py`) to encode the two documents losslessly. It writes digest-named assets and SHA-256 manifests. For long-lived deployments ensure source/manifest cache revalidation and immutable digest assets, and never overwrite historical raster paths.

## Native Tests

In your own disposable environment install Playwright and its approved Chromium browser. No runtime download happens automatically on build or start. For example:

```sh
python3 -m pip install -r requirements-test.txt
python3 -m playwright install chromium
npm test
```

Alternatively use an already approved browser binary via `CHROMIUM_BIN=/path/to/chromium npm test`. `npm run capture:example` regenerates the *fictional* sample at the five browser viewport profiles; then build the transport again and test. Do not run the capture generator over real evidence. Test creates a temporary loopback server and isolated browser contexts. Clipboard verification reads only the fictional string it generated.

## Host Your Own Small Guide

Serve only `dist/` on a private authenticated host (or static host for explicitly public-safe content). A new compatible private static Site can use the supplied hosting template; configure the ID of your own separately created private Site with `npm run configure:site -- YOUR_SITE_ID`. This only creates an ignored local hosting file, never publishes. Bind and verify owner-only access independently before any confidential content is served. No account or live Site ID is shipped.

## Optional Large-History Storage

For an archive larger than your static host supports, `storage/` supplies the reusable content-addressed pack builder, exact migration runtime and read-only adapter. This is optional and not needed to run the included example. See [Private Packed Storage](storage/README.md) for prerequisites and the tested local contract. No storage binding, account, private pack, access rule or provider deployment is supplied. The adapter requires a trusted host implementation of owner authentication; it intentionally refuses requests without it.

## Test Receipt

Native Chromium 138: fixture capture 20 frames; 12 stable IDs; both complete fictional release sets. Five native CSS viewport viewer checks passed. Packed storage locally verified with disposable synthetic objects, including preserved old paths, exact bytes, immutable append, bounded multipart reads and rejected corrupted slice. No provider deployment, actual project history, live owner accounts or physical mobiles were used.
