// 測試用工作表夾具
//
// 刻意使用中性代號（廠商甲 / 品牌乙 / 類別一），不寫入任何真實
// 廠商、品牌、專案名稱 —— 客戶資料不該躺在版本庫的測試碼裡。
// 版面結構則忠實複製真實檔案：合併儲存格、右側樓層表、缺總計等。

import type { CellValue, MergeRange, SheetGrid } from "../sheet-grid";

export function grid(name: string, rows: CellValue[][], merges: MergeRange[] = []): SheetGrid {
  return { name, rows, merges };
}

/** 欄合併：同一欄從 startRow 到 endRow */
export function colMerge(col: number, startRow: number, endRow: number): MergeRange {
  return { startRow, endRow, startCol: col, endCol: col };
}

/**
 * 送審總表夾具。
 * 版面：A 預定日 / B 取得日 / C 類別(無標題) / D 送審 / E 廠商 / F 廠牌 / G 材料 / H 經銷商
 * 兩個群組：第一個 3 列 3 家候選、第二個 2 列全暫定。
 */
export function submittalTrackerGrid(): SheetGrid {
  const rows: CellValue[][] = [
    ["預定送審完成日", "資料取得日期", null, "送審", "廠商", "廠牌", "材料", "經銷商"],
    // 群組一：列 2-4（0-based 1-3）
    [46234, 46234, "類別一", "送審中(B版)", "廠商甲", "品牌甲", "材料甲", "經銷甲"],
    [null, null, null, null, "廠商乙", "品牌乙", "材料乙", "X"],
    [null, null, null, null, "廠商丙", null, "材料丙", null],
    // 群組二：列 5-6（0-based 4-5）全為暫定廠商
    [46295, null, "類別二", "無資料", "廠商丁(暫)", null, null, null],
    [null, null, null, null, "廠商戊(暫)", null, null, null],
  ];
  const merges: MergeRange[] = [
    colMerge(0, 1, 3),
    colMerge(1, 1, 3),
    colMerge(2, 1, 3),
    colMerge(3, 1, 3),
    colMerge(0, 4, 5),
    colMerge(1, 4, 5),
    colMerge(2, 4, 5),
    colMerge(3, 4, 5),
  ];
  return grid("送審總表夾具", rows, merges);
}

/**
 * 報價單夾具（含抬頭、小計/稅/總計、右側樓層數量表）。
 * 右側區塊自第 10 欄（K）起，模擬真實檔案的版面。
 */
export function quotationWithTakeoffGrid(): SheetGrid {
  const rows: CellValue[][] = [
    ["報價廠商甲", null, null, null, null, null, null, null, null, null, null],
    ["詳細價目表-報價單", null, null, null, null, null, null, null, null, null, null],
    [null, null, null, null, "日期", 46146, null, null, null, null, null],
    [null, null, null, null, null, null, null, null, null, null, null],
    ["工程名稱", "工程甲", null, null, "會計科目", null, null, null, null, null, null],
    ["施工地點", "地點甲", null, null, "工程編號", null, null, null, null, null, null],
    // 標題列（0-based 6）
    ["項 次", "工  作  項  目", "單位", "數量", "單價", "金額(元)", "備註", null, null, null, null],
    // 分類標題列：沒有數量單價
    ["壹.一", "分類一", null, null, null, null, null, null, null, null, null],
    ["壹.一.1", "品項甲", "盞", 10, 100, 1000, null, null, null, null, null],
    ["壹.一.2", "品項乙", "盞", 5, 200, 1000, null, null, null, null, null],
    [null, "小計", null, null, null, 2000, null, null, null, null, null],
    [null, "稅金", null, null, null, 100, null, null, null, null, null],
    [null, "總計", null, null, null, 2100, null, null, null, null, null],
  ];
  // 右側樓層數量表：K=品項(10) L=圖號/規格(11) M..O=樓層(12-14) P=TOTAL(15)
  rows[6][10] = null;
  rows[7] = [...rows[7], null, null, null, null, null];
  // 樓層標題列放在 0-based 8
  rows[8][10] = null;
  rows[8][11] = "圖號-A 平面圖";
  rows[8][12] = "B1F";
  rows[8][13] = "1F";
  rows[8][14] = "2F";
  rows[8][15] = "TOTAL";
  // 資料列
  rows[9][10] = "品項甲";
  rows[9][11] = "規格甲";
  rows[9][12] = 6;
  rows[9][13] = 3;
  rows[9][14] = 1;
  rows[9][15] = 10;
  rows[10][10] = "品項乙";
  rows[10][11] = "規格乙";
  rows[10][12] = 2;
  rows[10][13] = 2;
  rows[10][14] = 1;
  rows[10][15] = 5;

  return grid("報價單夾具", rows);
}

/** 沒有小計 / 稅 / 總計的報價單（部分廠商只給明細） */
export function quotationWithoutTotalsGrid(): SheetGrid {
  const rows: CellValue[][] = [
    ["項 次", "項目及說明", "單 位", "數量", "單 價", "金額", "編碼(備註)"],
    ["甲.1", "品項甲", "支", 10, 30, 300, "CE認證"],
    ["甲.2", "品項乙", "組", 2, 50, 100, "SUS304 40*35*15cm"],
    ["甲.3", "品項丙", "支", 1, 500, 500, "NFC17-102\n歐盟進口"],
  ];
  return grid("無總計報價單夾具", rows);
}

/** 金額算錯的報價單（數量 × 單價 ≠ 文件金額） */
export function quotationWithBadAmountGrid(): SheetGrid {
  const rows: CellValue[][] = [
    ["項 次", "項目及說明", "單 位", "數量", "單 價", "金額", "備註"],
    ["甲.1", "品項甲", "支", 10, 30, 300, null],
    // 2 × 50 = 100，但文件寫 999
    ["甲.2", "品項乙", "組", 2, 50, 999, null],
  ];
  return grid("金額錯誤夾具", rows);
}

/** 完全空白的工作表 */
export function emptyGrid(): SheetGrid {
  return grid("空白夾具", []);
}

/** 有零星文字但構不成結構的工作表 */
export function scatteredGrid(): SheetGrid {
  return grid("零星內容夾具", [["備忘"], [null], ["稍後補"]]);
}
