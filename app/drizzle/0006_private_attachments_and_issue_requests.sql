CREATE TABLE attachment_sets (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id),
 direction TEXT NOT NULL CHECK(direction IN ('issue_request','review')),
 context TEXT NOT NULL, manifest TEXT NOT NULL, manifest_digest TEXT NOT NULL,
 idempotency_key TEXT NOT NULL, created_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'staged' CHECK(state IN ('staged','sealed','cancelled')),
 UNIQUE(owner_id,direction,idempotency_key)
);
--> statement-breakpoint
CREATE TABLE attachment_files (
 id TEXT PRIMARY KEY, set_id TEXT NOT NULL REFERENCES attachment_sets(id), ordinal INTEGER NOT NULL,
 name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=5242880),
 sha256 TEXT NOT NULL, width INTEGER, height INTEGER, source_ref TEXT, chunk_hashes TEXT, stored_at TEXT,
 UNIQUE(set_id,ordinal)
);
--> statement-breakpoint
CREATE TABLE issue_requests (
 id TEXT PRIMARY KEY REFERENCES attachment_sets(id), owner_id TEXT NOT NULL,
 project_id TEXT NOT NULL REFERENCES projects(id), source_id TEXT NOT NULL, source_url TEXT NOT NULL,
 expected_revision INTEGER NOT NULL, request_text TEXT NOT NULL, request_digest TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'staged' CHECK(state IN ('staged','pending','claimed','draft_ready','failed','cancelled','issue_created')),
 created_at TEXT NOT NULL, submitted_at TEXT, claimed_at TEXT, claim_token TEXT, lease_until TEXT,
 gate_id TEXT REFERENCES gates(id), outcome TEXT, outcome_at TEXT
);
--> statement-breakpoint
CREATE INDEX issue_request_owner_queue ON issue_requests(owner_id,state,created_at);
--> statement-breakpoint
CREATE TRIGGER issue_request_seal AFTER UPDATE OF state ON issue_requests WHEN NEW.state='pending' AND OLD.state='staged' BEGIN
 UPDATE attachment_sets SET state='sealed' WHERE id=NEW.id AND state='staged';
END;
--> statement-breakpoint
CREATE TRIGGER issue_request_cancel AFTER UPDATE OF state ON issue_requests WHEN NEW.state='cancelled' BEGIN
 UPDATE attachment_sets SET state='cancelled' WHERE id=NEW.id AND state IN ('staged','sealed');
END;
--> statement-breakpoint
CREATE TABLE gate_attachments (
 gate_id TEXT PRIMARY KEY REFERENCES gates(id),
 owner_id TEXT NOT NULL,
 set_id TEXT NOT NULL REFERENCES attachment_sets(id),
 manifest_digest TEXT NOT NULL,
 payload TEXT NOT NULL
);
