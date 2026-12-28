CREATE TABLE visual_sets (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), owner_id TEXT NOT NULL,
 scope_key TEXT NOT NULL, attention_id TEXT UNIQUE, manifest TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('staged','published','discarded')), created_at TEXT NOT NULL, published_at TEXT, discarded_at TEXT, discard_ref TEXT,
 UNIQUE(project_id,scope_key)
);
--> statement-breakpoint
CREATE TABLE visual_groups (
 set_id TEXT NOT NULL REFERENCES visual_sets(id), group_key TEXT NOT NULL, ordinal INTEGER NOT NULL,
 title TEXT NOT NULL, source_ref TEXT NOT NULL, expected_sha TEXT NOT NULL, expected_bytes INTEGER NOT NULL,
 mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, stored_at TEXT,
 PRIMARY KEY(set_id,group_key), UNIQUE(set_id,ordinal)
);
--> statement-breakpoint
CREATE TABLE visual_options (
 number INTEGER PRIMARY KEY AUTOINCREMENT, set_id TEXT NOT NULL, group_key TEXT NOT NULL,
 ordinal INTEGER NOT NULL, label TEXT NOT NULL, crop TEXT NOT NULL,
 FOREIGN KEY(set_id,group_key) REFERENCES visual_groups(set_id,group_key), UNIQUE(set_id,group_key,ordinal)
);
--> statement-breakpoint
CREATE TABLE visual_responses (
 attention_id TEXT PRIMARY KEY REFERENCES owner_attention(id), set_id TEXT NOT NULL REFERENCES visual_sets(id),
 owner_id TEXT NOT NULL, choices TEXT NOT NULL, notes TEXT NOT NULL, source_ref TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('dashboard','owner_chat')), observed_at TEXT NOT NULL, recorded_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER visual_publish_commit AFTER UPDATE OF state ON visual_sets
WHEN OLD.state='staged' AND NEW.state='published'
BEGIN
 INSERT INTO owner_attention(id,project_id,scope_key,kind,title,detail,source_ref,source_url,observed_at)
 VALUES(NEW.attention_id,NEW.project_id,NEW.scope_key,json_extract(NEW.manifest,'$.kind'),json_extract(NEW.manifest,'$.title'),json_extract(NEW.manifest,'$.detail'),json_extract(NEW.manifest,'$.source_ref'),json_extract(NEW.manifest,'$.source_url'),json_extract(NEW.manifest,'$.observed_at'));
END;
--> statement-breakpoint
CREATE TRIGGER visual_response_commit AFTER INSERT ON visual_responses
BEGIN
 UPDATE owner_attention SET state='responded',response='Visual Choices: ' || (
 SELECT group_concat(value,' / ') FROM json_each(NEW.choices)
 ) || CASE WHEN NEW.notes<>'' THEN ' · ' || NEW.notes ELSE '' END,
 responded_at=NEW.recorded_at WHERE id=NEW.attention_id AND state='pending';
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Visual attention no longer pending') END;
END;
