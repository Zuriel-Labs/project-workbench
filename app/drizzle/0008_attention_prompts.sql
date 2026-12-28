CREATE TABLE attention_prompts (
 attention_id TEXT PRIMARY KEY REFERENCES owner_attention(id),
 owner_id TEXT NOT NULL, base_digest TEXT NOT NULL, prompt_digest TEXT NOT NULL,
 payload TEXT NOT NULL, source_ref TEXT NOT NULL, created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE attention_prompt_responses (
 attention_id TEXT PRIMARY KEY REFERENCES attention_prompts(attention_id),
 owner_id TEXT NOT NULL, prompt_digest TEXT NOT NULL, option_id TEXT,
 notes TEXT NOT NULL, response TEXT NOT NULL, responded_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER attention_prompt_response_record AFTER INSERT ON attention_prompt_responses BEGIN
 UPDATE owner_attention SET state='responded',response=NEW.response,responded_at=NEW.responded_at
 WHERE id=NEW.attention_id AND state='pending';
END;
