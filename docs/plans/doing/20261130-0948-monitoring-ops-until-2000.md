# SealWatch 持續迭代（直到 2026-11-30 20:00 CST）

**截止時間：2026-11-30 20:00 CST（週一晚間 8 點）** — 使用者 2026-11-30 09:4x 指示「持續優化迭代到晚上8pm」。起始 09:48 CST。
延續 `20261129-1735-kimi-plan-hy4-implement.md`（R179–R186）；本檔從 **R198** 起算（R187–R197 由其他 session 的 MCP／通知 UX 工作使用）。

## 工作流程

- **Kimi K3（`opencode-go/kimi-k3`）** 唯讀規劃每輪：候選取捨、精確檔案、SQL／API 設計、測試、風險。
- **Hy4** 依 plan 實作：typecheck／unit／build／integration、commit、GitOps loader→migration→app、瀏覽器或 curl 線上驗證、寫紀錄。
- Kimi 若達 5 小時用量上限，由 Hy4 自行規劃並在紀錄中如實註明。
- 只 commit 自己改的檔；共用工作樹有其他 session WIP（MCP 工具、security-scan、notification UX worktree）時不碰、不 stash／reset／clean。

## 範圍與禁區

- 目標：`uptime-iter-20261122`，線上 `uptime.markkulab.net`／`uptime.226network.com`。
- 優先：告警正確性、可觀測性、報表／文件契約一致性；避免再動 delivery log UI（R173–R186 已密集修改）。
- 禁碰：其他 session 正改的 `docs/plans/doing/20261130-0530-mcp-search-until-1600.md`、
  `server/api/v1/security-scan/verify-token.get.ts`、MCP 工具／整合測試、五個功能頁
  （browser-flows／bruno-tests／monitoring-as-code／security-scan／site-audit）、`prisma/schema.prisma` 除非必要。
- 部署前後核對 `artifactSha` 與 release 狀態；artifact 用 `ARTIFACT_OUTPUT_DIR=/tmp/opencode/uptime-artifacts`。

## 目前狀態（09:47 CST）

- rev816、Healthy／Synced，兩域 200；tree 有別人的 WIP 2 個檔（不碰）。
- 最近驗證：typecheck 0、unit 333/333（其他 session）、完整整合 134 pass / 0 fail / 1 skip。

## 迭代紀錄

（待 R198 開始）
