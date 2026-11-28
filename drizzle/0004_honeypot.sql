CREATE TABLE IF NOT EXISTS "honeypot_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ts" timestamp DEFAULT now() NOT NULL,
	"surface" text,
	"action" text,
	"method" text,
	"path" text,
	"query" text,
	"status" integer,
	"session" text,
	"ip_hash" text,
	"ua" text,
	"host" text,
	"headers" jsonb,
	"body" text,
	"meta" jsonb
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "honeypot_events_ts_idx" ON "honeypot_events" USING btree ("ts");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "honeypot_events_path_idx" ON "honeypot_events" USING btree ("path");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "honeypot_events_session_idx" ON "honeypot_events" USING btree ("session");
