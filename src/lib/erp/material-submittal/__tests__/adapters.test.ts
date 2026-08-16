import test from "node:test";
import assert from "node:assert/strict";

import { parseSubmittalTracker } from "../adapters/submittal-tracker";
import { parseVendorQuotation } from "../adapters/vendor-quotation";
import { parseDrawingTakeoff } from "../adapters/drawing-takeoff";
import { parseTechnicalNote } from "../adapters/technical-note";
import { classifySheet } from "../sheet-classifier";
import {
  emptyGrid,
  quotationWithBadAmountGrid,
  quotationWithTakeoffGrid,
  quotationWithoutTotalsGrid,
  scatteredGrid,
  submittalTrackerGrid,
} from "./fixtures";

// ---------------------------------------------------------------- 分類

test("送審總表被分類為 MATERIAL_SUBMITTAL_TRACKER", () => {
  const r = classifySheet(submittalTrackerGrid());
  assert.equal(r.classification, "MATERIAL_SUBMITTAL_TRACKER");
});

test("報價單被分類為 VENDOR_QUOTATION", () => {
  assert.equal(classifySheet(quotationWithTakeoffGrid()).classification, "VENDOR_QUOTATION");
  assert.equal(classifySheet(quotationWithoutTotalsGrid()).classification, "VENDOR_QUOTATION");
});

test("空白工作表被分類為 EMPTY_SHEET", () => {
  const r = classifySheet(emptyGrid());
  assert.equal(r.classification, "EMPTY_SHEET");
  assert.equal(r.nonEmptyRows, 0);
});

test("零星內容工作表被分類為 NO_STRUCTURED_DATA", () => {
  assert.equal(classifySheet(scatteredGrid()).classification, "NO_STRUCTURED_DATA");
});

// ---------------------------------------------------------------- 送審總表

test("合併儲存格群組 → 一張送審單、群組內每列 → 一筆候選廠商", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  assert.equal(r.submittals.length, 2);
  assert.equal(r.candidates.length, 5);

  const first = r.submittals[0];
  assert.equal(first.materialCategory, "類別一");
  assert.equal(first.status, "UNDER_REVIEW");
  assert.equal(first.currentRevision, "B");
  assert.equal(first.plannedSubmissionDate, "2026-07-31");
  assert.equal(first.sourceRowRange?.start, 2);
  assert.equal(first.sourceRowRange?.end, 4);
});

test("送審類別欄雖然沒有標題，仍能以狀態欄左側定位出來", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  assert.equal(r.columnMap["送審類別"], 2);
  assert.equal(r.columnMap["送審狀態"], 3);
});

test("廠商 / 廠牌 / 經銷商 分開保存，不壓成單一供應商欄", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  const c = r.candidates[0];
  assert.equal(c.manufacturerName, "廠商甲");
  assert.equal(c.brandName, "品牌甲");
  assert.equal(c.distributorName, "經銷甲");
});

test("經銷商欄的 X 佔位符不會變成一家叫 X 的廠商", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  assert.equal(r.candidates[1].distributorName, null);
  assert.ok(r.issues.some((i) => i.code === "DISTRIBUTOR_PLACEHOLDER"));
});

test("(暫) 廠商被標記，且全暫定時出警告", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  const provisional = r.candidates.filter((c) => c.isProvisional);
  assert.equal(provisional.length, 2);
  assert.ok(r.issues.some((i) => i.code === "PROVISIONAL_CANDIDATE_ONLY"));
});

test("匯入不做選商決定：isSelected 一律 false", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P1" });
  assert.ok(r.candidates.every((c) => c.isSelected === false));
});

test("專案來自匯入參數，不從試算表臆測", () => {
  const r = parseSubmittalTracker(submittalTrackerGrid(), { projectRef: "P-ABC" });
  assert.ok(r.submittals.every((s) => s.projectRef === "P-ABC"));
});

// ---------------------------------------------------------------- 報價單

test("報價單抬頭、日期、工程名稱可解析", () => {
  const r = parseVendorQuotation(quotationWithTakeoffGrid());
  assert.equal(r.quotation?.vendorName, "報價廠商甲");
  assert.equal(r.quotation?.quoteDate, "2026-05-04");
  assert.equal(r.quotation?.projectNameOnDocument, "工程甲");
  assert.equal(r.quotation?.siteLocation, "地點甲");
});

test("分類標題列被標記，且不參與金額加總", () => {
  const r = parseVendorQuotation(quotationWithTakeoffGrid());
  const header = r.quotation!.lines.find((l) => l.itemCode === "壹.一");
  assert.equal(header?.isSectionHeader, true);
  // 兩筆明細各 1000 → 小計 2000（標題列沒被算進去）
  assert.equal(r.quotation!.subtotalComputed, 2000);
});

test("小計 / 總計以系統重算為準並與文件比對一致", () => {
  const r = parseVendorQuotation(quotationWithTakeoffGrid());
  const q = r.quotation!;
  assert.equal(q.subtotalReconciliation.matches, true);
  assert.equal(q.totalComputed, 2100);
  assert.equal(q.totalReconciliation.matches, true);
  assert.equal(q.taxRateImplied, 0.05);
});

test("數量 × 單價 ≠ 文件金額 → 出 ERROR，不靜默採用任一邊", () => {
  const r = parseVendorQuotation(quotationWithBadAmountGrid());
  const err = r.issues.find((i) => i.code === "LINE_AMOUNT_MISMATCH");
  assert.ok(err, "應該要有金額不符的錯誤");
  assert.equal(err!.severity, "ERROR");
  const line = r.quotation!.lines.find((l) => l.itemCode === "甲.2")!;
  assert.equal(line.lineAmountComputed, 100);
  assert.equal(line.lineAmountDeclared, 999);
  assert.equal(line.amountReconciliation?.matches, false);
});

test("文件沒有小計 / 總計時自行重算，並標記為未提供而非視為一致", () => {
  const r = parseVendorQuotation(quotationWithoutTotalsGrid());
  const q = r.quotation!;
  assert.equal(q.subtotalComputed, 900); // 300 + 100 + 500
  assert.equal(q.subtotalReconciliation.declaredMissing, true);
  assert.equal(q.subtotalReconciliation.matches, false);
  assert.ok(r.issues.some((i) => i.code === "DOCUMENT_TOTAL_MISSING"));
});

test("第一列就是明細標題時，不會把「項次」誤當成廠商名", () => {
  const r = parseVendorQuotation(quotationWithoutTotalsGrid());
  assert.equal(r.quotation?.vendorName, null);
  assert.equal(r.quotation?.documentTitle, null);
});

// ---------------------------------------------------------------- 技術註記

test("CE 認證被抽成結構化認證欄位", () => {
  const n = parseTechnicalNote("CE認證")!;
  assert.deepEqual(n.certifications, ["CE"]);
  assert.equal(n.raw, "CE認證");
});

test("標準編號與產地分別歸類", () => {
  const n = parseTechnicalNote("NFC17-102\n歐盟進口")!;
  assert.ok(n.standards.includes("NFC17-102"));
  assert.deepEqual(n.origins, ["歐盟"]);
});

test("材質代號歸為材質，不重複列為標準", () => {
  const n = parseTechnicalNote("40*35*15cm-SUS304")!;
  assert.ok(n.materials.includes("SUS304"));
  assert.ok(!n.standards.includes("SUS304"));
  assert.ok(n.dimensions.length > 0);
});

test("空備註回 null，不產生空殼註記", () => {
  assert.equal(parseTechnicalNote(""), null);
  assert.equal(parseTechnicalNote(null), null);
});

// ---------------------------------------------------------------- 數量計算佐證

test("右側樓層表被解析成數量佐證，並掛回對應報價行", () => {
  const g = quotationWithTakeoffGrid();
  const q = parseVendorQuotation(g);
  const detailLastCol = Math.max(
    ...Object.values(q.columnMap).filter((v): v is number => v !== null),
  );
  const t = parseDrawingTakeoff(g, { detailLastCol, quotation: q.quotation });

  assert.equal(t.takeoffs.length, 2);
  assert.ok(t.drawingReferences.includes("圖號-A 平面圖"));

  const first = t.takeoffs[0];
  assert.equal(first.drawingReference, "圖號-A 平面圖");
  assert.equal(first.fixtureType, "品項甲");
  // 6 + 3 + 1 = 10，與表上 TOTAL 一致
  assert.equal(first.measuredTotal, 10);
  assert.equal(first.declaredTotal, 10);
  assert.equal(first.totalReconciliation.matches, true);
  // 逐層明細保留，數量爭議可追到樓層
  assert.deepEqual(first.floors, [
    { floor: "B1F", quantity: 6 },
    { floor: "1F", quantity: 3 },
    { floor: "2F", quantity: 1 },
  ]);
  // 掛回報價行且數量一致
  assert.ok(first.quotationLineId);
  assert.equal(first.quotationReconciliation?.matches, true);
});

test("樓層數量表不會被當成報價明細匯入", () => {
  const g = quotationWithTakeoffGrid();
  const q = parseVendorQuotation(g);
  // 明細只有 2 筆（外加 1 筆分類標題），右側樓層表不算報價行
  const detailLines = q.quotation!.lines.filter((l) => !l.isSectionHeader);
  assert.equal(detailLines.length, 2);
});
