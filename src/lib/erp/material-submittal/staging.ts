// 匯入流程 Import Pipeline
//
//   上傳 → 偵測工作表 → 分類 → 暫存(staging) → 對應 → 驗證 → 預覽 → 人工確認 → 入庫
//
// 鐵律（規格 K）：解析出來的儲存格「絕對不能」直接寫進正式表。
// 實作上用型別把這件事釘死：
//   - parseWorkbook() 只產出 ImportBatch（狀態 STAGED），沒有任何寫入
//   - commitBatch() 是唯一的入庫入口，且拒絕未經 confirmBatch() 的批次
// 所以就算有人手滑呼叫 commit，沒有人工確認一樣過不了。

import { classifySheet, type SheetClassificationResult } from "./sheet-classifier";
import { parseSubmittalTracker, type SubmittalTrackerParseResult } from "./adapters/submittal-tracker";
import { parseVendorQuotation } from "./adapters/vendor-quotation";
import { parseDrawingTakeoff } from "./adapters/drawing-takeoff";
import type { SheetGrid } from "./sheet-grid";
import type { QuantityTakeoff, VendorQuotation } from "./quotation-types";
import type {
  MaterialSubmittal,
  MaterialSubmittalCandidate,
  MaterialSubmittalRevision,
} from "./types";
import { countBySeverity, issue, type ValidationIssue } from "./validation";

export type BatchStatus = "STAGED" | "CONFIRMED" | "COMMITTED" | "REJECTED";

export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  STAGED: "已暫存待確認",
  CONFIRMED: "已人工確認",
  COMMITTED: "已入庫",
  REJECTED: "已退回",
};

/** 單一工作表的暫存結果 */
export type StagedSheet = {
  sheetName: string;
  classification: SheetClassificationResult;
  /** 送審總表解析結果 */
  submittalData?: {
    submittals: MaterialSubmittal[];
    candidates: MaterialSubmittalCandidate[];
    revisions: MaterialSubmittalRevision[];
    columnMap: Record<string, number | null>;
  };
  /** 報價單解析結果 */
  quotationData?: {
    quotation: VendorQuotation;
    takeoffs: QuantityTakeoff[];
    drawingReferences: string[];
    columnMap: Record<string, number | null>;
  };
  issues: ValidationIssue[];
  /** 這張表產出的可入庫紀錄筆數 */
  recordCount: number;
  /** 是否會實際產生正式資料（空表 / 無結構資料為 false） */
  willImport: boolean;
};

export type ImportBatch = {
  id: string;
  fileName: string;
  /** 匯入者綁定的專案 */
  projectRef: string;
  stagedAt: string;
  status: BatchStatus;
  sheets: StagedSheet[];
  issues: ValidationIssue[];
  confirmedBy?: string | null;
  confirmedAt?: string | null;
  committedAt?: string | null;
};

export type ParseWorkbookOptions = {
  fileName: string;
  projectRef: string;
  batchId?: string;
  stagedAt?: string;
};

/**
 * 解析整本活頁簿到暫存區。純函式：不寫任何儲存體。
 */
export function parseWorkbook(grids: SheetGrid[], options: ParseWorkbookOptions): ImportBatch {
  const sheets: StagedSheet[] = [];
  const batchIssues: ValidationIssue[] = [];

  for (const grid of grids) {
    const classification = classifySheet(grid);

    // --- 空表 / 無結構資料：出警告，且絕不產生正式資料 ---
    if (
      classification.classification === "EMPTY_SHEET" ||
      classification.classification === "NO_STRUCTURED_DATA"
    ) {
      const code = classification.classification;
      const message =
        code === "EMPTY_SHEET"
          ? `工作表「${grid.name}」沒有任何內容，已略過，不會產生任何資料`
          : `工作表「${grid.name}」有零星內容但無法構成結構化紀錄，已略過，不會產生任何資料`;
      const sheetIssue = issue("WARNING", code, message, grid.name);
      sheets.push({
        sheetName: grid.name,
        classification,
        issues: [sheetIssue],
        recordCount: 0,
        willImport: false,
      });
      batchIssues.push(sheetIssue);
      continue;
    }

    if (classification.classification === "UNKNOWN") {
      const sheetIssue = issue(
        "WARNING",
        "UNKNOWN_SHEET_FORMAT",
        `工作表「${grid.name}」格式無法辨識，已略過`,
        grid.name,
      );
      sheets.push({
        sheetName: grid.name,
        classification,
        issues: [sheetIssue],
        recordCount: 0,
        willImport: false,
      });
      batchIssues.push(sheetIssue);
      continue;
    }

    // --- 送審總表 ---
    if (classification.classification === "MATERIAL_SUBMITTAL_TRACKER") {
      const parsed: SubmittalTrackerParseResult = parseSubmittalTracker(grid, {
        projectRef: options.projectRef,
      });
      sheets.push({
        sheetName: grid.name,
        classification,
        submittalData: {
          submittals: parsed.submittals,
          candidates: parsed.candidates,
          revisions: parsed.revisions,
          columnMap: parsed.columnMap,
        },
        issues: parsed.issues,
        recordCount: parsed.submittals.length,
        willImport: parsed.submittals.length > 0,
      });
      batchIssues.push(...parsed.issues);
      continue;
    }

    // --- 報價單（含右側數量佐證） ---
    const quoted = parseVendorQuotation(grid, { projectRef: options.projectRef });
    const allIssues = [...quoted.issues];

    let takeoffs: QuantityTakeoff[] = [];
    let drawingReferences: string[] = [];

    if (quoted.quotation) {
      // 明細最右欄 = 備註欄或金額欄，右側區域從它之後開始
      const detailCols = Object.values(quoted.columnMap).filter(
        (v): v is number => v !== null && v !== undefined,
      );
      const detailLastCol = detailCols.length ? Math.max(...detailCols) : 0;

      const tk = parseDrawingTakeoff(grid, {
        detailLastCol,
        quotation: quoted.quotation,
      });
      takeoffs = tk.takeoffs;
      drawingReferences = tk.drawingReferences;
      allIssues.push(...tk.issues);
    }

    sheets.push({
      sheetName: grid.name,
      classification,
      quotationData: quoted.quotation
        ? {
            quotation: quoted.quotation,
            takeoffs,
            drawingReferences,
            columnMap: quoted.columnMap,
          }
        : undefined,
      issues: allIssues,
      recordCount: quoted.quotation ? quoted.quotation.lines.filter((l) => !l.isSectionHeader).length : 0,
      willImport: Boolean(quoted.quotation),
    });
    batchIssues.push(...allIssues);
  }

  return {
    id: options.batchId ?? `batch-${options.fileName}`,
    fileName: options.fileName,
    projectRef: options.projectRef,
    stagedAt: options.stagedAt ?? new Date().toISOString(),
    status: "STAGED",
    sheets,
    issues: batchIssues,
    confirmedBy: null,
    confirmedAt: null,
    committedAt: null,
  };
}

/** 預覽摘要 — UAT 與 UI 都讀這個，不各自統計 */
export type BatchPreview = {
  batchId: string;
  fileName: string;
  projectRef: string;
  status: BatchStatus;
  sheetSummaries: Array<{
    sheetName: string;
    classificationLabel: string;
    classification: SheetClassificationResult["classification"];
    recordCount: number;
    willImport: boolean;
    errors: number;
    warnings: number;
  }>;
  totals: {
    submittals: number;
    candidates: number;
    quotations: number;
    quotationLines: number;
    takeoffs: number;
    skippedSheets: number;
  };
  severity: Record<"ERROR" | "WARNING" | "INFO", number>;
  /** 有 ERROR 就不建議入庫 */
  blockingErrors: ValidationIssue[];
};

export function buildPreview(batch: ImportBatch): BatchPreview {
  const severity = countBySeverity(batch.issues);
  const totals = {
    submittals: 0,
    candidates: 0,
    quotations: 0,
    quotationLines: 0,
    takeoffs: 0,
    skippedSheets: 0,
  };

  const sheetSummaries = batch.sheets.map((s) => {
    const sev = countBySeverity(s.issues);
    if (s.submittalData) {
      totals.submittals += s.submittalData.submittals.length;
      totals.candidates += s.submittalData.candidates.length;
    }
    if (s.quotationData) {
      totals.quotations += 1;
      totals.quotationLines += s.quotationData.quotation.lines.filter((l) => !l.isSectionHeader).length;
      totals.takeoffs += s.quotationData.takeoffs.length;
    }
    if (!s.willImport) totals.skippedSheets += 1;

    return {
      sheetName: s.sheetName,
      classificationLabel: classificationLabel(s.classification.classification),
      classification: s.classification.classification,
      recordCount: s.recordCount,
      willImport: s.willImport,
      errors: sev.ERROR,
      warnings: sev.WARNING,
    };
  });

  return {
    batchId: batch.id,
    fileName: batch.fileName,
    projectRef: batch.projectRef,
    status: batch.status,
    sheetSummaries,
    totals,
    severity,
    blockingErrors: batch.issues.filter((i) => i.severity === "ERROR"),
  };
}

function classificationLabel(c: SheetClassificationResult["classification"]): string {
  const map: Record<SheetClassificationResult["classification"], string> = {
    MATERIAL_SUBMITTAL_TRACKER: "材料送審總表",
    VENDOR_QUOTATION: "廠商報價單",
    EMPTY_SHEET: "空白工作表",
    NO_STRUCTURED_DATA: "無結構化資料",
    UNKNOWN: "未辨識格式",
  };
  return map[c];
}

export class ImportConfirmationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportConfirmationError";
  }
}

/**
 * 人工確認。
 * 有 ERROR 時預設擋下 —— 除非呼叫端明示 acceptErrors（並留下是誰認的）。
 */
export function confirmBatch(
  batch: ImportBatch,
  options: { confirmedBy: string; acceptErrors?: boolean; now?: string },
): ImportBatch {
  if (batch.status === "COMMITTED") {
    throw new ImportConfirmationError("此批次已入庫，不能重複確認");
  }
  if (!options.confirmedBy?.trim()) {
    throw new ImportConfirmationError("必須指定確認人");
  }
  const errors = batch.issues.filter((i) => i.severity === "ERROR");
  if (errors.length > 0 && !options.acceptErrors) {
    throw new ImportConfirmationError(
      `尚有 ${errors.length} 項驗證錯誤未處理，不可確認匯入（如確定要接受，需明示 acceptErrors）`,
    );
  }
  return {
    ...batch,
    status: "CONFIRMED",
    confirmedBy: options.confirmedBy,
    confirmedAt: options.now ?? new Date().toISOString(),
  };
}

export type CommitResult = {
  batch: ImportBatch;
  submittals: MaterialSubmittal[];
  candidates: MaterialSubmittalCandidate[];
  revisions: MaterialSubmittalRevision[];
  quotations: VendorQuotation[];
  takeoffs: QuantityTakeoff[];
};

/**
 * 入庫 —— 唯一會產出正式資料的函式。
 *
 * 這裡只負責「把暫存資料整理成待寫入的集合」並把批次標記為 COMMITTED；
 * 實際持久化交給呼叫端（IndexedDB / PostgreSQL），
 * 這樣核心邏輯保持純函式、可測試。
 */
export function commitBatch(batch: ImportBatch, options?: { now?: string }): CommitResult {
  if (batch.status !== "CONFIRMED") {
    throw new ImportConfirmationError(
      `批次狀態為「${BATCH_STATUS_LABEL[batch.status]}」，必須先經人工確認才能入庫`,
    );
  }

  const submittals: MaterialSubmittal[] = [];
  const candidates: MaterialSubmittalCandidate[] = [];
  const revisions: MaterialSubmittalRevision[] = [];
  const quotations: VendorQuotation[] = [];
  const takeoffs: QuantityTakeoff[] = [];

  for (const s of batch.sheets) {
    if (!s.willImport) continue; // 空表 / 無結構資料一律不產生正式資料
    if (s.submittalData) {
      submittals.push(...s.submittalData.submittals);
      candidates.push(...s.submittalData.candidates);
      revisions.push(...s.submittalData.revisions);
    }
    if (s.quotationData) {
      quotations.push(s.quotationData.quotation);
      takeoffs.push(...s.quotationData.takeoffs);
    }
  }

  return {
    batch: { ...batch, status: "COMMITTED", committedAt: options?.now ?? new Date().toISOString() },
    submittals,
    candidates,
    revisions,
    quotations,
    takeoffs,
  };
}
