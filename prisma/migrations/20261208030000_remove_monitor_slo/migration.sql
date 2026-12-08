-- 2026-12-08 使用者決定不需要監控的 SLO／錯誤預算：移除 20261208010000_monitor_slo 加的兩欄與檢查。
-- 用 IF EXISTS：上一個 migration 不論有沒有在某個環境跑過，這裡都能套用。
ALTER TABLE "monitors" DROP CONSTRAINT IF EXISTS "monitors_slo_target_check";
ALTER TABLE "monitors" DROP CONSTRAINT IF EXISTS "monitors_slo_window_days_check";
ALTER TABLE "monitors" DROP COLUMN IF EXISTS "slo_target";
ALTER TABLE "monitors" DROP COLUMN IF EXISTS "slo_window_days";
