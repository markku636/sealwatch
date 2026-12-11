-- Bruno 測試套件掛到監控底下（計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md §5.1，P1）。
-- 只加欄位／外鍵／索引：可為 NULL 的新欄位與常數預設值在 PostgreSQL 只改 catalog，不重寫資料表；既有列不需回填
-- （monitor_id＝NULL 表示未掛載、position＝0、trigger＝'manual'）。
--
-- 回滾（先把 type='bruno-suite' 的監控暫停或刪除；舊版 worker 不認得這個型別）：
--   DROP INDEX "bruno_test_run_monitor";
--   ALTER TABLE "bruno_test_runs" DROP COLUMN "trigger", DROP COLUMN "monitor_run_id", DROP COLUMN "monitor_id";
--   DROP INDEX "bruno_test_suite_monitor";
--   ALTER TABLE "bruno_test_suites" DROP CONSTRAINT "bruno_test_suites_monitor_fkey", DROP COLUMN "position", DROP COLUMN "monitor_id";

ALTER TABLE "bruno_test_suites" ADD COLUMN "monitor_id" INTEGER;
ALTER TABLE "bruno_test_suites" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
-- 跟 bruno_sources 同一種複合外鍵：同時保證 collection 與監控在同一個 workspace＋environment；刪監控連 collection（與其報告）一起刪
ALTER TABLE "bruno_test_suites" ADD CONSTRAINT "bruno_test_suites_monitor_fkey" FOREIGN KEY ("monitor_id", "workspace_id", "environment_id") REFERENCES "monitors"("id", "workspace_id", "environment_id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "bruno_test_suite_monitor" ON "bruno_test_suites"("monitor_id", "position");

-- 報告連回監控：monitor_run_id＝那次檢查心跳的 run_id（手動／試跑為 NULL）；不加外鍵，生命週期跟著 suite 的 cascade
ALTER TABLE "bruno_test_runs" ADD COLUMN "monitor_id" INTEGER;
ALTER TABLE "bruno_test_runs" ADD COLUMN "monitor_run_id" UUID;
ALTER TABLE "bruno_test_runs" ADD COLUMN "trigger" VARCHAR(16) NOT NULL DEFAULT 'manual';
CREATE INDEX "bruno_test_run_monitor" ON "bruno_test_runs"("monitor_id", "started_at" DESC);
