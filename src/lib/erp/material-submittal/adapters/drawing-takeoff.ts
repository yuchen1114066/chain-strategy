// 數量計算佐證 Quantity Takeoff / Drawing Evidence — Import Adapter
//
// 規格 E 的重點：報價單右側那張「各樓層數量表」不是報價資料。
// 它是數量的來源憑證 —— 某盞燈報 127 盞，是因為 B1F 101 + 2F 24 + RF 2。
// 把它當報價明細匯入，會憑空多出一堆不存在的報價行；
// 把它丟掉，數量爭議時就沒有圖說可查。所以獨立成證據鏈：
//
//   報價行 → 數量來源 → 圖號 → 樓層 → 實測數量
//
// 偵測方式一樣不看廠商名，只看版面：
//   1. 明細欄位右側的區域，找「樓層標題列」（含兩個以上樓層代碼）
//   2. 樓層標題列左邊那格 = 圖號
//   3. 標題列下方連續有值的列 = 各品項的樓層數量
//   4. 沒有樓層標題的小區塊（只有一欄數量）→ 往上找最近的純文字列當圖號

import { type SheetGrid, cellNumber, cellText, isRowEmpty } from "../sheet-grid";
import type { QuantityTakeoff, VendorQuotation, VendorQuotationLine } from "../quotation-types";
import { amountsMatch, issue, type ValidationIssue } from "../validation";

/** 樓層代碼：B1F / 1F / 12F / RF / PH / R */
const FLOOR_RE = /^(B\d{1,2}F|\d{1,2}F|RF|PH|R)$/i;
/** 合計欄 */
const TOTAL_RE = /^(TOTAL|總計|合計|小計)$/i;

export type DrawingTakeoffParseResult = {
  sheetName: string;
  takeoffs: QuantityTakeoff[];
  issues: ValidationIssue[];
  /** 偵測到的圖號清單，預覽用 */
  drawingReferences: string[];
};

export type DrawingTakeoffOptions = {
  /** 報價明細最右邊的欄索引；右側區域從它之後開始 */
  detailLastCol: number;
  quotation: VendorQuotation | null;
  idPrefix?: string;
};

function isFloorLabel(v: string | null): boolean {
  return v !== null && FLOOR_RE.test(v.replace(/\s/g, ""));
}

function isTotalLabel(v: string | null): boolean {
  return v !== null && TOTAL_RE.test(v.replace(/\s/g, ""));
}

/** 該列在右側區域是否只有文字、沒有任何數字（＝標籤列，不是資料列） */
function isLabelOnlyRow(grid: SheetGrid, row: number, fromCol: number, toCol: number): boolean {
  let hasText = false;
  for (let c = fromCol; c <= toCol; c++) {
    if (cellNumber(grid, row, c) !== null) return false;
    if (cellText(grid, row, c)) hasText = true;
  }
  return hasText;
}

export function parseDrawingTakeoff(
  grid: SheetGrid,
  options: DrawingTakeoffOptions,
): DrawingTakeoffParseResult {
  const sheet = grid.name;
  const issues: ValidationIssue[] = [];
  const prefix = options.idPrefix ?? "tk";
  const takeoffs: QuantityTakeoff[] = [];

  const width = grid.rows.reduce((w, r) => Math.max(w, r.length), 0);
  const startCol = options.detailLastCol + 1;
  const endCol = width - 1;

  if (startCol > endCol) {
    return { sheetName: sheet, takeoffs: [], issues, drawingReferences: [] };
  }

  // --- 1. 找樓層標題列 ---
  type FloorBlock = {
    headerRow: number;
    floorCols: Array<{ col: number; label: string }>;
    totalCol: number | null;
    drawingRefCol: number;
    typeCol: number;
    drawingRef: string | null;
  };

  const floorBlocks: FloorBlock[] = [];
  for (let r = 0; r < grid.rows.length; r++) {
    const floorCols: Array<{ col: number; label: string }> = [];
    let totalCol: number | null = null;
    for (let c = startCol; c <= endCol; c++) {
      const v = cellText(grid, r, c);
      if (isFloorLabel(v)) floorCols.push({ col: c, label: v!.replace(/\s/g, "") });
      else if (isTotalLabel(v) && floorCols.length > 0 && totalCol === null) totalCol = c;
    }
    if (floorCols.length >= 2) {
      const firstFloorCol = floorCols[0].col;
      const drawingRefCol = firstFloorCol - 1;
      floorBlocks.push({
        headerRow: r,
        floorCols,
        totalCol,
        drawingRefCol,
        typeCol: drawingRefCol - 1,
        drawingRef: cellText(grid, r, drawingRefCol),
      });
    }
  }

  const consumedRows = new Set<number>();
  const drawingReferences: string[] = [];

  // --- 2. 各樓層區塊的資料列 ---
  for (const block of floorBlocks) {
    consumedRows.add(block.headerRow);
    if (block.drawingRef) drawingReferences.push(block.drawingRef);
    else {
      issues.push(
        issue("WARNING", "MISSING_DRAWING_REFERENCE", `第 ${block.headerRow + 1} 列的樓層數量表沒有標示圖號，數量無法回溯圖說`, sheet, {
          row: block.headerRow + 1,
        }),
      );
    }

    for (let r = block.headerRow + 1; r < grid.rows.length; r++) {
      // 右側區域整段空白就結束這個區塊
      const anyValue =
        cellText(grid, r, block.typeCol) ||
        cellText(grid, r, block.drawingRefCol) ||
        block.floorCols.some((f) => cellNumber(grid, r, f.col) !== null);
      if (!anyValue) {
        if (isRowEmpty(grid, r)) break;
        continue;
      }

      const floors = block.floorCols
        .map((f) => ({ floor: f.label, quantity: cellNumber(grid, r, f.col) }))
        .filter((f): f is { floor: string; quantity: number } => f.quantity !== null);

      if (floors.length === 0) continue;

      const measuredTotal = floors.reduce((s, f) => s + f.quantity, 0);
      const declaredTotal = block.totalCol === null ? null : cellNumber(grid, r, block.totalCol);

      takeoffs.push(
        buildTakeoff({
          prefix,
          sheet,
          row: r,
          quotationId: options.quotation?.id ?? "",
          drawingRef: block.drawingRef,
          fixtureType: cellText(grid, r, block.typeCol),
          specDescription: cellText(grid, r, block.drawingRefCol),
          floors,
          measuredTotal,
          declaredTotal,
        }),
      );
      consumedRows.add(r);
    }
  }

  // --- 3. 沒有樓層標題的小區塊 ---
  // 版面上會出現「只有圖號 + 單欄數量」的補充區塊。
  // 判準：右側區域有文字也有數字，但這一列不屬於任何樓層區塊。
  const firstFloorBlock = floorBlocks[0];
  const typeCol = firstFloorBlock?.typeCol ?? startCol;
  const specCol = firstFloorBlock?.drawingRefCol ?? startCol + 1;

  for (let r = 0; r < grid.rows.length; r++) {
    if (consumedRows.has(r)) continue;

    const fixtureType = cellText(grid, r, typeCol);
    const spec = cellText(grid, r, specCol);
    if (!fixtureType && !spec) continue;

    // 收集這一列右側區域的所有數字
    const numbers: Array<{ col: number; value: number }> = [];
    for (let c = specCol + 1; c <= endCol; c++) {
      const n = cellNumber(grid, r, c);
      if (n !== null) numbers.push({ col: c, value: n });
    }
    if (numbers.length === 0) continue;

    // 往上找最近的「純文字列」當圖號。
    // 判斷必須看整個右側區域：若只看圖號那一欄，
    // 上一列的「規格說明」也會被誤認成圖號（那一列其實帶著數量）。
    let drawingRef: string | null = null;
    for (let up = r - 1; up >= 0 && up >= r - 12; up--) {
      if (isLabelOnlyRow(grid, up, specCol, endCol)) {
        drawingRef = cellText(grid, up, specCol);
        break;
      }
    }

    if (drawingRef) {
      if (!drawingReferences.includes(drawingRef)) drawingReferences.push(drawingRef);
    } else {
      issues.push(
        issue("WARNING", "MISSING_DRAWING_REFERENCE", `第 ${r + 1} 列的數量佐證找不到對應圖號`, sheet, { row: r + 1 }),
      );
    }

    // 單欄數量：沒有樓層維度，樓層標記為未指定
    const measuredTotal = numbers.reduce((s, n) => s + n.value, 0);
    takeoffs.push(
      buildTakeoff({
        prefix,
        sheet,
        row: r,
        quotationId: options.quotation?.id ?? "",
        drawingRef,
        fixtureType,
        specDescription: spec,
        floors: numbers.map((n) => ({ floor: "未標示樓層", quantity: n.value })),
        measuredTotal,
        declaredTotal: null,
      }),
    );
    consumedRows.add(r);
  }

  // --- 4. 比對表上 TOTAL ---
  for (const t of takeoffs) {
    if (!t.totalReconciliation.declaredMissing && !t.totalReconciliation.matches) {
      issues.push(
        issue(
          "ERROR",
          "TAKEOFF_TOTAL_MISMATCH",
          `第 ${t.sourceRow} 列「${t.fixtureType ?? t.specDescription ?? ""}」樓層加總 ${t.measuredTotal} 與表上合計 ${t.declaredTotal} 不符`,
          sheet,
          { row: t.sourceRow },
        ),
      );
    }
  }

  // --- 5. 掛回報價行 ---
  if (options.quotation) {
    linkTakeoffsToQuotationLines(takeoffs, options.quotation.lines, sheet, issues);
  }

  return { sheetName: sheet, takeoffs, issues, drawingReferences };
}

function buildTakeoff(args: {
  prefix: string;
  sheet: string;
  row: number;
  quotationId: string;
  drawingRef: string | null;
  fixtureType: string | null;
  specDescription: string | null;
  floors: Array<{ floor: string; quantity: number }>;
  measuredTotal: number;
  declaredTotal: number | null;
}): QuantityTakeoff {
  const { measuredTotal, declaredTotal } = args;
  return {
    id: `${args.prefix}-${args.sheet}-${args.row + 1}`,
    quotationId: args.quotationId,
    quotationLineId: null,
    drawingReference: args.drawingRef,
    fixtureType: args.fixtureType,
    specDescription: args.specDescription,
    floors: args.floors,
    measuredTotal,
    declaredTotal,
    totalReconciliation:
      declaredTotal === null
        ? { computed: measuredTotal, declared: null, difference: null, matches: false, declaredMissing: true }
        : {
            computed: measuredTotal,
            declared: declaredTotal,
            difference: measuredTotal - declaredTotal,
            matches: amountsMatch(measuredTotal, declaredTotal),
            declaredMissing: false,
          },
    quotationReconciliation: null,
    sourceRow: args.row + 1,
  };
}

/**
 * 把數量佐證掛回報價明細行。
 *
 * 兩段式配對，避免「數量剛好相同」造成張冠李戴：
 *   第一輪 — 品項關鍵詞命中且數量相同（最可信）
 *   第二輪 — 僅數量相同，且該報價行還沒被認領
 * 兩輪都配不到就出警告，不硬湊。
 */
function linkTakeoffsToQuotationLines(
  takeoffs: QuantityTakeoff[],
  lines: VendorQuotationLine[],
  sheet: string,
  issues: ValidationIssue[],
): void {
  const detailLines = lines.filter((l) => !l.isSectionHeader && l.quantity !== null);
  const claimed = new Set<string>();

  const normalize = (s: string | null | undefined) => (s ?? "").replace(/\s|\r|\n/g, "");

  // 第一輪：關鍵詞 + 數量
  for (const t of takeoffs) {
    const key = normalize(t.fixtureType);
    if (!key) continue;
    const matches = detailLines.filter(
      (l) => !claimed.has(l.id) && normalize(l.description).includes(key) && l.quantity === t.measuredTotal,
    );
    if (matches.length === 1) {
      t.quotationLineId = matches[0].id;
      claimed.add(matches[0].id);
    }
  }

  // 第二輪：只靠數量，且對象未被認領
  for (const t of takeoffs) {
    if (t.quotationLineId) continue;
    const matches = detailLines.filter((l) => !claimed.has(l.id) && l.quantity === t.measuredTotal);
    if (matches.length === 1) {
      t.quotationLineId = matches[0].id;
      claimed.add(matches[0].id);
    }
  }

  // 收尾：配對結果與警告
  for (const t of takeoffs) {
    if (!t.quotationLineId) {
      issues.push(
        issue(
          "WARNING",
          "TAKEOFF_UNMATCHED_LINE",
          `第 ${t.sourceRow} 列數量佐證（${t.fixtureType ?? t.specDescription ?? ""}，合計 ${t.measuredTotal}）找不到對應的報價明細行`,
          sheet,
          { row: t.sourceRow },
        ),
      );
      continue;
    }
    const line = detailLines.find((l) => l.id === t.quotationLineId);
    if (!line || line.quantity === null || line.quantity === undefined) continue;
    const lineQty = line.quantity;
    const matches = lineQty === t.measuredTotal;
    t.quotationReconciliation = {
      computed: t.measuredTotal,
      declared: lineQty,
      difference: t.measuredTotal - lineQty,
      matches,
      declaredMissing: false,
    };
    if (!matches) {
      issues.push(
        issue(
          "ERROR",
          "TAKEOFF_QUOTATION_MISMATCH",
          `第 ${t.sourceRow} 列圖說數量 ${t.measuredTotal} 與報價行「${line.description.replace(/\s+/g, " ").slice(0, 24)}」的數量 ${line.quantity} 不符`,
          sheet,
          { row: t.sourceRow },
        ),
      );
    }
  }
}
