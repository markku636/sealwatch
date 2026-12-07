-- C11：唯讀分享連結（網站比對快照）。只新增一張表。
-- CreateTable
CREATE TABLE "shared_snapshots" (
    "id" SERIAL NOT NULL,
    "token" VARCHAR(48) NOT NULL,
    "workspace_id" INTEGER NOT NULL,
    "created_by" INTEGER NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "shared_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shared_snapshots_token_key" ON "shared_snapshots"("token");

-- CreateIndex
CREATE INDEX "shared_snapshots_workspace_id_created_at_idx" ON "shared_snapshots"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "shared_snapshots" ADD CONSTRAINT "shared_snapshots_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

