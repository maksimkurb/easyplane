ALTER TYPE "public"."revision_source" ADD VALUE 'system';--> statement-breakpoint
CREATE TABLE "device_deviations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"network_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"field" text NOT NULL,
	"base_revision" integer NOT NULL,
	"panel_value" jsonb NOT NULL,
	"client_value" jsonb NOT NULL,
	"origin" text DEFAULT 'client' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "config_revisions" ADD COLUMN "snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "exit_device_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "config_baseline" jsonb;--> statement-breakpoint
ALTER TABLE "device_deviations" ADD CONSTRAINT "device_deviations_org_id_organisations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_deviations" ADD CONSTRAINT "device_deviations_network_id_networks_id_fk" FOREIGN KEY ("network_id") REFERENCES "public"."networks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_deviations" ADD CONSTRAINT "device_deviations_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_deviations" ADD CONSTRAINT "device_deviations_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "device_deviations_active_uq" ON "device_deviations" USING btree ("device_id","field") WHERE "device_deviations"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "device_deviations_device_idx" ON "device_deviations" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "device_deviations_network_idx" ON "device_deviations" USING btree ("network_id");--> statement-breakpoint
CREATE INDEX "devices_exit_device_idx" ON "devices" USING btree ("exit_device_id");