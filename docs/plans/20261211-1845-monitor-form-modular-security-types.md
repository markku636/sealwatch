# 新增監控：安全檢查併入類型切換＋MonitorForm 模組化

- 日期：2026-12-11 18:45（規劃：Fable；19:00 依使用者回饋修正 §1）
- 分支：`iterate/uptime-20261122`
- 使用者原話：「我希望 create security 一樣在 monitor 新增；不用額外拉一個菜單，透過 monitor type 切換新增表單；幫我模塊化」；追加：「Website Security audit 評估這個還要嗎，不要就幫我整合在一起」
- 前置閱讀：`docs/plans/20261211-0415-monitor-security-checks.md`（I5 曝露探測只對已驗證擁有權的 host；I3-3：`utils/` import `shared/` 的值會讓 `nuxi build` 失敗）

## 0. 現況（已查證）

| 項目 | 現況 |
| --- | --- |
| 型別註冊 | `shared/monitor-types.ts`：`security-scan`／`site-audit` 在 `LEGACY_MONITOR_TYPES`（12-08 合併成 `website-security-audit`，下稱 WSA）；`tests/monitor-type-registry.test.ts:29` 斷言 LEGACY 不得出現在 CREATABLE。 |
| 後端 | `POST/PUT /monitors`、monitoring-as-code、backup 收到舊型都走 `toWebsiteSecurityAudit()`（`server/services/monitor/checkers/website-security-audit-checker.ts:44`）存成 WSA；`audit.enabled:false`／`security.enabled:false` 關掉一半。後端已有「只跑安全」「只跑健檢」能力。 |
| 工具頁排程 | `pages/security-scan/index.vue`（`schedule()`、`scheduleBatchRow`）與 `pages/site-audit/index.vue`（`schedulePayload`）都已 POST WSA；安全掃描頁會帶 `security.categories` 與 I5 已驗證時的 `exposure`。 |
| 表單 | `components/monitor/MonitorForm.vue` 2489 行；型別下拉寫死 `monitorTypes`（~1924）；WSA 健檢區塊 ~135-176（`site-audit-settings`）、安全區塊 ~178-222（`wsa-*`）、進階 JSON ~224-240；`isWsa`／`auditConfig`／`securityConfig`／`setWsaPart` ~1792-1822；`handleSubmit` ~2122-2442；型別集合 `bodyUrlTypes`、`dailyTypes`、`advancedConfigTypes`、`supportsLatencyAnomaly`。 |
| 深連結 | `pages/monitors/add.vue` 只接受 CREATABLE 的 `?type=`；沒有 `?url=`。 |
| 側欄 | `layouts/default.vue`：「安全」（`nav-security`、`SECURITY_NAV_PATH`、`securityPaths`）。 |

## 1. 決策（19:00 依使用者「WSA 要不要、不要就整合」修正）

**評估**：WSA 就是「網站健檢＋安全掃描」的唯一後端型別；Fable 原案是在下拉放三個虛擬型（安全掃描／網站健檢／健檢＋安全），但三者送出都是 WSA，只差兩個 enabled 旗標——對使用者是三個看似不同、其實同一種的監控，這正是使用者質疑的重複。

**採用**：下拉**只留一項**「網站安全健檢」（WSA，英文 `Website & security audit`），放在 `<optgroup>`「網站與安全」。表單內用既有兩個勾選（`wsa-audit-enabled`「網站健檢」、`wsa-security-enabled`「安全掃描」）決定跑哪半邊，至少要勾一個。
- 深連結別名：`/monitors/add?type=security-scan` → 選 WSA、預設只勾安全掃描；`?type=site-audit` → 只勾健檢；`?type=website-security-audit` → 兩者都勾。`add.vue` 白名單＝CREATABLE ∪ 這兩個別名。另接受 `?url=`（僅 http/https）預填 URL。
- 編輯既有監控：一律顯示 WSA，勾選由 body 的 enabled 還原（不需反推虛擬型）。legacy 型（DB 若有）照現有轉換。
- 不新增任何後端型別、不動 `server/**` 與 `shared/monitor-types.ts`。

## 2. 側欄與入口

- **移除**側欄「安全」（桌機與手機），刪 `SECURITY_NAV_PATH`／`securityPaths`／`securityActive`；`/security`、`/security-scan`、`/site-audit` 併入 `legacyMonitorPaths`，讓「監控」亮燈。
- 入口：`pages/monitors/index.vue` 建立選單的 WSA 項改名「網站安全健檢」；進階工具加「安全總覽 → /security」。dashboard 安全卡、監控詳情安全面板連結不動。`pages/security/index.vue` 空狀態按鈕改「建立網站安全健檢監控 → /monitors/add?type=security-scan」＋「立即掃描 → /security-scan」。
- 工具頁「排程」**保留**（批次與掃描後才知道的 `categories`／I5 `exposure` 判斷需要它；`security-exposure-scheduled` 測試依賴）；另加次要按鈕「在監控表單中調整後建立」（`data-testid="schedule-in-form"`）→ `/monitors/add?type=security-scan|site-audit&url=…`。
- 資料層單一來源：`shared/monitor-form-types.ts` 的 `buildWsaBody()`，工具頁三處 payload 與表單共用。

## 3. 模組化設計

```
shared/monitor-form-types.ts                    # 純資料：表單型別登錄表、別名、buildWsaBody、wsaModeFromAlias
components/monitor/form/registry.ts             # 型別 → 區塊元件
components/monitor/form/MonitorTypeSelect.vue   # optgroup 下拉（讀登錄表）
components/monitor/form/types/
  SiteAuditSection.vue          # 健檢半段
  SecurityScanSection.vue       # 安全半段
  WebsiteSecurityAuditSection.vue  # 兩個勾選＋兩半段＋至少一個的驗證
  AdvancedConfigJson.vue        # 進階 JSON
  （後續批次）HttpSection、KeywordSection、BrunoSection、CompositeSection…
```

- 登錄表放 `shared/`（I3-3）；元件對照在 `components/`（shared 不能 import `.vue`）。
- 區塊介面：`props { modelValue, loading, mode: 'create'|'edit', configuredFields }`、`emit('update:modelValue')`、`defineExpose({ validate(): string|null, serialize(data): void })`；外殼送出依序呼叫可見區塊的 validate → serialize，錯誤走既有 `revealFormError`。
- `data-testid`、a11y label 文字原樣搬。
- 下拉分組：HTTP、網站與安全（WSA）、比較與組合（site-compare、composite）、網路、服務、其他（push）。

## 4. 分階段

| 階段 | 內容 | 模型 |
| --- | --- | --- |
| P0 | 側欄移除＋入口（§2 前半） | Opus（併在本輪） |
| P1 | 登錄表骨架（全部型別的 id/group/label/defaultInterval）＋`MonitorTypeSelect`＋WSA 三個區塊與進階 JSON 抽出＋`add.vue` 別名與 `?url=`＋i18n | Opus |
| P2 | 工具頁 `buildWsaBody` 共用＋「在表單中調整」按鈕 | Opus（併在本輪） |
| P3 | HTTP 群（http、keyword、json-query、elk）區塊 | Sonnet |
| P4 | bruno、browser-flow、visual-diff、site-compare、composite | Sonnet |
| P5 | 網路群 | Sonnet |
| P6 | 服務群＋外殼殘留型別集合改讀登錄表 | Sonnet |

每批：`npm test`、`npm run typecheck`、`npx nuxi build` 後跑相關整合測試；行為不變、可單獨交付。

## 5. 測試

- 新增 `tests/monitor-form-types.test.ts`：別名→勾選、`buildWsaBody` 與 checker schema 相容、白名單、labelKey 在 en.json。
- 新增 `tests/monitor-form-security-types-browser.integration.test.ts`：`?type=security-scan&url=` → 只勾安全、URL 預填、送出 body `audit.enabled===false`；`?type=site-audit` 反之；兩個都取消勾 → 擋下並提示；編輯 security-only 監控勾選還原、存檔後仍 security-only；下拉 WSA 在 optgroup。
- 要改：`tests/audit-security-navigation.integration.test.ts`（`nav-security` 不存在、三路徑亮「監控」）、`tests/security-overview.integration.test.ts`、`tests/website-security-audit-browser.integration.test.ts`（標籤）、`tests/monitor-type-registry.test.ts`。
- 必跑：`website-security-audit-browser`、`monitor-create-feedback-browser`、`monitor-advanced-form`、`form-labels-a11y`、`security-exposure-scheduled`、`zh-tw-pages-browser`、`dropdown-consistency-browser`。

## 6. 風險

| 風險 | 對策 |
| --- | --- |
| 編輯舊監控 body 還原 | 保留 `isWsa ? body.audit : body` 分支；unit 測三種形狀 |
| `data-testid` 改變弄壞整合測試 | 搬移前 grep 清單逐一對照 |
| 兩個勾選都取消 | WSA 區塊 validate 擋下 |
| 表單勾 exposure ≠ 會探測 | 保留 `wsa-security-exposure-help` 說明 |

## 7. 驗證紀錄

（實作後填）
