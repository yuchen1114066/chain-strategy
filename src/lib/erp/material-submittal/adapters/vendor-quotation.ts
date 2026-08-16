// 廠商報價單 Import Adapter
//
// 一個 adapter 吃多種廠商格式，靠的是「結構偵測」而不是廠商名：
//   - 標題列位置：找含「單位/數量/單價/金額」的那一列
//   - 表頭資訊：標題列以上找「工程名稱 / 日期 / 施工地點 …」標籤右邊的值
//   - 小計 / 稅金 / 總計：標題列以下找這些關鍵詞所在的列
//   - 沒有小計列的格式（有些廠商只給明細）→ 全部自己算，並標記文件未提供
//
// 金額一律重算，文件上的數字只當「對方宣稱值」。

import {
  type SheetGrid,
  cellNumber,
  cellText,
  findColumn,
  findHeaderRow,
  isRowEmpty,
} from "../sheet-grid";
import { excelSerialToDate } from "../excel-date";
import type {
  AmountReconciliation,
  VendorQuotation,
  VendorQuotationLine,
} from "../quotation-types";
import { amountsMatch, columnName, issue, type ValidationIssue } from "../validation";
import { parseTechnicalNote } from "./technical-note";

const HEADER_TOKENS = ["單位", "數量", "單價", "金額"];

const SUBTOTAL_TOKENS = ["小計", "小　計"];
const TAX_TOKENS = ["稅金", "營業稅", "稅額"];
const TOTAL_TOKENS = ["總計", "合計", "總　計"];

export type VendorQuotationParseResult = {
  sheetName: string;
  quotation: VendorQuotation | null;
  issues: ValidationIssue[];
  columnMap: Record<string, number | null>;
  /** 明細區的列範圍（0-based），數量計算佐證解析要用來避開 */
  headerRow: number | null;
  lastDetailRow: number | null;
};

export type VendorQuotationOptions = {
  projectRef?: string | null;
  idPrefix?: string;
  currency?: string;
};

function reconcile(computed: number, declared: number | null | undefined): AmountReconciliation {
  if (declared === null || declared === undefined) {
    return { computed, declared: null, difference: null, matches: false, declaredMissing: true };
  }
  return {
    computed,
    declared,
    difference: Number((computed - declared).toFixed(6)),
    matches: amountsMatch(computed, declared),
    declaredMissing: false,
  };
}

/** 找出標題列上方、某個標籤右側的值（表頭欄位不固定位置，只能就近取） */
function labelledValue(
  grid: SheetGrid,
  limitRow: number,
  labels: string[],
): { value: string | null; row: number; col: number } | null {
  for (let r = 0; r < limitRow; r++) {
    const col = findColumn(grid, r, labels);
    if (col === null) continue;
    // 往右找第一個有值的格子（中間可能是合併儲存格造成的空格）
    for (let c = col + 1; c < col + 8; c++) {
      const v = cellText(grid, r, c);
      if (v) return { value: v, row: r, col: c };
    }
    return { value: null, row: r, col };
  }
  return null;
}

export function parseVendorQuotation(
  grid: SheetGrid,
  options: VendorQuotationOptions = {},
): VendorQuotationParseResult {
  const sheet = grid.name;
  const issues: ValidationIssue[] = [];
  const prefix = options.idPrefix ?? "vq";

  const headerRow = findHeaderRow(grid, HEADER_TOKENS, 20);
  if (headerRow === null) {
    return {
      sheetName: sheet,
      quotation: null,
      issues: [issue("ERROR", "UNKNOWN_SHEET_FORMAT", "找不到報價單明細標題列（單位/數量/單價/金額）", sheet)],
      columnMap: {},
      headerRow: null,
      lastDetailRow: null,
    };
  }

  // --- 明細欄位定位 ---
  const colItemCode = findColumn(grid, headerRow, ["項次", "項 次", "編號", "項目編號"]);
  const colDescription = findColumn(grid, headerRow, ["工作項目", "項目及說明", "品名", "說明"]);
  const colUnit = findColumn(grid, headerRow, ["單位"]);
  const colQty = findColumn(grid, headerRow, ["數量"]);
  const colPrice = findColumn(grid, headerRow, ["單價"]);
  const colAmount = findColumn(grid, headerRow, ["金額"]);
  const colRemark = findColumn(grid, headerRow, ["備註", "編碼"]);

  const columnMap: Record<string, number | null> = {
    項次: colItemCode,
    品項說明: colDescription,
    單位: colUnit,
    數量: colQty,
    單價: colPrice,
    金額: colAmount,
    備註: colRemark,
  };

  // --- 表頭資訊 ---
  const projectName = labelledValue(grid, headerRow, ["工程名稱", "工程名"]);
  const siteLocation = labelledValue(grid, headerRow, ["施工地點", "工地"]);
  const projectCode = labelledValue(grid, headerRow, ["工程編號"]);
  const accountCode = labelledValue(grid, headerRow, ["會計科目"]);

  // 日期：標籤右邊的值可能是序號，要走 excel 日期轉換
  let quoteDate: string | null = null;
  for (let r = 0; r < headerRow; r++) {
    const col = findColumn(grid, r, ["日期"]);
    if (col === null) continue;
    for (let c = col + 1; c < col + 8; c++) {
      const raw = grid.rows[r]?.[c];
      if (raw === null || raw === undefined || raw === "") continue;
      const d = excelSerialToDate(raw);
      if (d.iso) {
        quoteDate = d.iso;
      } else if (d.warning) {
        issues.push(
          issue("WARNING", "INVALID_DATE", `報價日期無法解析：${d.warning}`, sheet, {
            row: r + 1,
            column: columnName(c),
            raw,
          }),
        );
      }
      break;
    }
    if (quoteDate) break;
  }

  // 廠商名 / 文件標題：只在「標題列以上」找抬頭。
  // 有些廠商的報價單第 1 列就是明細標題（沒有抬頭區），
  // 若不設這個界線，就會把「項次」當成廠商名字匯進去。
  const vendorName = headerRow > 0 ? cellText(grid, 0, 0) : null;
  const documentTitle = headerRow > 1 ? cellText(grid, 1, 0) : null;

  if (!vendorName) {
    // 不拿工作表名稱硬當廠商名 —— 那是推測不是資料。
    // 只把它當線索交給人在「對應」步驟決定。
    issues.push(
      issue(
        "INFO",
        "UNKNOWN_SHEET_FORMAT",
        `此報價單沒有抬頭區，無法自動判讀報價廠商，請於對應步驟指定（工作表名稱為「${sheet}」，可作為線索）`,
        sheet,
      ),
    );
  }

  // --- 掃描明細列 ---
  const lines: VendorQuotationLine[] = [];
  let subtotalDeclared: number | null = null;
  let taxDeclared: number | null = null;
  let totalDeclared: number | null = null;
  let lastDetailRow = headerRow;

  for (let r = headerRow + 1; r < grid.rows.length; r++) {
    if (isRowEmpty(grid, r)) continue;

    const descText = colDescription === null ? null : cellText(grid, r, colDescription);
    const amount = colAmount === null ? null : cellNumber(grid, r, colAmount);

    // 小計 / 稅金 / 總計列 —— 這些不是明細
    const rowLabel = descText ?? "";
    const compact = rowLabel.replace(/\s/g, "");
    if (SUBTOTAL_TOKENS.some((t) => compact.includes(t.replace(/\s/g, "")))) {
      subtotalDeclared = amount;
      lastDetailRow = Math.max(lastDetailRow, r);
      continue;
    }
    if (TAX_TOKENS.some((t) => compact.includes(t))) {
      taxDeclared = amount;
      lastDetailRow = Math.max(lastDetailRow, r);
      continue;
    }
    if (TOTAL_TOKENS.some((t) => compact.includes(t.replace(/\s/g, "")))) {
      totalDeclared = amount;
      lastDetailRow = Math.max(lastDetailRow, r);
      continue;
    }

    const itemCode = colItemCode === null ? null : cellText(grid, r, colItemCode);
    const qty = colQty === null ? null : cellNumber(grid, r, colQty);
    const price = colPrice === null ? null : cellNumber(grid, r, colPrice);
    const remark = colRemark === null ? null : cellText(grid, r, colRemark);

    // 明細列至少要有項次或說明
    if (!itemCode && !descText) continue;

    // 分類標題列：有項次 / 說明，但沒有數量也沒有單價
    const isSectionHeader = qty === null && price === null && amount === null;

    const computed = qty !== null && price !== null ? Number((qty * price).toFixed(6)) : null;
    const rec = computed === null ? null : reconcile(computed, amount);

    if (!isSectionHeader) {
      if (qty === null) {
        issues.push(
          issue("WARNING", "MISSING_QUANTITY", `第 ${r + 1} 列「${descText ?? itemCode}」缺少數量`, sheet, {
            row: r + 1,
            column: colQty === null ? null : columnName(colQty),
          }),
        );
      }
      if (price === null) {
        issues.push(
          issue("WARNING", "MISSING_UNIT_PRICE", `第 ${r + 1} 列「${descText ?? itemCode}」缺少單價`, sheet, {
            row: r + 1,
            column: colPrice === null ? null : columnName(colPrice),
          }),
        );
      }
      if (rec && !rec.declaredMissing && !rec.matches) {
        issues.push(
          issue(
            "ERROR",
            "LINE_AMOUNT_MISMATCH",
            `第 ${r + 1} 列金額不符：數量 ${qty} × 單價 ${price} = ${computed}，但文件上為 ${amount}（差 ${rec.difference}）`,
            sheet,
            { row: r + 1, column: colAmount === null ? null : columnName(colAmount), raw: amount },
          ),
        );
      }
    }

    lines.push({
      id: `${prefix}-${sheet}-${r + 1}`,
      quotationId: `${prefix}-${sheet}`,
      itemCode,
      description: descText ?? "",
      unit: colUnit === null ? null : cellText(grid, r, colUnit),
      quantity: qty,
      unitPrice: price,
      lineAmountDeclared: amount,
      lineAmountComputed: computed,
      amountReconciliation: rec,
      isSectionHeader,
      technicalNote: parseTechnicalNote(remark),
      sourceRow: r + 1,
    });
    lastDetailRow = Math.max(lastDetailRow, r);
  }

  // --- 總額重算 ---
  // 只加總「非標題列」，且以系統重算的行金額為準；
  // 行金額算不出來（缺數量或單價）時退而用文件金額，並已在上面出過警告。
  const subtotalComputed = Number(
    lines
      .filter((l) => !l.isSectionHeader)
      .reduce((sum, l) => sum + (l.lineAmountComputed ?? l.lineAmountDeclared ?? 0), 0)
      .toFixed(6),
  );

  const taxRateImplied =
    taxDeclared !== null && subtotalComputed !== 0
      ? Number((taxDeclared / subtotalComputed).toFixed(6))
      : null;

  const totalComputed = Number((subtotalComputed + (taxDeclared ?? 0)).toFixed(6));

  const subtotalReconciliation = reconcile(subtotalComputed, subtotalDeclared);
  const totalReconciliation = reconcile(totalComputed, totalDeclared);

  if (subtotalReconciliation.declaredMissing) {
    issues.push(
      issue("WARNING", "DOCUMENT_TOTAL_MISSING", `報價單未提供小計，系統重算為 ${subtotalComputed}，無法與文件互相驗證`, sheet),
    );
  } else if (!subtotalReconciliation.matches) {
    issues.push(
      issue(
        "ERROR",
        "SUBTOTAL_MISMATCH",
        `小計不符：明細重算 ${subtotalComputed}，文件為 ${subtotalDeclared}（差 ${subtotalReconciliation.difference}）`,
        sheet,
      ),
    );
  }

  if (totalReconciliation.declaredMissing) {
    issues.push(
      issue("WARNING", "DOCUMENT_TOTAL_MISSING", `報價單未提供總計，系統重算為 ${totalComputed}`, sheet),
    );
  } else if (!totalReconciliation.matches) {
    issues.push(
      issue(
        "ERROR",
        "TOTAL_MISMATCH",
        `總計不符：小計 ${subtotalComputed} + 稅 ${taxDeclared ?? 0} = ${totalComputed}，文件為 ${totalDeclared}（差 ${totalReconciliation.difference}）`,
        sheet,
      ),
    );
  }

  const quotation: VendorQuotation = {
    id: `${prefix}-${sheet}`,
    projectRef: options.projectRef ?? null,
    projectNameOnDocument: projectName?.value ?? null,
    vendorName,
    documentTitle,
    quoteDate,
    siteLocation: siteLocation?.value ?? null,
    projectCode: projectCode?.value ?? null,
    accountCode: accountCode?.value ?? null,
    currency: options.currency ?? "TWD",
    subtotalDeclared,
    taxDeclared,
    totalDeclared,
    subtotalComputed,
    totalComputed,
    taxRateImplied,
    subtotalReconciliation,
    totalReconciliation,
    lines,
    sourceSheet: sheet,
  };

  return { sheetName: sheet, quotation, issues, columnMap, headerRow, lastDetailRow };
}
