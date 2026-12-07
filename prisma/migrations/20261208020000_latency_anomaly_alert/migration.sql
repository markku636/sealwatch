-- D9：延遲異常告警開關。NOT NULL＋常數預設：PostgreSQL 11+ 只改 catalog，不重寫 monitors。
ALTER TABLE "monitors" ADD COLUMN "latency_anomaly_alert" BOOLEAN NOT NULL DEFAULT false;
