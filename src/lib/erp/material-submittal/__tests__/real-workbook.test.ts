// 真實活頁簿回歸測試（選用）
//
// 為什麼要 opt-in？
//   真實工程檔含客戶、廠商與報價資訊，不應該進版本庫。
//   所以檔案由執行者自行提供：
//     MATERIAL_SUBMITTAL_UAT_FILE=/path/to/workbook.xlsx npm run test:uat
//   沒設環境變數時整組跳過，CI 不會因為缺檔而失敗。
//
// 這組測試鎖住的是「解析行為」而不是「某家廠商的名字」：
//   斷言只檢查筆數、金額一致性、分類結果與數量勾稽，
//   不寫入任何真實名稱。

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";

import { workbookToGrids } from "../workbook-reader";
import { buildPreview, parseWorkbook } from "../staging";

const FILE = process.env.MATERIAL_SUBMITTAL_UAT_FILE;
const available = Boolean(FILE && existsSync(FILE));

test(
  "真實活頁簿：四張工作表分類正確、金額與圖說數量全部勾稽通過",
  { skip: available ? false : "未設定 MATERIAL_SUBMITTAL_UAT_FILE，略過真實檔回歸" },
  () => {
    const wb = XLSX.read(readFileSync(FILE!), { type: "buffer" });
    const batch = parseWorkbook(workbookToGrids(wb), {
      fileName: "uat.xlsx",
      projectRef: "UAT",
      batchId: "uat",
      stagedAt: "2026-08-16T00:00:00Z",
    });
    const preview = buildPreview(batch);

    // 一張送審總表 + 兩張報價單 + 一張空表
    const byClass = preview.sheetSummaries.map((s) => s.classification);
    assert.equal(byClass.filter((c) => c === "MATERIAL_SUBMITTAL_TRACKER").length, 1);
    assert.equal(byClass.filter((c) => c === "VENDOR_QUOTATION").length, 2);
    assert.equal(byClass.filter((c) => c === "EMPTY_SHEET").length, 1);

    // 送審單 13 張、候選廠商 22 筆
    assert.equal(preview.totals.submittals, 13);
    assert.equal(preview.totals.candidates, 22);

    // 空表不產生任何正式資料
    assert.equal(preview.totals.skippedSheets, 1);

    // 兩張報價單共 24 筆明細、12 筆數量佐證
    assert.equal(preview.totals.quotationLines, 24);
    assert.equal(preview.totals.takeoffs, 12);

    // 沒有任何 ERROR：所有行金額與樓層數量都對得上
    assert.equal(preview.severity.ERROR, 0, "真實檔不應出現金額或數量勾稽錯誤");

    // 逐行金額一致性
    for (const sheet of batch.sheets) {
      if (!sheet.quotationData) continue;
      for (const line of sheet.quotationData.quotation.lines) {
        if (line.isSectionHeader) continue;
        if (line.amountReconciliation && !line.amountReconciliation.declaredMissing) {
          assert.equal(
            line.amountReconciliation.matches,
            true,
            `第 ${line.sourceRow} 列金額應一致`,
          );
        }
      }
      // 每筆數量佐證都掛得回報價行且數量相符
      for (const t of sheet.quotationData.takeoffs) {
        assert.ok(t.quotationLineId, `第 ${t.sourceRow} 列數量佐證應對應到報價行`);
        assert.equal(t.quotationReconciliation?.matches, true, `第 ${t.sourceRow} 列數量應相符`);
      }
    }

    // 狀態與版次確實被拆開：至少有一筆同時帶已核可版與在途版
    const trackerSheet = batch.sheets.find((s) => s.submittalData)!;
    const compound = trackerSheet.submittalData!.submittals.filter(
      (s) => s.approvedRevision && s.pendingRevision && s.approvedRevision !== s.pendingRevision,
    );
    assert.ok(compound.length >= 1, "應解析出「完成X版進Y版」這類複合狀態");

    // 每一張送審單都保留原始狀態文字
    for (const s of trackerSheet.submittalData!.submittals) {
      assert.ok(s.rawStatusText, "原始狀態文字必須保留供稽核");
    }

    // 批次仍停在 STAGED —— 解析不等於入庫
    assert.equal(batch.status, "STAGED");
  },
);
