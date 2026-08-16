import test from "node:test";
import assert from "node:assert/strict";

import {
  buildPreview,
  commitBatch,
  confirmBatch,
  ImportConfirmationError,
  parseWorkbook,
} from "../staging";
import {
  emptyGrid,
  quotationWithBadAmountGrid,
  quotationWithTakeoffGrid,
  scatteredGrid,
  submittalTrackerGrid,
} from "./fixtures";

const OPTS = { fileName: "夾具.xlsx", projectRef: "P1", batchId: "B1", stagedAt: "2026-08-16T00:00:00Z" };

test("解析整本活頁簿後批次停在 STAGED，不會直接入庫", () => {
  const batch = parseWorkbook([submittalTrackerGrid(), quotationWithTakeoffGrid()], OPTS);
  assert.equal(batch.status, "STAGED");
  assert.equal(batch.confirmedBy, null);
  assert.equal(batch.committedAt, null);
});

test("空白工作表出警告且不產生任何正式資料", () => {
  const batch = parseWorkbook([emptyGrid()], OPTS);
  const sheet = batch.sheets[0];
  assert.equal(sheet.classification.classification, "EMPTY_SHEET");
  assert.equal(sheet.willImport, false);
  assert.equal(sheet.recordCount, 0);
  assert.ok(batch.issues.some((i) => i.code === "EMPTY_SHEET" && i.severity === "WARNING"));
});

test("零星內容工作表回 NO_STRUCTURED_DATA 且不產生正式資料", () => {
  const batch = parseWorkbook([scatteredGrid()], OPTS);
  assert.equal(batch.sheets[0].classification.classification, "NO_STRUCTURED_DATA");
  assert.equal(batch.sheets[0].willImport, false);
  assert.ok(batch.issues.some((i) => i.code === "NO_STRUCTURED_DATA"));
});

test("預覽摘要統計各類筆數與嚴重度", () => {
  const batch = parseWorkbook(
    [submittalTrackerGrid(), quotationWithTakeoffGrid(), emptyGrid()],
    OPTS,
  );
  const p = buildPreview(batch);
  assert.equal(p.totals.submittals, 2);
  assert.equal(p.totals.candidates, 5);
  assert.equal(p.totals.quotations, 1);
  assert.equal(p.totals.quotationLines, 2);
  assert.equal(p.totals.takeoffs, 2);
  assert.equal(p.totals.skippedSheets, 1);
  assert.equal(p.status, "STAGED");
});

test("未經人工確認就入庫會被擋下來", () => {
  const batch = parseWorkbook([submittalTrackerGrid()], OPTS);
  assert.throws(() => commitBatch(batch), ImportConfirmationError);
});

test("確認後才能入庫，且入庫資料等同暫存內容", () => {
  const batch = parseWorkbook([submittalTrackerGrid()], OPTS);
  const confirmed = confirmBatch(batch, { confirmedBy: "審核人甲", now: "2026-08-16T01:00:00Z" });
  assert.equal(confirmed.status, "CONFIRMED");

  const result = commitBatch(confirmed, { now: "2026-08-16T02:00:00Z" });
  assert.equal(result.batch.status, "COMMITTED");
  assert.equal(result.submittals.length, 2);
  assert.equal(result.candidates.length, 5);
});

test("沒有指定確認人不能確認", () => {
  const batch = parseWorkbook([submittalTrackerGrid()], OPTS);
  assert.throws(() => confirmBatch(batch, { confirmedBy: "  " }), ImportConfirmationError);
});

test("有驗證 ERROR 時預設不可確認", () => {
  const batch = parseWorkbook([quotationWithBadAmountGrid()], OPTS);
  assert.ok(batch.issues.some((i) => i.severity === "ERROR"));
  assert.throws(() => confirmBatch(batch, { confirmedBy: "審核人甲" }), ImportConfirmationError);
});

test("明示 acceptErrors 才能帶著錯誤確認，並留下確認人", () => {
  const batch = parseWorkbook([quotationWithBadAmountGrid()], OPTS);
  const confirmed = confirmBatch(batch, { confirmedBy: "審核人甲", acceptErrors: true });
  assert.equal(confirmed.status, "CONFIRMED");
  assert.equal(confirmed.confirmedBy, "審核人甲");
});

test("空白工作表即使整批入庫也不會產生資料", () => {
  const batch = parseWorkbook([emptyGrid(), submittalTrackerGrid()], OPTS);
  const confirmed = confirmBatch(batch, { confirmedBy: "審核人甲" });
  const result = commitBatch(confirmed);
  // 只有送審總表那張表產出資料
  assert.equal(result.submittals.length, 2);
  assert.equal(result.quotations.length, 0);
});

test("已入庫的批次不能重複確認", () => {
  const batch = parseWorkbook([submittalTrackerGrid()], OPTS);
  const confirmed = confirmBatch(batch, { confirmedBy: "審核人甲" });
  const committed = commitBatch(confirmed).batch;
  assert.throws(() => confirmBatch(committed, { confirmedBy: "審核人甲" }), ImportConfirmationError);
});
