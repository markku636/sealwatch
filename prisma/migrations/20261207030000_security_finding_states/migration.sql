-- S2：安全發現生命週期（首次／最後出現、解決、重新出現）與人工分流（接受風險／誤報，可設到期）。
-- CreateTable
CREATE TABLE "security_finding_states" (
    "id" SERIAL NOT NULL,
    "workspace_id" INTEGER NOT NULL,
    "environment_id" INTEGER NOT NULL,
    "monitor_id" INTEGER NOT NULL,
    "key" VARCHAR(400) NOT NULL,
    "rule" VARCHAR(200) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "severity" VARCHAR(16) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "reopened_count" INTEGER NOT NULL DEFAULT 0,
    "triage" VARCHAR(20) NOT NULL DEFAULT 'open',
    "triage_note" VARCHAR(500),
    "triaged_by" INTEGER,
    "triaged_at" TIMESTAMPTZ(3),
    "triage_expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "security_finding_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "security_finding_states_workspace_id_environment_id_monitor_idx" ON "security_finding_states"("workspace_id", "environment_id", "monitor_id");

-- CreateIndex
CREATE UNIQUE INDEX "security_finding_states_monitor_id_key_key" ON "security_finding_states"("monitor_id", "key");

-- AddForeignKey
ALTER TABLE "security_finding_states" ADD CONSTRAINT "security_finding_states_monitor_id_workspace_id_environmen_fkey" FOREIGN KEY ("monitor_id", "workspace_id", "environment_id") REFERENCES "monitors"("id", "workspace_id", "environment_id") ON DELETE CASCADE ON UPDATE CASCADE;

