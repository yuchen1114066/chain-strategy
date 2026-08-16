// 送審狀態解析測試
//
// 測資一律用「狀態句型」，不寫入任何真實廠商 / 品牌 / 專案名稱。

import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePlaceholder,
  parsePartyName,
  parseSubmittalStatus,
} from "../status-parser";

test("送審中(B版) 拆成 status=UNDER_REVIEW + revision=B", () => {
  const r = parseSubmittalStatus("送審中(B版)");
  assert.equal(r.status, "UNDER_REVIEW");
  assert.equal(r.revision, "B");
  assert.equal(r.confidence, "exact");
  // 原文必須保留
  assert.equal(r.raw, "送審中(B版)");
});

test("送審中(A版) 同樣拆得出 A 版", () => {
  const r = parseSubmittalStatus("送審中(A版)");
  assert.equal(r.status, "UNDER_REVIEW");
  assert.equal(r.revision, "A");
});

test("撰寫中(A版) 是 DRAFTING，不可誤判為送審中", () => {
  const r = parseSubmittalStatus("撰寫中(A版)");
  assert.equal(r.status, "DRAFTING");
  assert.equal(r.revision, "A");
});

test("完成0版 是 APPROVED，版次 0", () => {
  const r = parseSubmittalStatus("完成0版");
  assert.equal(r.status, "APPROVED");
  assert.equal(r.revision, "0");
  assert.equal(r.approvedRevision, "0");
});

test("完成0版進0A版 拆出已核可版與在途版，並標記為需人工確認", () => {
  const r = parseSubmittalStatus("完成0版進0A版");
  assert.equal(r.status, "APPROVED");
  assert.equal(r.approvedRevision, "0");
  assert.equal(r.pendingRevision, "0A");
  assert.equal(r.confidence, "compound");
});

test("複合狀態的括號補充會被抽成 note，不混進版次", () => {
  const r = parseSubmittalStatus("完成0版進0A版(加送某廠商)");
  assert.equal(r.approvedRevision, "0");
  assert.equal(r.pendingRevision, "0A");
  assert.equal(r.note, "加送某廠商");
});

test("無資料 → NO_DATA，且沒有版次", () => {
  const r = parseSubmittalStatus("無資料");
  assert.equal(r.status, "NO_DATA");
  assert.equal(r.revision, null);
});

test("含換行與未閉合括號的無資料仍可解析，補充文字進 note", () => {
  const r = parseSubmittalStatus('無資料\r\n(圖說綁標"某品牌"');
  assert.equal(r.status, "NO_DATA");
  assert.ok(r.note && r.note.includes("圖說綁標"));
});

test("釋疑類敘述 → IN_CLARIFICATION", () => {
  const r = parseSubmittalStatus("正在進行需求修正釋疑");
  assert.equal(r.status, "IN_CLARIFICATION");
});

test("空字串 → NOT_STARTED 且信心為 unknown", () => {
  const r = parseSubmittalStatus("");
  assert.equal(r.status, "NOT_STARTED");
  assert.equal(r.confidence, "unknown");
});

test("看不懂的字串不硬猜狀態，退回 NOT_STARTED + unknown", () => {
  const r = parseSubmittalStatus("？？？");
  assert.equal(r.status, "NOT_STARTED");
  assert.equal(r.confidence, "unknown");
  assert.equal(r.raw, "？？？");
});

test("(暫) 標記被抽成 isProvisional，名稱不含標記", () => {
  const p = parsePartyName("某廠商(暫)");
  assert.equal(p?.name, "某廠商");
  assert.equal(p?.isProvisional, true);
});

test("沒有 (暫) 的名稱不會被標成暫定", () => {
  const p = parsePartyName("某廠商");
  assert.equal(p?.name, "某廠商");
  assert.equal(p?.isProvisional, false);
});

test("經銷商欄的 X 佔位符正規化為 null，避免憑空生出一家廠商", () => {
  assert.equal(normalizePlaceholder("X"), null);
  assert.equal(normalizePlaceholder("x"), null);
  assert.equal(normalizePlaceholder("無"), null);
  assert.equal(normalizePlaceholder("-"), null);
});

test("正常經銷商名稱不會被當成佔位符吃掉", () => {
  assert.equal(normalizePlaceholder("某經銷商"), "某經銷商");
});
