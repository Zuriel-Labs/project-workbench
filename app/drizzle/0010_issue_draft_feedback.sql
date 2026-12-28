CREATE TABLE issue_draft_feedback (
 id TEXT PRIMARY KEY, gate_id TEXT NOT NULL UNIQUE REFERENCES gates(id),
 project_id TEXT NOT NULL REFERENCES projects(id), owner_id TEXT NOT NULL,
 request_id TEXT REFERENCES issue_requests(id), root_gate_id TEXT NOT NULL REFERENCES gates(id),
 revision INTEGER NOT NULL CHECK(revision>=1), candidate TEXT NOT NULL, scope TEXT NOT NULL,
 source_draft TEXT NOT NULL, feedback TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('dashboard','owner_chat')),
 owner_ref TEXT NOT NULL, observed_at TEXT NOT NULL, created_at TEXT NOT NULL,
 claim_token TEXT, claimed_at TEXT, lease_until TEXT,
 revised_gate_id TEXT UNIQUE REFERENCES gates(id), revision_input_digest TEXT, revised_at TEXT
);
--> statement-breakpoint
CREATE INDEX issue_draft_feedback_owner_pending ON issue_draft_feedback(owner_id,revised_gate_id,created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX issue_draft_feedback_chat_ref ON issue_draft_feedback(owner_id,owner_ref) WHERE channel='owner_chat';
