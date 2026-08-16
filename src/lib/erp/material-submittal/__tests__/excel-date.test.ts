import test from "node:test";
import assert from "node:assert/strict";
import { compareIsoDate, excelSerialToDate, todayIso } from "../excel-date";

test("Excel 序號轉成正確日期（1900 閏年臭蟲已補償）", () => {
  // 這幾個序號取自真實工程總表的日期欄
  assert.equal(excelSerialToDate(46203).iso, "2026-06-30");
  assert.equal(excelSerialToDate(46234).iso, "2026-07-31");
  assert.equal(excelSerialToDate(46265).iso, "2026-08-31");
  assert.equal(excelSerialToDate(46295).iso, "2026-09-30");
  assert.equal(excelSerialToDate(46146).iso, "2026-05-04");
});

test("已知錨點：序號 25569 = 1970-01-01", () => {
  assert.equal(excelSerialToDate(25569).iso, "1970-01-01");
});

test("帶小數的序號只取日期部分", () => {
  assert.equal(excelSerialToDate(46203.75).iso, "2026-06-30");
});

test("空值回 empty，不產生假日期", () => {
  assert.equal(excelSerialToDate(null).iso, null);
  assert.equal(excelSerialToDate(undefined).iso, null);
  assert.equal(excelSerialToDate("").kind, "empty");
});

test("超出合理範圍的數字不轉換，並附警告", () => {
  const r = excelSerialToDate(12);
  assert.equal(r.iso, null);
  assert.equal(r.kind, "invalid");
  assert.ok(r.warning);
});

test("已是字串日期就直接採用", () => {
  assert.equal(excelSerialToDate("2026-08-31").iso, "2026-08-31");
  assert.equal(excelSerialToDate("2026/08/31").iso, "2026-08-31");
});

test("不存在的日期會被擋下來，而不是靜默進位", () => {
  const r = excelSerialToDate("2026-02-31");
  assert.equal(r.iso, null);
  assert.equal(r.kind, "invalid");
});

test("無法解析的字串回 invalid 並保留原文說明", () => {
  const r = excelSerialToDate("待確認");
  assert.equal(r.iso, null);
  assert.ok(r.warning?.includes("待確認"));
});

test("compareIsoDate 依時間先後排序", () => {
  assert.ok(compareIsoDate("2026-07-31", "2026-08-16") < 0);
  assert.ok(compareIsoDate("2026-09-30", "2026-08-16") > 0);
  assert.equal(compareIsoDate("2026-08-16", "2026-08-16"), 0);
});

test("todayIso 可注入時間，測試不隨真實時間漂移", () => {
  assert.equal(todayIso(new Date(2026, 7, 16)), "2026-08-16");
});
