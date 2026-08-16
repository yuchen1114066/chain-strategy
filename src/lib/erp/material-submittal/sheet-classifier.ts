// 工作表分類 — 這張表是送審總表？報價單？還是空的？
//
// 鐵律：只看「結構」，不看廠商名。
//   用工作表名稱或廠商名去判斷（例如看到某某公司就當報價單）看似方便，
//   但換一個專案、換一家廠商就全部失效，而且等於把客戶資料寫死在程式裡。
//   所以判斷依據一律是欄位標題與版面特徵。

import {
  type SheetGrid,
  countNonEmptyRows,
  findHeaderRow,
  isGridEmpty,
} from "./sheet-grid";

export type SheetClassification =
  | "MATERIAL_SUBMITTAL_TRACKER" // 材料送審總表
  | "VENDOR_QUOTATION" // 廠商報價單
  | "EMPTY_SHEET" // 完全空白
  | "NO_STRUCTURED_DATA" // 有零星內容但湊不出結構化紀錄
  | "UNKNOWN"; // 有結構但不認得

export const SHEET_CLASSIFICATION_LABEL: Record<SheetClassification, string> = {
  MATERIAL_SUBMITTAL_TRACKER: "材料送審總表",
  VENDOR_QUOTATION: "廠商報價單",
  EMPTY_SHEET: "空白工作表",
  NO_STRUCTURED_DATA: "無結構化資料",
  UNKNOWN: "未辨識格式",
};

export type SheetClassificationResult = {
  sheetName: string;
  classification: SheetClassification;
  /** 0~1，供 UI 顯示辨識把握度 */
  confidence: number;
  /** 命中的判斷依據，讓使用者看得懂為什麼這樣分類 */
  signals: string[];
  headerRow?: number | null;
  nonEmptyRows: number;
};

/** 送審總表的特徵欄位（狀態欄「送審」＋至少兩個關係欄） */
const SUBMITTAL_HEADER_TOKENS = ["送審", "廠商", "廠牌", "材料"];

/** 報價單的特徵欄位（數量單價金額三件套） */
const QUOTATION_HEADER_TOKENS = ["單位", "數量", "單價", "金額"];

/** 一行內容太少就不算結構化資料 */
const MIN_STRUCTURED_ROWS = 2;

export function classifySheet(grid: SheetGrid): SheetClassificationResult {
  const nonEmptyRows = countNonEmptyRows(grid);
  const signals: string[] = [];

  if (isGridEmpty(grid)) {
    return {
      sheetName: grid.name,
      classification: "EMPTY_SHEET",
      confidence: 1,
      signals: ["整張工作表沒有任何有值儲存格"],
      headerRow: null,
      nonEmptyRows: 0,
    };
  }

  // --- 送審總表 ---
  const submittalHeader = findHeaderRow(grid, SUBMITTAL_HEADER_TOKENS, 10);
  if (submittalHeader !== null) {
    signals.push(`第 ${submittalHeader + 1} 列含送審總表標題欄（${SUBMITTAL_HEADER_TOKENS.join(" / ")}）`);
    if (grid.merges.length > 0) {
      signals.push(`偵測到 ${grid.merges.length} 個合併儲存格 → 一類多候選廠商版面`);
    }
    return {
      sheetName: grid.name,
      classification: "MATERIAL_SUBMITTAL_TRACKER",
      confidence: grid.merges.length > 0 ? 0.95 : 0.8,
      signals,
      headerRow: submittalHeader,
      nonEmptyRows,
    };
  }

  // --- 報價單 ---
  const quotationHeader = findHeaderRow(grid, QUOTATION_HEADER_TOKENS, 20);
  if (quotationHeader !== null) {
    signals.push(
      `第 ${quotationHeader + 1} 列含報價單標題欄（${QUOTATION_HEADER_TOKENS.join(" / ")}）`,
    );
    const dataRows = nonEmptyRows - (quotationHeader + 1);
    if (dataRows < MIN_STRUCTURED_ROWS) {
      signals.push(`標題列之後僅 ${Math.max(dataRows, 0)} 列有值，不足以構成報價明細`);
      return {
        sheetName: grid.name,
        classification: "NO_STRUCTURED_DATA",
        confidence: 0.6,
        signals,
        headerRow: quotationHeader,
        nonEmptyRows,
      };
    }
    return {
      sheetName: grid.name,
      classification: "VENDOR_QUOTATION",
      confidence: 0.9,
      signals,
      headerRow: quotationHeader,
      nonEmptyRows,
    };
  }

  // --- 有內容但認不出結構 ---
  //
  // 這裡要分兩種情況，因為對使用者的意義不一樣：
  //   有表格骨架但標題不認得 → UNKNOWN（可能要加新的 adapter）
  //   只是零散筆記 / 備忘      → NO_STRUCTURED_DATA（本來就不該匯）
  if (nonEmptyRows < MIN_STRUCTURED_ROWS || !looksTabular(grid)) {
    return {
      sheetName: grid.name,
      classification: "NO_STRUCTURED_DATA",
      confidence: 0.9,
      signals: [
        nonEmptyRows < MIN_STRUCTURED_ROWS
          ? `僅 ${nonEmptyRows} 列有值，無法構成結構化紀錄`
          : `${nonEmptyRows} 列有值，但排列不成表格（沒有穩定的多欄結構）`,
      ],
      headerRow: null,
      nonEmptyRows,
    };
  }

  return {
    sheetName: grid.name,
    classification: "UNKNOWN",
    confidence: 0.3,
    signals: ["看得出是表格，但找不到已知的送審總表或報價單標題欄"],
    headerRow: null,
    nonEmptyRows,
  };
}

/** 表格骨架判準：至少 3 列、每列至少 3 欄有值 */
const MIN_TABULAR_ROWS = 3;
const MIN_TABULAR_COLS = 3;

function looksTabular(grid: SheetGrid): boolean {
  let wideRows = 0;
  for (const row of grid.rows) {
    const filled = (row ?? []).filter((c) => c !== null && c !== undefined && String(c).trim() !== "").length;
    if (filled >= MIN_TABULAR_COLS) wideRows += 1;
    if (wideRows >= MIN_TABULAR_ROWS) return true;
  }
  return false;
}
