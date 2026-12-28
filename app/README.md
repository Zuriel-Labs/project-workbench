# Project Workbench 1.7.0

A dark, responsive, single-owner project command workspace. Review verified work, select exact decisions, manage a durable issue queue, and see actual agent activity without relying on guessed status. This portable distribution contains the complete application source, all schema migrations, local assets, build tooling, API discovery contract, synthetic regression fixtures and a separate Development Field Guide companion.

## Start Locally

Use Node.js >=22.13 (Node 24 recommended), npm, and a terminal. No JavaScript dependency download is needed. The source contains the licensed, pinned Markdown parser and JPEG validator.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run dev -- --host 127.0.0.1 --port 5173
```

Open http://127.0.0.1:5173. This **local-only synthetic demo** is deliberately in-memory, creates no real GitHub issues, and injects a fixture identity. It resets on restart. Do not expose the local test server. The default production Worker bundle contains no demo records and no local identity injection.

For full visual and interaction regression, install Python 3.10+ and Playwright (tested with 1.62.0), and use an existing compatible Chromium executable:

```sh
python -m pip install -r requirements-browser.txt
CHROMIUM_BIN=/path/to/chromium python tests/run-browser-tests.py
```

This runs isolated loopback servers, temporary fixture workspaces, fresh native browser contexts and original generated graphics. It does not use any real account data.

## Fresh Private Hosting

This application is built for the OpenAI Sites Worker runtime with its trusted authentication boundary, managed D1-compatible SQL, private R2-compatible object storage, and native MCP support. It is not a generic public multi-user Worker. A new installation requires an independently authorized Sites account and fresh owner-private Site, database and bucket. See [DEPLOYMENT.md](docs/DEPLOYMENT.md) and [SECURITY.md](SECURITY.md).

## Using The Workspace

- Add projects by exact GitHub repository or Site source. The external agent independently verifies the source; entering a URL alone does not establish identity.
- Review the exact issue draft before issue creation. Owner-approved issues may enter a verified queue; only one active issue per project is dispatchable.
- Maintain actual agent task starts, heartbeats, terminal outcomes and verified pipeline observations. Stale evidence is not proof of completion.
- Review the exact PM Testing Showcase with changes, tests, linked issue/PR/head, attachments and boundaries. Normal merge can be authorized by the exact PM acceptance, not by an arbitrary comment or a changed candidate. Release/deployment authority must be explicit and scope-bound.
- Submit requests with private files, feedback and visual choices. Global option IDs are immutable and choices are not execution approvals.
- Preserve all receipts through retries, failures, candidate supersession, shelving and new-root rollover.

The application is a durable ledger and interface; the trusted external agent performs authorized GitHub, hosting and task operations. It neither provisions nor launches agents independently. Chat/voice intake requires the integrator to map verified owner-authored requests to the appropriate native workflow; no voice listener, automatic chat ingestion or generic cross-application action is built into this distribution.

See [Workflow Reference](docs/WORKFLOW.md), [Native MCP Contract](docs/mcp-tools.json) and [Security Model](SECURITY.md). Run `node scripts/export-contract.mjs` after building to regenerate the contract from the actual Worker rather than guessing tool names.
