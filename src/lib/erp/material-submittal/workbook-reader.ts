// SheetJS → SheetGrid 轉接層
//
// 這是整個 material-submittal 模組裡唯一認識 SheetJS 的檔案。
// 其餘解析邏輯只吃中性的 SheetGrid，好處：
//   - 單元測試不必產生真的 .xlsx
//   - 日後改用別的解析器（或搬到後端）只要改這一支

import * as XLSX from "xlsx";
import type { CellValue, MergeRange, SheetGrid } from "./sheet-grid";

export function workbookToGrids(wb: XLSX.WorkBook): SheetGrid[] {
  return wb.SheetNames.map((name) => worksheetToGrid(name, wb.Sheets[name]));
}

export function worksheetToGrid(name: string, ws: XLSX.WorkSheet | undefined): SheetGrid {
  if (!ws || !ws["!ref"]) {
    // 沒有 !ref 代表整張表連一個有值儲存格都沒有
    return { name, rows: [], merges: [] };
  }

  const rows = XLSX.utils.sheet_to_json<CellValue[]>(ws, {
    header: 1,
    defval: null,
    raw: true,
    blankrows: true,
  }) as CellValue[][];

  const merges: MergeRange[] = (ws["!merges"] ?? []).map((m) => ({
    startRow: m.s.r,
    endRow: m.e.r,
    startCol: m.s.c,
    endCol: m.e.c,
  }));

  return { name, rows, merges };
}

/** 從 ArrayBuffer 讀出所有工作表（瀏覽器上傳路徑用） */
export function readWorkbookGrids(buffer: ArrayBuffer): SheetGrid[] {
  const wb = XLSX.read(buffer, { type: "array" });
  return workbookToGrids(wb);
}
