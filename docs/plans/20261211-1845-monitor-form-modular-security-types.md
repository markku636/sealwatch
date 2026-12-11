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

### P0–P2（2026-12-11，Opus；worktree `uptime-form-modular-20261211`，分支 `iterate/monitor-form-modular-20261211`）

| 項目 | 結果 |
| --- | --- |
| `npm test` | 681/681（基準 672；新增 `monitor-form-types` 8 個、`monitor-type-registry` +1） |
| `npm run typecheck` | 0 錯 |
| `npx nuxi build` | 成功 |
| 新增 `monitor-form-security-types-browser` | 1/1（下拉 optgroup、security-scan／site-audit 別名＋`?url=`、兩個都取消擋下且不送 API、`javascript:` 網址不預填、編輯 security-only 還原與存檔、工具頁 `schedule-in-form`） |
| 必跑 `website-security-audit-browser` | 2/2 |
| 必跑 `monitor-create-feedback-browser`、`monitor-advanced-form`、`form-labels-a11y`、`security-exposure-scheduled`、`zh-tw-pages-browser`、`dropdown-consistency-browser` | 各 1/1 |
| 改過的 `audit-security-navigation`、`security-overview` | 2/2、1/1 |
| 加跑（也用到表單）`tcp-monitor`、`websocket-monitor`、`composite-monitor-browser`、`grpc-monitor`、`site-compare-lead-form`（2）、`certificate-overview`（2）、`monitor-list-density-browser`、`dashboard-filters-browser` | 10/10 |
| `MonitorForm.vue` | 2489 → 2296 行（P1 只搬安全相關區塊與下拉） |
| `data-testid`／`aria-label` | 搬移前後逐一比對（MonitorForm＋新元件聯集）：無缺漏；新增 `monitor-type-select`、`wsa-parts`、`wsa-parts-error`、`nav-monitors`、`security-overview-create`、`schedule-in-form` |

與計劃的差異：
- **兩個都取消**：原本 UI 用 disabled 讓最後一個勾選不能取消；改成可以都取消、區塊內立即提示（`wsa-parts-error`，`role=alert`），送出時 `validate()` 擋下並聚焦第一個勾選。`website-security-audit-browser` 的 isDisabled 斷言隨之改寫。
- 兩個勾選移到 WSA 說明框（「要執行的檢查」），健檢／安全兩個區塊只在勾選時顯示（原本是區塊標題旁的勾選＋v-show）。
- 下拉補上 `visual-diff`（在 CREATABLE、`?type=visual-diff` 可預選，但原本下拉沒有這個選項）；編輯不在登錄表的舊型別時下拉顯示該型別名稱而不是空白。
- 預設間隔改讀登錄表（`defaultIntervalForType`），取代表單內的 `dailyTypes`；其他型別集合（`bodyUrlTypes`、`advancedConfigTypes`、`supportsLatencyAnomaly`…）照計劃留到 P6。
- 區塊 props 介面照 §3（`modelValue`＝`form.body` 字串、`loading`、`mode`、`configuredFields`）；JSON 解析與併入 URL 仍在外殼，WSA 的 `serialize()` 再用 `buildWsaBody()` 正規化。
- `buildWsaBody()` 保留多出來的鍵（不默默丟掉，交給後端 strict schema 回報），`enabled: true` 不寫、`false` 才寫。
- 元件對照表 `registry.ts` 的值型別用 `object`（用 Vue `Component` 型別會 TS2589），並給 default export（Nuxt 會把 `components/` 下的 `.ts` 當元件掃描）。
- `security-overview` 空狀態與 `/security-scan` 掃描歷史空狀態的建立連結都改指 `?type=security-scan`。
- 舊測試 `website-security-audit-browser` 原本用 `page.locator('select').first()` 取下拉，實際取到頁首工作區下拉（工作區名稱剛好含「Website Security audit」才通過）；改用 `monitor-type-select`。
- 新整合測試第 7 步驗工具頁的 `schedule-in-form`，所以該檔放在 P2 的 commit。/site-audit 的逐列按鈕要先跑批次健檢才出現，只有 unit 斷言（原始碼含 testid、payload 用 `buildWsaBody`），沒有瀏覽器驗證。
- P3–P6 未做（照計劃）。
