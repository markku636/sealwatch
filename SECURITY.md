# Security Policy

SealWatch 是一套自我託管的監控系統。若你發現安全問題，請不要公開揭露細節。

## 回報方式

請使用本 repo 的 [私人安全通報](https://github.com/markku636/uptime-kuma-nuxt/security/advisories/new)，
並盡量附上：

- 受影響的路由／功能與重現步驟
- 影響範圍（Workspace 隔離、憑證、SSRF、權限等）
- 建議的修法或緩解措施

我們會在確認後回覆，並在修補上線後再公開討論。

## 支援範圍

- `main` 與 `iterate/*` 分支的最新部署版本。
- 舊版本請先升級再回報；若問題只存在於舊版，我們可能只提供升級建議。

## 內建安全邊界

-  Website audit／Security scan／Browser flow 一律拒絕 RFC1918、loopback、link-local 與雲端 metadata 目的地。
-  Active light 掃描需先通過 DNS TXT 或 well-known 擁有權驗證。
-  Bruno 宣告式 request 不執行 script/test；未知欄位與未知 action 一律拒絕。
