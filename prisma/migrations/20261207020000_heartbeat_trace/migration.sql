-- D10 延伸：心跳記下本次檢查帶的 W3C trace id 與請求時間分段。
-- 都是可為 NULL、無預設值的新欄位：PostgreSQL 只改 catalog，不重寫 heartbeats。
ALTER TABLE "heartbeats" ADD COLUMN "trace_id" VARCHAR(32);
ALTER TABLE "heartbeats" ADD COLUMN "timing" JSONB;
ALTER TABLE "monitor_states" ADD COLUMN "trace_id" VARCHAR(32);
