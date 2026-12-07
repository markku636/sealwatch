-- D6：每個監控可設 SLO（目標百分比與視窗天數）。兩個可為 NULL、無預設值的新欄位：PostgreSQL 只改 catalog，不重寫 monitors。
ALTER TABLE "monitors" ADD COLUMN "slo_target" DOUBLE PRECISION;
ALTER TABLE "monitors" ADD COLUMN "slo_window_days" INTEGER;
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_slo_target_check" CHECK ("slo_target" IS NULL OR ("slo_target" >= 50 AND "slo_target" < 100));
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_slo_window_days_check" CHECK ("slo_window_days" IS NULL OR "slo_window_days" IN (7, 28, 30, 90));
