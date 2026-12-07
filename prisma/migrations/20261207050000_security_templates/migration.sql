-- S6：Nuclei 相容安全子集模板。只新增一張表。
-- CreateTable
CREATE TABLE "security_templates" (
    "id" SERIAL NOT NULL,
    "workspace_id" INTEGER NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "severity" VARCHAR(16) NOT NULL,
    "source" TEXT NOT NULL,
    "compiled" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "security_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "security_templates_workspace_id_key_key" ON "security_templates"("workspace_id", "key");

-- AddForeignKey
ALTER TABLE "security_templates" ADD CONSTRAINT "security_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

