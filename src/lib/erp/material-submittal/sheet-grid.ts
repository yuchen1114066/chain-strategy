// 試算表中性表示法 SheetGrid
//
// 為什麼不直接吃 SheetJS 的物件？
//   1. 解析邏輯要能單元測試 —— 測試不該為了造一個工作表而去建 .xlsx
//   2. 未來換掉 SheetJS（或改走後端解析）時，adapter 一行都不用改
//   所以只有 workbook-reader.ts 認識 SheetJS，其他檔案一律只認 SheetGrid。

export type CellValue = string | number | boolean | Date | null;

/** 合併儲存格範圍，列與欄皆為 0-based、含頭含尾 */
export type MergeRange = {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
};

export type SheetGrid = {
  name: string;
  /** rows[r][c]；不足的欄位視為 null */
  rows: CellValue[][];
  merges: MergeRange[];
};

/** 讀格子，越界回 null（省掉每個 adapter 都要防呆） */
export function cell(grid: SheetGrid, row: number, col: number): CellValue {
  const r = grid.rows[row];
  if (!r) return null;
  const v = r[col];
  return v === undefined ? null : v;
}

/** 讀成去頭尾空白的字串，空值回 null */
export function cellText(grid: SheetGrid, row: number, col: number): string | null {
  const v = cell(grid, row, col);
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  const s = String(v).trim();
  return s === "" ? null : s;
}

/** 讀成數字；非數字（或空）回 null。字串會剝掉千分位與貨幣符號 */
export function cellNumber(grid: SheetGrid, row: number, col: number): number | null {
  const v = cell(grid, row, col);
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const cleaned = v.replace(/[,\s$NT＄，]/g, "");
    if (cleaned === "" || !/^-?\d*\.?\d+$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** 該列是否整列為空 */
export function isRowEmpty(grid: SheetGrid, row: number): boolean {
  const r = grid.rows[row];
  if (!r) return true;
  return !r.some((c) => c !== null && c !== undefined && String(c).trim() !== "");
}

/** 整張表是否沒有任何有值的格子 */
export function isGridEmpty(grid: SheetGrid): boolean {
  return grid.rows.every((_, i) => isRowEmpty(grid, i));
}

/** 有值的列數 */
export function countNonEmptyRows(grid: SheetGrid): number {
  return grid.rows.reduce((n, _, i) => (isRowEmpty(grid, i) ? n : n + 1), 0);
}

/**
 * 展開合併儲存格：把合併範圍左上角的值填進範圍內每一格。
 *
 * 為什麼需要？
 *   總表用合併儲存格表達「一個送審類別對應多列候選廠商」。
 *   不展開的話，第 2 列以後的類別 / 日期 / 狀態全是空的。
 */
export function expandMerges(grid: SheetGrid): SheetGrid {
  const rows = grid.rows.map((r) => [...r]);
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  for (const r of rows) while (r.length < width) r.push(null);

  for (const m of grid.merges) {
    const anchor = rows[m.startRow]?.[m.startCol] ?? null;
    if (anchor === null || anchor === undefined) continue;
    for (let r = m.startRow; r <= m.endRow; r++) {
      if (!rows[r]) continue;
      for (let c = m.startCol; c <= m.endCol; c++) {
        while (rows[r].length <= c) rows[r].push(null);
        rows[r][c] = anchor;
      }
    }
  }
  return { ...grid, rows };
}

/**
 * 找出某一欄的「合併群組」。
 *
 * 回傳每個群組的起訖列。沒有被合併涵蓋的列，自成一個單列群組。
 * 送審總表就是靠這個把「一個送審類別 + 多個候選廠商」切出來。
 */
export function columnGroups(
  grid: SheetGrid,
  col: number,
  fromRow: number,
  toRow: number,
): Array<{ start: number; end: number }> {
  const merges = grid.merges
    .filter((m) => m.startCol <= col && col <= m.endCol && m.endRow >= fromRow && m.startRow <= toRow)
    .sort((a, b) => a.startRow - b.startRow);

  const groups: Array<{ start: number; end: number }> = [];
  let row = fromRow;
  while (row <= toRow) {
    const m = merges.find((x) => x.startRow <= row && row <= x.endRow);
    if (m) {
      groups.push({ start: Math.max(m.startRow, fromRow), end: Math.min(m.endRow, toRow) });
      row = m.endRow + 1;
    } else {
      groups.push({ start: row, end: row });
      row += 1;
    }
  }
  return groups;
}

/** 在指定列範圍內尋找含有全部關鍵詞的標題列，回傳列索引 */
export function findHeaderRow(
  grid: SheetGrid,
  keywords: string[],
  searchLimit = 20,
): number | null {
  const limit = Math.min(grid.rows.length, searchLimit);
  for (let r = 0; r < limit; r++) {
    const joined = (grid.rows[r] ?? [])
      .map((c) => (c === null || c === undefined ? "" : String(c)))
      .join("")
      .replace(/\s/g, "");
    if (keywords.every((k) => joined.includes(k))) return r;
  }
  return null;
}

/**
 * 在某一列裡找出符合任一關鍵詞的欄索引。
 *
 * 先找「完全相同」再找「包含」—— 這個順序是必要的：
 * 送審總表同時有「預定送審完成日」和「送審」兩個標題，
 * 若只用包含比對，找「送審」會先命中日期欄，
 * 整張表的狀態就會讀成日期序號。
 */
export function findColumn(grid: SheetGrid, row: number, keywords: string[]): number | null {
  const r = grid.rows[row] ?? [];
  const normalized = r.map((v) =>
    v === null || v === undefined ? null : String(v).replace(/\s/g, ""),
  );

  for (const k of keywords) {
    const exact = normalized.findIndex((s) => s !== null && s === k);
    if (exact !== -1) return exact;
  }
  for (const k of keywords) {
    const partial = normalized.findIndex((s) => s !== null && s.includes(k));
    if (partial !== -1) return partial;
  }
  return null;
}
