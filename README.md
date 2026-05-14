# Schema Script Generator

這是一個網址轉 JSON-LD schema script 的小工具：輸入網址後，會讀取網頁內容並輸出固定格式的結構化資料。

## 使用方式

```bash
node server.mjs
```

開啟：

```text
http://localhost:5173
```

目前固定輸出欄位包含：

- `WebPage`：`name`、`description`、`url`、`breadcrumb`
- `ItemList`：商品或方案清單，內含 `Product`、`Brand`、`Offer`
- `HowTo`：若頁面有申請、啟用或步驟內容，會自動產生流程 schema

工具會先做本機 JSON-LD 格式檢查；若有 JSON 格式或基本欄位問題，畫面會顯示提醒。

## 部署方式

這個工具需要後端代理抓取外部網頁內容，所以不能只部署到 GitHub Pages。建議做法是：

1. 在 GitHub 建立一個新的 repository。
2. 將本資料夾所有檔案推上 GitHub。
3. 到 Render 建立 New Web Service。
4. 連接剛建立的 GitHub repository。
5. Render 會讀取 `render.yaml`，使用 `node server.mjs` 啟動服務。
6. 部署完成後，Render 會提供一個公開網址，可分享給同事使用。

Render 部署後可檢查：

```text
https://你的服務網址.onrender.com/healthz
```

回傳 `{"ok":true}` 即代表服務正常。

## 為什麼不是 GitHub Pages

GitHub Pages 只能放靜態 HTML/CSS/JS。這個工具需要伺服器端去抓使用者輸入的網址，避免瀏覽器 CORS 限制，因此需要 Render、Railway、Fly.io、Vercel Serverless 或其他可執行 Node.js 的平台。
