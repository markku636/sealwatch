-- 上線前的結構整理（使用者授權可異動既有資料）：
-- 1. maintenances.timezone_option／timezone_offset：從 Uptime Kuma 匯入時留下、程式完全沒讀寫的欄位，刪除（欄位內容一併刪除）。
-- 2. shared_snapshots.created_by 補外鍵：建立者帳號刪除時，他建的分享連結一起失效（刪除）。
--    先刪掉建立者已不存在的孤兒分享連結，外鍵才加得上去。
ALTER TABLE "maintenances" DROP COLUMN IF EXISTS "timezone_option";
ALTER TABLE "maintenances" DROP COLUMN IF EXISTS "timezone_offset";

DELETE FROM "shared_snapshots" s WHERE NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = s."created_by");
CREATE INDEX "shared_snapshots_created_by_idx" ON "shared_snapshots"("created_by");
ALTER TABLE "shared_snapshots" ADD CONSTRAINT "shared_snapshots_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
