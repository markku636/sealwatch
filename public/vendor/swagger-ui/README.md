# Vendored Swagger UI（離線、無第三方 CDN）

`pages/api-docs.vue` 使用這兩個本地檔案，不再從 unpkg 載入；CSP 因此不需要開放外部網域。

- 來源：`swagger-ui-dist@5.11.0`（https://unpkg.com/swagger-ui-dist@5.11.0/）
- 下載日：2026-11-29

| 檔案 | SHA-256 |
| --- | --- |
| `swagger-ui-bundle.js` | `aba894c6d9e1c56e6568fe48a7d3f6913992925826531ac87f1ebc2b03128aab` |
| `swagger-ui.css` | `93f1d44a8ee6589e7bc923c1c30e95dab867a0a8f91d2ab58f8d69258cb6aa07` |

升版時同時更新頁面路徑（版本號在路徑中已移除，只需覆蓋檔案）、本檔的 SHA 與 CSP（應維持不需要外部白名單）。
