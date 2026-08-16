// 材料送審總表 Import Adapter
//
// 來源版面（欄位由標題列動態定位，不寫死欄位順序）：
//   預定送審完成日 | 資料取得日期 | (送審類別) | 送審 | 廠商 | 廠牌 | 材料 | 經銷商
//
// 版面關鍵：一個送審類別佔用連續多列，前四欄用合併儲存格串起來，
// 後面幾欄則是逐列不同的候選廠商。所以：
//   合併群組 → 一張送審單
//   群組內每一列 → 一筆候選廠商
//
// 送審類別那一欄的標題是空白的（人看得懂，程式看不懂），
// 所以用「狀態欄左邊那一欄」來定位，而不是靠標題文字。

import {
  type SheetGrid,
  cell,
  cellText,
  columnGroups,
  findColumn,
  findHeaderRow,
} from "../sheet-grid";
import { excelSerialToDate } from "../excel-date";
import { normalizePlaceholder, parsePartyName, parseSubmittalStatus } from "../status-parser";
import type {
  MaterialSubmittal,
  MaterialSubmittalCandidate,
  MaterialSubmittalRevision,
} from "../types";
import { columnName, issue, type ValidationIssue } from "../validation";

export type SubmittalTrackerParseResult = {
  sheetName: string;
  submittals: MaterialSubmittal[];
  candidates: MaterialSubmittalCandidate[];
  revisions: MaterialSubmittalRevision[];
  issues: ValidationIssue[];
  /** 欄位定位結果，供預覽畫面顯示「系統認為哪一欄是什麼」 */
  columnMap: Record<string, number | null>;
};

const HEADER_TOKENS = ["送審", "廠商", "廠牌", "材料"];

export type SubmittalTrackerOptions = {
  /** 專案代碼 — 由匯入者指定；試算表上沒有這個資訊 */
  projectRef: string;
  /** id 產生器，預設用列號組出穩定 id（測試才不會每次都變） */
  idPrefix?: string;
};

export function parseSubmittalTracker(
  grid: SheetGrid,
  options: SubmittalTrackerOptions,
): SubmittalTrackerParseResult {
  const sheet = grid.name;
  const issues: ValidationIssue[] = [];
  const prefix = options.idPrefix ?? "ms";

  const headerRow = findHeaderRow(grid, HEADER_TOKENS, 10);
  if (headerRow === null) {
    return {
      sheetName: sheet,
      submittals: [],
      candidates: [],
      revisions: [],
      issues: [
        issue("ERROR", "UNKNOWN_SHEET_FORMAT", "找不到送審總表的標題列，無法解析", sheet),
      ],
      columnMap: {},
    };
  }

  // --- 欄位定位 ---
  const colPlanned = findColumn(grid, headerRow, ["預定送審完成日", "預定送審", "預定完成"]);
  const colInfo = findColumn(grid, headerRow, ["資料取得日期", "資料取得"]);
  const colStatus = findColumn(grid, headerRow, ["送審"]);
  const colManufacturer = findColumn(grid, headerRow, ["廠商"]);
  const colBrand = findColumn(grid, headerRow, ["廠牌"]);
  const colMaterial = findColumn(grid, headerRow, ["材料"]);
  const colDistributor = findColumn(grid, headerRow, ["經銷商"]);

  // 送審類別欄沒有標題文字 —— 取狀態欄左邊那一欄
  const colCategory = colStatus !== null && colStatus > 0 ? colStatus - 1 : null;

  const columnMap: Record<string, number | null> = {
    預定送審完成日: colPlanned,
    資料取得日期: colInfo,
    送審類別: colCategory,
    送審狀態: colStatus,
    廠商: colManufacturer,
    廠牌: colBrand,
    材料: colMaterial,
    經銷商: colDistributor,
  };

  if (colStatus === null) {
    issues.push(issue("ERROR", "UNKNOWN_SHEET_FORMAT", "找不到「送審」狀態欄", sheet));
    return { sheetName: sheet, submittals: [], candidates: [], revisions: [], issues, columnMap };
  }

  // --- 以「預定送審完成日」欄的合併群組切分送審單 ---
  // 選這一欄的理由：它是每個群組都一定會合併的欄位。
  const groupCol = colPlanned ?? colCategory ?? 0;
  const firstDataRow = headerRow + 1;
  const lastRow = grid.rows.length - 1;

  const submittals: MaterialSubmittal[] = [];
  const candidates: MaterialSubmittalCandidate[] = [];
  const revisions: MaterialSubmittalRevision[] = [];

  const groups = columnGroups(grid, groupCol, firstDataRow, lastRow);

  for (const group of groups) {
    // 群組的表頭資訊一律取自群組第一列（合併儲存格的錨點格）
    const anchor = group.start;

    const categoryRaw = colCategory === null ? null : cellText(grid, anchor, colCategory);
    const statusRaw = cellText(grid, anchor, colStatus);

    // 整個群組都沒有類別也沒有狀態 → 是版面留白，不是資料
    if (!categoryRaw && !statusRaw) continue;

    const submittalId = `${prefix}-${sheet}-${anchor + 1}`;

    // --- 日期 ---
    const plannedCell = colPlanned === null ? null : cell(grid, anchor, colPlanned);
    const planned = excelSerialToDate(plannedCell);
    if (planned.warning) {
      issues.push(
        issue("WARNING", "INVALID_DATE", `預定送審完成日：${planned.warning}`, sheet, {
          row: anchor + 1,
          column: colPlanned === null ? null : columnName(colPlanned),
          raw: plannedCell,
        }),
      );
    }
    if (!planned.iso) {
      issues.push(
        issue("WARNING", "MISSING_PLANNED_DATE", `「${categoryRaw ?? "(未命名類別)"}」缺少預定送審完成日，無法做逾期控管`, sheet, {
          row: anchor + 1,
          column: colPlanned === null ? null : columnName(colPlanned),
        }),
      );
    }

    const infoCell = colInfo === null ? null : cell(grid, anchor, colInfo);
    const info = excelSerialToDate(infoCell);
    if (!info.iso) {
      issues.push(
        issue("INFO", "MISSING_INFO_DATE", `「${categoryRaw ?? "(未命名類別)"}」尚無資料取得日期`, sheet, {
          row: anchor + 1,
          column: colInfo === null ? null : columnName(colInfo),
        }),
      );
    }

    // --- 狀態 / 版次 ---
    const parsed = parseSubmittalStatus(statusRaw);
    if (parsed.confidence === "unknown" && statusRaw) {
      issues.push(
        issue("WARNING", "UNPARSED_STATUS", `無法解析送審狀態「${statusRaw}」，已暫置為「未開始」待人工判讀`, sheet, {
          row: anchor + 1,
          column: columnName(colStatus),
          raw: statusRaw,
        }),
      );
    }
    if (parsed.confidence === "compound") {
      issues.push(
        issue(
          "WARNING",
          "COMPOUND_STATUS_NEEDS_REVIEW",
          `「${statusRaw}」同時含已核可版次（${parsed.approvedRevision}）與在途版次（${parsed.pendingRevision}），已拆為兩筆版次紀錄，請人工確認`,
          sheet,
          { row: anchor + 1, column: columnName(colStatus), raw: statusRaw },
        ),
      );
    }
    // 來源資料有未閉合的引號 / 括號，代表這格是人工急就章寫的，值得提醒
    if (statusRaw && isMalformed(statusRaw)) {
      issues.push(
        issue("INFO", "MALFORMED_NOTE", `送審狀態欄含未閉合的括號或引號：「${statusRaw.replace(/\s+/g, " ")}」`, sheet, {
          row: anchor + 1,
          column: columnName(colStatus),
          raw: statusRaw,
        }),
      );
    }

    const submittal: MaterialSubmittal = {
      id: submittalId,
      projectRef: options.projectRef,
      wbsCode: null,
      workPackageCode: null,
      materialCategory: categoryRaw ?? "(未命名類別)",
      plannedSubmissionDate: planned.iso,
      informationObtainedDate: info.iso,
      actualSubmissionDate: null,
      status: parsed.status,
      currentRevision: parsed.revision ?? null,
      approvedRevision: parsed.approvedRevision ?? null,
      pendingRevision: parsed.pendingRevision ?? null,
      responsibleUserRef: null,
      technicalSpecification: null,
      requiredDocumentKinds: [],
      reviewResult: null,
      approvalDate: null,
      rawStatusText: statusRaw,
      notes: parsed.note,
      sourceRowRange: { start: group.start + 1, end: group.end + 1 },
    };
    submittals.push(submittal);

    // --- 版次歷程 ---
    if (parsed.approvedRevision) {
      revisions.push({
        id: `${submittalId}-rev-${parsed.approvedRevision}`,
        submittalId,
        revisionCode: parsed.approvedRevision,
        status: "APPROVED",
        remarks: parsed.note ?? null,
      });
    }
    if (parsed.pendingRevision && parsed.pendingRevision !== parsed.approvedRevision) {
      revisions.push({
        id: `${submittalId}-rev-${parsed.pendingRevision}`,
        submittalId,
        revisionCode: parsed.pendingRevision,
        status: "UNDER_REVIEW",
        remarks: parsed.note ?? null,
      });
    }
    if (!parsed.approvedRevision && !parsed.pendingRevision && parsed.revision) {
      revisions.push({
        id: `${submittalId}-rev-${parsed.revision}`,
        submittalId,
        revisionCode: parsed.revision,
        status: parsed.status,
        remarks: parsed.note ?? null,
      });
    }

    // --- 候選廠商（群組內逐列） ---
    let groupCandidateCount = 0;
    let provisionalCount = 0;

    for (let r = group.start; r <= group.end; r++) {
      const manufacturerRaw = colManufacturer === null ? null : cellText(grid, r, colManufacturer);
      const brandRaw = colBrand === null ? null : cellText(grid, r, colBrand);
      const materialRaw = colMaterial === null ? null : cellText(grid, r, colMaterial);
      const distributorRaw = colDistributor === null ? null : cellText(grid, r, colDistributor);

      // 這一列完全沒有候選資訊 → 略過（合併群組的留白列）
      if (!manufacturerRaw && !brandRaw && !materialRaw && !distributorRaw) continue;

      const manufacturer = parsePartyName(manufacturerRaw);
      const brand = parsePartyName(brandRaw);
      const distributorText = normalizePlaceholder(distributorRaw);
      const distributor = parsePartyName(distributorText);

      if (distributorRaw && !distributorText) {
        issues.push(
          issue("INFO", "DISTRIBUTOR_PLACEHOLDER", `經銷商欄的「${distributorRaw}」為佔位符，已正規化為空值（不會建立廠商資料）`, sheet, {
            row: r + 1,
            column: colDistributor === null ? null : columnName(colDistributor),
            raw: distributorRaw,
          }),
        );
      }

      if (!manufacturer && brand) {
        issues.push(
          issue("WARNING", "MISSING_MANUFACTURER", `第 ${r + 1} 列有廠牌「${brand.name}」但沒有對應廠商`, sheet, {
            row: r + 1,
            column: colManufacturer === null ? null : columnName(colManufacturer),
          }),
        );
      }

      const isProvisional = Boolean(manufacturer?.isProvisional || brand?.isProvisional);
      if (isProvisional) provisionalCount += 1;

      candidates.push({
        id: `${submittalId}-c${r + 1}`,
        submittalId,
        manufacturerName: manufacturer?.name ?? null,
        brandName: brand?.name ?? null,
        distributorName: distributor?.name ?? null,
        materialDescription: materialRaw,
        isProvisional,
        isSelected: false, // 匯入不做選商決定
        sourceRow: r + 1,
      });
      groupCandidateCount += 1;
    }

    if (groupCandidateCount === 0) {
      issues.push(
        issue("WARNING", "NO_CANDIDATE", `「${submittal.materialCategory}」尚未列出任何候選廠商`, sheet, {
          row: anchor + 1,
        }),
      );
    } else if (provisionalCount === groupCandidateCount) {
      issues.push(
        issue(
          "WARNING",
          "PROVISIONAL_CANDIDATE_ONLY",
          `「${submittal.materialCategory}」的 ${groupCandidateCount} 家候選廠商全為暫定，尚未確認`,
          sheet,
          { row: anchor + 1 },
        ),
      );
    }
  }

  return { sheetName: sheet, submittals, candidates, revisions, issues, columnMap };
}

/** 括號 / 引號是否成對 */
function isMalformed(text: string): boolean {
  const pairs: Array<[string, string]> = [
    ["(", ")"],
    ["（", "）"],
    ["“", "”"],
  ];
  for (const [open, close] of pairs) {
    const o = text.split(open).length - 1;
    const c = text.split(close).length - 1;
    if (o !== c) return true;
  }
  // 直式雙引號需成雙
  const straight = text.split('"').length - 1;
  if (straight % 2 !== 0) return true;
  return false;
}
