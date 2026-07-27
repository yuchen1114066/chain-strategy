# CHIHUA PMC AI COMMAND CENTER V3

祺驊生管採購管理系統 — 單機版，所有資料保存在使用者本機（IndexedDB）。

## 功能

- 匯入六種祺驊ERP Excel報表（BOMR02、INVR17、LRPR05、PURR16、PURR25、MOCR10）
- 自動辨識報表類型（依工作表名稱、標題列、關鍵欄位）
- 自動搜尋標題列（跳過公司名稱、報表標題、查詢條件等前置列）
- 欄位別名Mapping（容忍ERP欄位名稱差異、空格、換行、全形符號）
- 日期格式統一轉換（Excel序號、YYYYMMDD、民國年月日）
- 數值格式清洗（逗號、空格、文字格式）
- 料號/單號保留原始字串（前導零不被截斷）
- 以料號為中心的跨報表查詢驗證
- 本機備份匯出/還原

## 技術

- React + TypeScript + Vite
- IndexedDB（透過 idb 套件）
- SheetJS（xlsx）
- 無後端、無雲端、無AI API

## 開始使用

```bash
npm install
npm run dev
```

## 建置

```bash
npm run build
npm run preview
```

## 測試

```bash
npm test
```

## 測試資料

將祺驊ERP匯出的 `.xlsx` 檔案直接拖曳到「資料管理」頁面的對應報表卡片即可匯入。

系統支援的報表：

| 報表代碼 | 報表名稱 | 對應資料 |
|---------|---------|---------|
| BOMR02 | BOM資料 | 物料清單/用料結構 |
| INVR17 | 庫存明細 | 各倉庫庫存數量 |
| LRPR05 | 庫存預計狀況 | 供需預計異動 |
| PURR16 | 採購明細 | 採購單及交貨狀況 |
| PURR25 | 廠商預交資料 | 供應商回覆交期 |
| MOCR10 | 製令資料 | 製造工單 |

匯入後至「查詢驗證」頁面，輸入料號即可查看跨報表彙整結果。

## 資料夾架構

```
src/
  types/        資料模型定義
  db/           IndexedDB 資料庫操作
  parsers/      Excel 解析、報表辨識、欄位對應
  pages/        頁面元件
  utils/        工具函式
  __tests__/    單元測試
```
