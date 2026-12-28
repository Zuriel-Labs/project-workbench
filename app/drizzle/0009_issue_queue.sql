CREATE TABLE issue_queue_settings (
 project_id TEXT PRIMARY KEY REFERENCES projects(id), revision INTEGER NOT NULL DEFAULT 0,
 auto_implementation INTEGER NOT NULL DEFAULT 1 CHECK(auto_implementation IN (0,1)),
 auto_order INTEGER NOT NULL DEFAULT 0 CHECK(auto_order IN (0,1)),
 managed INTEGER NOT NULL DEFAULT 0 CHECK(managed IN (0,1)),
 queue_json TEXT NOT NULL DEFAULT '[]', active_key TEXT, active_worker TEXT, start_key TEXT,
 recommendation_json TEXT, reservation_json TEXT, last_op TEXT
);
--> statement-breakpoint
CREATE TABLE issue_library_observations (
 project_id TEXT NOT NULL REFERENCES projects(id), issue_number INTEGER NOT NULL CHECK(issue_number>0),
 title TEXT NOT NULL, description TEXT NOT NULL, issue_url TEXT NOT NULL,
 source_state TEXT NOT NULL CHECK(source_state IN ('open','closed','unknown')),
 observed_at TEXT NOT NULL, source_ref TEXT NOT NULL, authority_ref TEXT, closed_at TEXT,
 PRIMARY KEY(project_id,issue_number)
);
--> statement-breakpoint
CREATE TABLE issue_queue_receipts (
 project_id TEXT NOT NULL REFERENCES projects(id),operation_id TEXT NOT NULL,input_digest TEXT NOT NULL,
 revision INTEGER NOT NULL,actor TEXT NOT NULL CHECK(actor IN ('owner','agent')),action TEXT NOT NULL,
 reason TEXT NOT NULL,observed_at TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,
 PRIMARY KEY(project_id,operation_id)
);
--> statement-breakpoint
CREATE INDEX issue_queue_receipt_revision ON issue_queue_receipts(project_id,revision DESC);
--> statement-breakpoint
INSERT INTO issue_queue_settings(project_id,queue_json,active_key,active_worker)
 SELECT p.id,CASE WHEN p.kind='sites' THEN
 COALESCE((SELECT json_group_array(id) FROM (SELECT id FROM site_work_issues WHERE project_id=p.id AND state='queued' ORDER BY created_at,id)),'[]')
 ELSE COALESCE((SELECT json_group_array('GH-'||json_extract(j.value,'$.number')) FROM pipeline_observations o,json_each(o.backlog) j WHERE o.project_id=p.id),'[]') END,
 CASE WHEN p.kind='sites' THEN (SELECT id FROM site_work_issues WHERE project_id=p.id AND state='selected')
 ELSE (SELECT 'GH-'||recorded_issue_number FROM pipeline_observations WHERE project_id=p.id AND issue_role='selected') END,
 (SELECT worker_ref FROM site_work_issues WHERE project_id=p.id AND state='selected') FROM projects p;
--> statement-breakpoint
UPDATE issue_queue_settings SET managed=1 WHERE active_key IS NOT NULL OR json_array_length(queue_json)>0;
--> statement-breakpoint
INSERT OR IGNORE INTO issue_library_observations(project_id,issue_number,title,description,issue_url,source_state,observed_at,source_ref)
 SELECT p.id,CAST(json_extract(p.evidence,'$.issue.number') AS INTEGER),json_extract(p.evidence,'$.issue.title'),COALESCE(json_extract(p.evidence,'$.issue.description'),''),json_extract(p.evidence,'$.issue.url'),'unknown',p.observed_at,'Migrated verified recorded issue; refresh source status' FROM projects p WHERE p.kind='github' AND json_extract(p.evidence,'$.issue.number')>0;
--> statement-breakpoint
INSERT OR IGNORE INTO issue_library_observations(project_id,issue_number,title,description,issue_url,source_state,observed_at,source_ref)
 SELECT o.project_id,CAST(json_extract(j.value,'$.number') AS INTEGER),json_extract(j.value,'$.title'),'',json_extract(j.value,'$.url'),'unknown',o.observed_at,o.source_ref FROM pipeline_observations o,json_each(o.backlog) j WHERE json_extract(j.value,'$.number')>0;
--> statement-breakpoint
DROP INDEX one_pending_gate;
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending_non_draft_gate ON gates(project_id) WHERE state='pending' AND json_extract(scope,'$.kind')<>'issue_draft';
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending_intake_draft ON gates(json_extract(scope,'$.issue_request_id')) WHERE state='pending' AND json_extract(scope,'$.kind')='issue_draft' AND json_extract(scope,'$.issue_request_id') IS NOT NULL;
--> statement-breakpoint
CREATE TABLE issue_intake_splits (
 parent_id TEXT PRIMARY KEY REFERENCES issue_requests(id),owner_id TEXT NOT NULL,
 project_id TEXT NOT NULL REFERENCES projects(id),split_digest TEXT NOT NULL,source_ref TEXT NOT NULL,created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE issue_intake_children (
 child_id TEXT PRIMARY KEY REFERENCES issue_requests(id),parent_id TEXT NOT NULL REFERENCES issue_intake_splits(parent_id),
 child_key TEXT NOT NULL,ordinal INTEGER NOT NULL, UNIQUE(parent_id,child_key), UNIQUE(parent_id,ordinal)
);
--> statement-breakpoint
ALTER TABLE attachment_files ADD COLUMN storage_set_id TEXT;
--> statement-breakpoint
ALTER TABLE attachment_files ADD COLUMN storage_file_id TEXT;
