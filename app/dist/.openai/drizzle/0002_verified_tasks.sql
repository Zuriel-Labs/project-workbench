CREATE TABLE tasks (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
 request_id TEXT REFERENCES requests(id), worker_ref TEXT NOT NULL,
 start_source_ref TEXT NOT NULL, start_summary TEXT NOT NULL,
 started_at TEXT NOT NULL, start_observed_at TEXT NOT NULL, source_ref TEXT NOT NULL, summary TEXT NOT NULL,
 observed_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('running','completed','failed','paused')),
 finished_at TEXT, checkpoint TEXT, request_outcome TEXT,
 CHECK((state='running' AND finished_at IS NULL) OR (state<>'running' AND finished_at IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX tasks_project_state ON tasks(project_id,state,observed_at);
--> statement-breakpoint
CREATE UNIQUE INDEX one_running_task_per_request ON tasks(request_id) WHERE request_id IS NOT NULL AND state='running';
--> statement-breakpoint
CREATE TRIGGER task_request_terminal AFTER UPDATE OF state ON tasks
WHEN OLD.state='running' AND NEW.request_outcome IS NOT NULL AND NEW.state IN ('completed','failed')
BEGIN
 UPDATE requests SET state=CASE WHEN NEW.state='completed' THEN 'acknowledged' ELSE 'failed' END,
 outcome_at=NEW.finished_at, outcome=NEW.request_outcome
 WHERE id=NEW.request_id AND project_id=NEW.project_id AND state='claimed';
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Request no longer claimed') END;
END;
--> statement-breakpoint
CREATE TRIGGER verified_request_completion AFTER UPDATE OF state ON requests
WHEN OLD.state='claimed' AND NEW.state='acknowledged'
BEGIN
 SELECT CASE WHEN NEW.kind='shelve' AND EXISTS(SELECT 1 FROM tasks WHERE project_id=NEW.project_id AND state='running') THEN RAISE(ABORT,'Unresolved project workers') END;
 SELECT CASE WHEN NEW.kind='guide' AND EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND guide_observed_at IS NOT NULL AND (guide_observed_at>json_extract(NEW.outcome,'$.observed_at') OR guide_observed_at=json_extract(NEW.outcome,'$.observed_at') AND guide_url<>json_extract(NEW.outcome,'$.guide_url'))) THEN RAISE(ABORT,'Stale guide outcome') END;
 SELECT CASE WHEN NEW.kind='resume' AND EXISTS(SELECT 1 FROM projects WHERE id=NEW.project_id AND checkpoint IS NOT NULL AND checkpoint IS NOT json_extract(NEW.outcome,'$.checkpoint')) THEN RAISE(ABORT,'Checkpoint changed') END;
 UPDATE projects SET guide_url=json_extract(NEW.outcome,'$.guide_url'),
 guide_source_ref=json_extract(NEW.outcome,'$.source_ref'),
 guide_observed_at=json_extract(NEW.outcome,'$.observed_at'), revision=revision+1
 WHERE id=NEW.project_id AND NEW.kind='guide';
 UPDATE projects SET desired=CASE WHEN NEW.kind='shelve' THEN 'shelved' ELSE 'available' END,
 checkpoint=json_extract(NEW.outcome,'$.checkpoint'),
 workflow=CASE WHEN NEW.kind='resume' AND workflow='working' THEN 'verification_pending' ELSE workflow END,
 revision=revision+1 WHERE id=NEW.project_id AND NEW.kind IN ('shelve','resume');
END;
