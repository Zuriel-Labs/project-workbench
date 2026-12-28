CREATE TABLE projects (id TEXT PRIMARY KEY, kind TEXT NOT NULL, source_id TEXT NOT NULL, name TEXT NOT NULL, source_url TEXT NOT NULL, registered_at TEXT NOT NULL, observed_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, desired TEXT NOT NULL DEFAULT 'available', workflow TEXT NOT NULL DEFAULT 'verification_pending', observation TEXT, evidence TEXT, guide_url TEXT, checkpoint TEXT, UNIQUE(kind,source_id));
--> statement-breakpoint
CREATE TABLE gates (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), scope_key TEXT NOT NULL, scope TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, source_ref TEXT NOT NULL, observed_at TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', accepted_at TEXT, handled_at TEXT, handled_ref TEXT, UNIQUE(project_id,scope_key));
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending_gate ON gates(project_id) WHERE state='pending';
--> statement-breakpoint
CREATE TABLE requests (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL, state TEXT NOT NULL, expected_revision INTEGER NOT NULL, created_at TEXT NOT NULL, claimed_at TEXT, outcome_at TEXT, outcome TEXT, parent_id TEXT, idempotency_key TEXT UNIQUE NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX one_active_intent ON requests(project_id) WHERE kind IN ('shelve','resume') AND state IN ('pending','claimed');
--> statement-breakpoint
CREATE UNIQUE INDEX one_active_guide ON requests(project_id) WHERE kind='guide' AND state IN ('pending','claimed');
--> statement-breakpoint
CREATE INDEX requests_state ON requests(state,created_at);
