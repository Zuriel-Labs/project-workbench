ALTER TABLE projects ADD COLUMN guide_source_ref TEXT;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN guide_observed_at TEXT;
--> statement-breakpoint
ALTER TABLE gates ADD COLUMN approval_channel TEXT;
--> statement-breakpoint
ALTER TABLE gates ADD COLUMN approval_receipt_ref TEXT;
--> statement-breakpoint
ALTER TABLE gates ADD COLUMN approval_observed_at TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX unique_owner_approval_receipt ON gates(approval_receipt_ref) WHERE approval_receipt_ref IS NOT NULL;
--> statement-breakpoint
CREATE TABLE guide_observations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), guide_url TEXT NOT NULL, source_ref TEXT NOT NULL, observed_at TEXT NOT NULL, recorded_at TEXT NOT NULL, UNIQUE(project_id,source_ref,observed_at));
