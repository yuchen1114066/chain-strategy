// UAT 報告產生器 — 以真實活頁簿跑完整匯入流程並印出預覽
//
// 用法：
//   node --experimental-strip-types scripts/uat-material-submittal.ts <xlsx 路徑> [專案代碼]
//
// 這支不寫入任何資料，只跑到「預覽」為止，
// 對應規格 K 的流程：上傳 → 分類 → 暫存 → 驗證 → 預覽（human confirmation 之前停住）。

import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { workbookToGrids } from "../src/lib/erp/material-submittal/workbook-reader";
import { parseWorkbook, buildPreview } from "../src/lib/erp/material-submittal/staging";
import { evaluateAllAlerts, summarizeAlerts, SUBMITTAL_ALERT_LABEL } from "../src/lib/erp/material-submittal/alerts";
import { SUBMITTAL_STATUS_LABEL } from "../src/lib/erp/material-submittal/types";
import { evaluateProcurementGate } from "../src/lib/erp/material-submittal/procurement-gate";

const filePath = process.argv[2];
const projectRef = process.argv[3] ?? "UAT-PROJECT";

if (!filePath) {
  console.error("用法：node scripts/uat-material-submittal.ts <xlsx 路徑> [專案代碼]");
  process.exit(1);
}

// 走 buffer 而非 XLSX.readFile：SheetJS 的 ESM 版沒有綁 fs，
// 而且這條路徑跟瀏覽器上傳走的是同一個 API。
const wb = XLSX.read(readFileSync(filePath), { type: "buffer" });
const grids = workbookToGrids(wb);
const batch = parseWorkbook(grids, { fileName: filePath.split("/").pop() ?? filePath, projectRef });
const preview = buildPreview(batch);

const hr = (t: string) => console.log(`\n${"=".repeat(78)}\n${t}\n${"=".repeat(78)}`);
const num = (n: number) => n.toLocaleString("en-US");

hr("匯入批次總覽");
console.log(`檔案：${preview.fileName}`);
console.log(`專案：${preview.projectRef}`);
console.log(`批次狀態：${preview.status}（尚未人工確認、尚未入庫）`);
console.log(`工作表數：${batch.sheets.length}`);
console.table(
  preview.sheetSummaries.map((s) => ({
    工作表: s.sheetName,
    分類: s.classificationLabel,
    筆數: s.recordCount,
    會入庫: s.willImport ? "是" : "否",
    錯誤: s.errors,
    警告: s.warnings,
  })),
);

// ---------- 1. 送審總表 ----------
for (const sheet of batch.sheets) {
  if (!sheet.submittalData) continue;
  hr(`1. 材料送審列（工作表：${sheet.sheetName}）`);
  console.log(`欄位對應：${JSON.stringify(sheet.submittalData.columnMap)}`);
  console.log(`送審單 ${sheet.submittalData.submittals.length} 張、候選廠商 ${sheet.submittalData.candidates.length} 筆\n`);

  console.table(
    sheet.submittalData.submittals.map((s) => ({
      來源列: `${s.sourceRowRange?.start}-${s.sourceRowRange?.end}`,
      送審類別: s.materialCategory,
      預定完成日: s.plannedSubmissionDate ?? "—",
      資料取得日: s.informationObtainedDate ?? "—",
      狀態: SUBMITTAL_STATUS_LABEL[s.status],
      版次: s.currentRevision ?? "—",
      已核可版: s.approvedRevision ?? "—",
      在途版: s.pendingRevision ?? "—",
      原始文字: (s.rawStatusText ?? "").replace(/\s+/g, " "),
    })),
  );

  console.log("\n候選廠商（廠商 / 廠牌 / 經銷商 分開保存）：");
  console.table(
    sheet.submittalData.candidates.map((c) => {
      const parent = sheet.submittalData!.submittals.find((s) => s.id === c.submittalId);
      return {
        列: c.sourceRow,
        送審類別: parent?.materialCategory ?? "",
        廠商: c.manufacturerName ?? "—",
        廠牌: c.brandName ?? "—",
        經銷商: c.distributorName ?? "—",
        暫定: c.isProvisional ? "是" : "",
        材料: (c.materialDescription ?? "").slice(0, 28),
      };
    }),
  );

  // ---------- 控管告警 ----------
  hr(`送審控管告警（基準日：今天）`);
  const alerts = evaluateAllAlerts(sheet.submittalData.submittals, sheet.submittalData.candidates);
  const summary = summarizeAlerts(alerts);
  console.log(
    Object.entries(summary)
      .map(([k, v]) => `${SUBMITTAL_ALERT_LABEL[k as keyof typeof summary]}：${v}`)
      .join("　|　"),
  );
  console.table(
    alerts.map((a) => ({
      類型: SUBMITTAL_ALERT_LABEL[a.kind],
      燈號: a.severity,
      送審類別: a.materialCategory,
      訊息: a.message,
    })),
  );

  // ---------- 採購閘門 ----------
  hr("採購閘門試算（Phase 03 採購交易尚未實作，此處僅為控制介面驗證）");
  console.table(
    sheet.submittalData.submittals.map((s) => {
      const d = evaluateProcurementGate(
        { projectRef, submittalId: s.id },
        { submittals: sheet.submittalData!.submittals },
      );
      return { 送審類別: s.materialCategory, 可否採購: d.allowed ? "放行" : "暫停", 判定: d.code, 說明: d.message };
    }),
  );
}

// ---------- 2 & 4. 報價單 ----------
let quotationIndex = 0;
for (const sheet of batch.sheets) {
  if (!sheet.quotationData) continue;
  quotationIndex += 1;
  const q = sheet.quotationData.quotation;
  hr(`${quotationIndex === 1 ? "2" : "4"}. 廠商報價單（工作表：${sheet.sheetName}）`);
  console.log(`報價廠商（原文）：${q.vendorName ?? "—"}`);
  console.log(`文件標題：${q.documentTitle ?? "—"}`);
  console.log(`報價日期：${q.quoteDate ?? "—"}`);
  console.log(`文件上的工程名稱：${q.projectNameOnDocument ?? "—"}（僅作建議值，不自動建立專案主檔）`);
  console.log(`幣別：${q.currency}`);

  console.log("\n明細（金額一律重算後比對）：");
  console.table(
    q.lines.map((l) => ({
      列: l.sourceRow,
      項次: l.itemCode ?? "—",
      說明: l.description.replace(/\s+/g, " ").slice(0, 34),
      單位: l.unit ?? "—",
      數量: l.quantity ?? "—",
      單價: l.unitPrice ?? "—",
      文件金額: l.lineAmountDeclared ?? "—",
      重算金額: l.lineAmountComputed ?? "—",
      一致: l.isSectionHeader ? "(標題列)" : l.amountReconciliation?.matches ? "✓" : "✗",
      技術註記: l.technicalNote
        ? [
            ...l.technicalNote.certifications.map((c) => `認證:${c}`),
            ...l.technicalNote.standards.map((s) => `標準:${s}`),
            ...l.technicalNote.materials.map((m) => `材質:${m}`),
            ...l.technicalNote.origins.map((o) => `產地:${o}`),
            ...l.technicalNote.dimensions.map((d) => `尺寸:${d}`),
          ].join(" ")
        : "",
    })),
  );

  console.log("\n總額驗證：");
  console.table([
    {
      項目: "小計",
      文件: q.subtotalDeclared ?? "未提供",
      系統重算: num(q.subtotalComputed),
      差異: q.subtotalReconciliation.difference ?? "—",
      判定: q.subtotalReconciliation.declaredMissing ? "文件未提供" : q.subtotalReconciliation.matches ? "一致" : "不一致",
    },
    {
      項目: "稅金",
      文件: q.taxDeclared ?? "未提供",
      系統重算: "—",
      差異: "—",
      判定:
        q.taxRateImplied === null || q.taxRateImplied === undefined
          ? "無稅額"
          : `推得稅率 ${(q.taxRateImplied * 100).toFixed(2)}%`,
    },
    {
      項目: "總計",
      文件: q.totalDeclared ?? "未提供",
      系統重算: num(q.totalComputed),
      差異: q.totalReconciliation.difference ?? "—",
      判定: q.totalReconciliation.declaredMissing ? "文件未提供" : q.totalReconciliation.matches ? "一致" : "不一致",
    },
  ]);

  // ---------- 3. 數量計算佐證 ----------
  if (sheet.quotationData.takeoffs.length > 0) {
    hr(`3. 圖說 / 樓層數量計算佐證（工作表：${sheet.sheetName}）`);
    console.log(`偵測到圖號：${sheet.quotationData.drawingReferences.join("　|　") || "—"}`);
    console.table(
      sheet.quotationData.takeoffs.map((t) => {
        const line = q.lines.find((l) => l.id === t.quotationLineId);
        return {
          列: t.sourceRow,
          圖號: t.drawingReference ?? "—",
          品項: t.fixtureType ?? "—",
          規格: (t.specDescription ?? "").slice(0, 22),
          樓層明細: t.floors.map((f) => `${f.floor}:${f.quantity}`).join(" "),
          樓層加總: t.measuredTotal,
          表上合計: t.declaredTotal ?? "—",
          對應報價項次: line?.itemCode ?? "未對應",
          報價數量: line?.quantity ?? "—",
          數量一致: t.quotationReconciliation?.matches ? "✓" : t.quotationLineId ? "✗" : "—",
        };
      }),
    );
  }
}

// ---------- 5. 空表 ----------
hr("5. 空白 / 未使用工作表警告");
const skipped = batch.sheets.filter((s) => !s.willImport);
if (skipped.length === 0) {
  console.log("（無）");
} else {
  console.table(
    skipped.map((s) => ({
      工作表: s.sheetName,
      判定: s.classification.classification,
      有值列數: s.classification.nonEmptyRows,
      產生正式資料: "否",
      訊息: s.issues.map((i) => i.message).join(" / "),
    })),
  );
}

// ---------- 6. 驗證錯誤 / 警告 ----------
hr("6. 驗證錯誤與警告");
console.log(`ERROR ${preview.severity.ERROR}　WARNING ${preview.severity.WARNING}　INFO ${preview.severity.INFO}`);
console.table(
  batch.issues.map((i) => ({
    等級: i.severity,
    代碼: i.code,
    工作表: i.sheet,
    列: i.row ?? "—",
    欄: i.column ?? "—",
    訊息: i.message,
  })),
);

hr("流程狀態");
console.log(`批次停在「${preview.status}」，未呼叫 confirmBatch()／commitBatch()，`);
console.log("因此沒有任何一筆解析結果寫入正式資料表。");
