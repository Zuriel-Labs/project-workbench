# Project Workbench 1.7.0 — Portable Workspace Package

A self-contained owner-private Workbench application and Development Field Guide companion. This distribution is intended to let another authorized operator reproduce the software, not a previous workspace's data or identity.

| Folder | Contents |
| --- | --- |
| [app/](app/README.md) | Complete dark responsive UI, production Worker, private attachment and queue logic, eleven schema migrations, build tooling, local fixture, native MCP contract, test suites and security/deployment docs. |
| [field-guide/](field-guide/README.md) | Reusable Guide viewer, synthetic reference/capture catalog and release history, twenty newly generated demonstration captures, renderer/pack transport tools, optional private packed-storage adapter and tests. |

Both folders are independent packages. To run Workbench locally, enter `app/` and follow its README. To run the documentation companion, enter `field-guide/` and follow its README. No deployed service, personal configuration, account records, credentials, operational history, actual project data or prior user assets are included. Both applications must be provisioned into new owner-private instances for hosted use.

The built artifacts are included solely for convenience, with identity-free hosting templates. Rebuild locally, then configure a fresh Site only when ready for deployment. The source of truth remains the packaged source, schema, manifests and fixture data.

## Verify

From the ZIP's extracted root, run:

```sh
python3 scripts/verify-package.py
```

This verifies the exact manifest and file inventory, excludes deployment credentials and generated local state, and checks identifier-pattern hygiene. It does not prove the identity of a deployed Site or substitute for security review. See [VALIDATION.md](VALIDATION.md) for the verified test scope and limits.

## Licensing And Source

Original application distribution is provided by its authorized owner. No additional public source license is asserted here. Third-party notices for the vendored Markdown renderer and JPEG validator are retained within `app/`. Review the repository owner's terms before redistribution. All included demonstration visuals, project labels and historical examples are synthetic; no actual account data or inherited application capture history is present.
