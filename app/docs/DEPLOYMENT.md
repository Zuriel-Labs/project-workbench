# Deploy A Fresh Private Workspace

## Requirements

The production source is a Sites Worker, not the local demo HTTP server. It requires the managed identity gateway, an isolated D1 database bound as `DB`, private R2 object storage bound as `BOARDS`, and the Sites MCP capability. Never reuse another workspace's Site ID, database, bucket, plugin installation or credentials.

1. In your authorized Sites tooling, create a new owner-only Site. Verify sharing grants explicitly: sole owner, no public link or external editors/viewers. Choose fresh bindings.
2. Save the newly issued Site ID in an ignored local configuration file:

   ```sh
   node scripts/configure-site.mjs --project-id <fresh-site-id>
   npm ci --offline --ignore-scripts --no-audit --no-fund
   npm run build && npm test
   ```

   The configure command refuses overwrite. The built source contains `dist/server/index.js`, `dist/.openai/hosting.json` and numbered schema migrations in `dist/.openai/drizzle/`. Without fresh configuration, the template has no project ID and is intentionally not provisioned for a hosted deployment.
3. Using your supported Sites source deployment mechanism, provide the built Worker, hosting metadata and schema migrations. Do not provide the demo script, fixture records, personal identifiers, credentials or a copied database. No deployment is initiated by the package scripts.
4. Before registering any real project, verify actual deployed release, owner-only sharing, authentication on browser and MCP, empty `get_workspace.projects`, and private bucket access. Attempt access signed out or as an unrelated unauthorized user: requests should be denied by the hosted gateway. A nonempty fresh workspace is a migration/configuration error; stop and resolve it without deleting data.
5. Connect the native private MCP plugin for your own new Site. Discover its actual methods. Verify `get_workspace` and `list_requests` before registering your own authorized sources, then run a disposable synthetic work item to confirm end-to-end authentication and receipt handling. A local SQLite adapter is not proof that managed storage/deployment is configured properly.

## Agent Reconciliation

Use an independently authorized external agent with access to the relevant source repositories, hosting service and worker lifecycle. It must read the actual native Workbench workspace and current source evidence, claim the exact request/queue reservation, record actual task starts, update only verified running tasks and finish only on verified outcomes. Reconcile at a bounded interval shorter than the ten-minute worker lease; five minutes is a reasonable starting cadence. Record sync health only after the actual poll. Polling must not infer task completion or retry side effects blindly.

Use stable operation IDs, exact revision CAS, immutable approval receipts, exact PR heads and fresh observations. Verify permissions and deployment scope at action time. Approval to create an issue does not authorize merging or deploying; approval of one candidate does not authorize the next. External work and account-specific automation are deliberately not included.

The Field Guide companion is independently packaged and should use its own fresh Site configuration and fictional fixture until you add your own approved captures. Its URL can be registered only after actual verification.
