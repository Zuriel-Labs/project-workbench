CREATE TABLE gate_showcases (
 gate_id TEXT PRIMARY KEY REFERENCES gates(id), owner_id TEXT NOT NULL, digest TEXT NOT NULL, payload TEXT NOT NULL,
 source_ref TEXT NOT NULL, observed_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE pipeline_stage_receipts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id),
 stage TEXT NOT NULL, issue_number INTEGER, pr_number INTEGER, pr_head TEXT,
 next_action TEXT NOT NULL, source_ref TEXT NOT NULL, observed_at TEXT NOT NULL,
 decision_id TEXT REFERENCES gates(id), delivery_url TEXT, feedback_id TEXT
);
--> statement-breakpoint
CREATE INDEX pipeline_stage_latest ON pipeline_stage_receipts(project_id,id DESC);
--> statement-breakpoint
CREATE TABLE pm_feedback (
 id TEXT PRIMARY KEY, gate_id TEXT NOT NULL UNIQUE REFERENCES gates(id),
 project_id TEXT NOT NULL REFERENCES projects(id), feedback TEXT NOT NULL,
 showcase_digest TEXT NOT NULL, owner_ref TEXT NOT NULL, created_at TEXT NOT NULL,
 handled_at TEXT, handled_ref TEXT
);
--> statement-breakpoint
CREATE TRIGGER pm_feedback_retire AFTER INSERT ON pm_feedback BEGIN
 UPDATE gates SET state='superseded',handled_at=NEW.created_at,handled_ref='Owner requested revisions: '||NEW.id WHERE id=NEW.gate_id AND state='pending';
 INSERT INTO pipeline_stage_receipts(project_id,stage,issue_number,pr_number,pr_head,next_action,source_ref,observed_at,decision_id,feedback_id)
 SELECT NEW.project_id,'planning',json_extract(scope,'$.issue_number'),json_extract(scope,'$.pr_number'),json_extract(scope,'$.pr_head'),'Review owner feedback and revise the same issue/PR.',NEW.owner_ref,NEW.created_at,NEW.gate_id,NEW.id FROM gates WHERE id=NEW.gate_id;
END;
--> statement-breakpoint
CREATE TRIGGER pm_feedback_pending BEFORE INSERT ON pm_feedback WHEN NOT EXISTS(
 SELECT 1 FROM gates JOIN gate_showcases ON gate_showcases.gate_id=gates.id
 JOIN projects ON projects.id=gates.project_id
 WHERE gates.id=NEW.gate_id AND gates.project_id=NEW.project_id AND gates.state='pending' AND gate_showcases.digest=NEW.showcase_digest
 AND (json_extract(gates.scope,'$.issue_number') IS NULL OR json_extract(gates.scope,'$.issue_number')=json_extract(projects.evidence,'$.issue.number'))
 AND (json_extract(gates.scope,'$.pr_number') IS NULL OR (json_extract(gates.scope,'$.pr_number')=json_extract(projects.evidence,'$.pr.number') AND json_extract(gates.scope,'$.pr_head')=json_extract(projects.evidence,'$.pr.head')))
) BEGIN SELECT RAISE(ABORT,'feedback requires pending exact showcase'); END;
