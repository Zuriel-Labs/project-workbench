CREATE TABLE site_work_issues (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id),
 request_id TEXT NOT NULL UNIQUE REFERENCES issue_requests(id), decision_id TEXT NOT NULL UNIQUE REFERENCES gates(id),
 candidate TEXT NOT NULL, title TEXT NOT NULL, source_ref TEXT NOT NULL, created_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','selected','completed')),
 worker_ref TEXT, selected_at TEXT, selected_ref TEXT, completed_at TEXT, completed_ref TEXT, completion_detail TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX site_work_one_selected ON site_work_issues(project_id) WHERE state='selected';
--> statement-breakpoint
CREATE INDEX site_work_owner_queue ON site_work_issues(owner_id,state,created_at);
