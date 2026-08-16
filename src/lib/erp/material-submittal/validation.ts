// 匯入驗證訊息
//
// 設計原則：驗證器不做決定，只把事實講清楚。
//   ERROR   — 資料不可信，不建議入庫（例：金額對不上）
//   WARNING — 可以入庫，但人要知道（例：只有暫定廠商）
//   INFO    — 純說明（例：這張表是空的，已略過）
//
// 每一則訊息都要能指回原始儲存格，否則使用者無從查證。

export type IssueSeverity = "ERROR" | "WARNING" | "INFO";

export type ValidationIssueCode =
  // 工作表層級
  | "EMPTY_SHEET"
  | "NO_STRUCTURED_DATA"
  | "UNKNOWN_SHEET_FORMAT"
  // 送審總表
  | "UNPARSED_STATUS"
  | "COMPOUND_STATUS_NEEDS_REVIEW"
  | "MISSING_PLANNED_DATE"
  | "MISSING_INFO_DATE"
  | "MISSING_MANUFACTURER"
  | "PROVISIONAL_CANDIDATE_ONLY"
  | "NO_CANDIDATE"
  | "DISTRIBUTOR_PLACEHOLDER"
  | "MALFORMED_NOTE"
  | "INVALID_DATE"
  // 報價單
  | "LINE_AMOUNT_MISMATCH"
  | "SUBTOTAL_MISMATCH"
  | "TOTAL_MISMATCH"
  | "DOCUMENT_TOTAL_MISSING"
  | "MISSING_UNIT_PRICE"
  | "MISSING_QUANTITY"
  // 數量計算佐證
  | "TAKEOFF_TOTAL_MISMATCH"
  | "TAKEOFF_QUOTATION_MISMATCH"
  | "TAKEOFF_UNMATCHED_LINE"
  | "MISSING_DRAWING_REFERENCE";

export type ValidationIssue = {
  severity: IssueSeverity;
  code: ValidationIssueCode;
  /** 繁體中文訊息 */
  message: string;
  sheet: string;
  /** 1-based，對應 Excel 上看到的列號 */
  row?: number | null;
  /** Excel 欄名（A/B/C…） */
  column?: string | null;
  /** 相關原始值，方便使用者比對 */
  raw?: unknown;
};

export function issue(
  severity: IssueSeverity,
  code: ValidationIssueCode,
  message: string,
  sheet: string,
  extra?: { row?: number | null; column?: string | null; raw?: unknown },
): ValidationIssue {
  return {
    severity,
    code,
    message,
    sheet,
    row: extra?.row ?? null,
    column: extra?.column ?? null,
    raw: extra?.raw,
  };
}

/** 0 → A、25 → Z、26 → AA（跟 Excel 欄名一致，錯誤訊息才對得上） */
export function columnName(index: number): string {
  let n = index;
  let s = "";
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

export function countBySeverity(issues: ValidationIssue[]): Record<IssueSeverity, number> {
  return issues.reduce(
    (acc, i) => {
      acc[i.severity] += 1;
      return acc;
    },
    { ERROR: 0, WARNING: 0, INFO: 0 } as Record<IssueSeverity, number>,
  );
}

/**
 * 金額比對容差。
 *
 * 為什麼不用嚴格相等？浮點數 0.1+0.2 的老問題，
 * 加上報價單常見四捨五入到角。容差設 0.01 元，
 * 比這大的差異就是真的算錯，該讓人看到。
 */
export const AMOUNT_TOLERANCE = 0.01;

export function amountsMatch(a: number, b: number, tolerance = AMOUNT_TOLERANCE): boolean {
  return Math.abs(a - b) <= tolerance;
}
