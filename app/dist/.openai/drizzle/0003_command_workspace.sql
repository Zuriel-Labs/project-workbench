CREATE TABLE owner_attention (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), scope_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('feedback','decision','review')), title TEXT NOT NULL, detail TEXT NOT NULL,
 source_ref TEXT NOT NULL, source_url TEXT, observed_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','responded','resolved','superseded')),
 response TEXT, responded_at TEXT, resolution_ref TEXT, resolution_detail TEXT, resolved_at TEXT,
 UNIQUE(project_id,scope_key)
);
--> statement-breakpoint
CREATE INDEX attention_project_state ON owner_attention(project_id,state,observed_at);
--> statement-breakpoint
CREATE TABLE registration_requests (
 id TEXT PRIMARY KEY, source_url TEXT NOT NULL, source_key TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','claimed','verified','failed','cancelled')),
 created_at TEXT NOT NULL, claimed_at TEXT, outcome_at TEXT, outcome TEXT, project_id TEXT REFERENCES projects(id),
 idempotency_key TEXT UNIQUE NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending_registration ON registration_requests(source_key) WHERE state IN ('pending','claimed');
--> statement-breakpoint
CREATE TABLE sync_health (
 id INTEGER PRIMARY KEY CHECK(id=1), status TEXT NOT NULL CHECK(status IN ('ok','failed')),
 source_ref TEXT NOT NULL, summary TEXT NOT NULL, observed_at TEXT NOT NULL, last_success_at TEXT
);
--> statement-breakpoint
CREATE TABLE pipeline_observations (
 project_id TEXT PRIMARY KEY REFERENCES projects(id), issue_role TEXT NOT NULL CHECK(issue_role IN ('selected','historical','unclassified','no_current_issue')),
 recorded_issue_number INTEGER, backlog TEXT NOT NULL, source_ref TEXT NOT NULL, observed_at TEXT NOT NULL
);
