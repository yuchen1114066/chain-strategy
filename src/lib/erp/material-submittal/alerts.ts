// 送審控管告警
//
// 規格 H。告警的價值在「事前」：
//   預定送審完成日過了、材料還沒審過 → 後面採購、進場、施工全部跟著卡。
//   Excel 看不出這件事（狀態是自由文字），結構化之後就是一個查詢。
//
// 顯示文字一律繁體中文。

import { compareIsoDate, todayIso } from "./excel-date";
import { SUBMITTAL_STATUS_LABEL, type MaterialSubmittal, type MaterialSubmittalCandidate } from "./types";

export type SubmittalAlertKind =
  | "OVERDUE" // 逾期未審
  | "MISSING_DATA" // 缺必要資料
  | "UNDER_REVIEW" // 送審中
  | "REVISION_REQUIRED" // 需修正重送
  | "APPROVED"; // 審核通過

export const SUBMITTAL_ALERT_LABEL: Record<SubmittalAlertKind, string> = {
  OVERDUE: "逾期未審",
  MISSING_DATA: "資料不足",
  UNDER_REVIEW: "送審中",
  REVISION_REQUIRED: "需修正重送",
  APPROVED: "審核通過",
};

export type AlertSeverity = "RED" | "YELLOW" | "GREEN";

export type SubmittalAlert = {
  kind: SubmittalAlertKind;
  severity: AlertSeverity;
  submittalId: string;
  materialCategory: string;
  /** 繁體中文訊息 */
  message: string;
  /** 逾期天數（僅 OVERDUE） */
  overdueDays?: number;
  /** 缺少的資料項目（僅 MISSING_DATA） */
  missing?: string[];
};

/** 這些狀態代表「還沒審過」，逾期判斷要看它們 */
const NOT_APPROVED = new Set(["NOT_STARTED", "NO_DATA", "DRAFTING", "IN_CLARIFICATION", "UNDER_REVIEW", "REVISION_REQUIRED", "REJECTED"]);

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export type EvaluateAlertsOptions = {
  /** 今天（可注入，測試才不會隨時間漂移） */
  now?: Date;
  /** 候選廠商，用來判斷資料是否齊全 */
  candidates?: MaterialSubmittalCandidate[];
};

/**
 * 對單一送審單產生告警。
 * 一張送審單可能同時有多個告警（例如：逾期 + 資料不足）。
 */
export function evaluateSubmittalAlerts(
  submittal: MaterialSubmittal,
  options: EvaluateAlertsOptions = {},
): SubmittalAlert[] {
  const today = todayIso(options.now);
  const alerts: SubmittalAlert[] = [];
  const candidates = (options.candidates ?? []).filter((c) => c.submittalId === submittal.id);

  // --- 逾期 ---
  if (
    submittal.plannedSubmissionDate &&
    NOT_APPROVED.has(submittal.status) &&
    compareIsoDate(submittal.plannedSubmissionDate, today) < 0
  ) {
    const overdueDays = daysBetween(submittal.plannedSubmissionDate, today);
    alerts.push({
      kind: "OVERDUE",
      severity: "RED",
      submittalId: submittal.id,
      materialCategory: submittal.materialCategory,
      overdueDays,
      message: `「${submittal.materialCategory}」預定送審完成日為 ${submittal.plannedSubmissionDate}，已逾期 ${overdueDays} 天，目前狀態為「${SUBMITTAL_STATUS_LABEL[submittal.status]}」`,
    });
  }

  // --- 資料不足 ---
  const missing: string[] = [];
  if (!submittal.plannedSubmissionDate) missing.push("預定送審完成日");
  if (!submittal.informationObtainedDate) missing.push("資料取得日期");
  if (candidates.length === 0) missing.push("候選廠商");
  else if (candidates.every((c) => c.isProvisional)) missing.push("正式廠商（目前全為暫定）");
  if (candidates.length > 0 && candidates.every((c) => !c.materialDescription)) {
    missing.push("材料說明");
  }
  if (submittal.status === "NO_DATA") missing.push("送審資料");

  if (missing.length > 0) {
    alerts.push({
      kind: "MISSING_DATA",
      severity: "YELLOW",
      submittalId: submittal.id,
      materialCategory: submittal.materialCategory,
      missing,
      message: `「${submittal.materialCategory}」尚缺：${missing.join("、")}`,
    });
  }

  // --- 狀態型告警 ---
  if (submittal.status === "UNDER_REVIEW") {
    alerts.push({
      kind: "UNDER_REVIEW",
      severity: "YELLOW",
      submittalId: submittal.id,
      materialCategory: submittal.materialCategory,
      message: `「${submittal.materialCategory}」送審中${submittal.currentRevision ? `（${submittal.currentRevision} 版）` : ""}，尚未取得核可`,
    });
  }

  if (submittal.status === "REVISION_REQUIRED") {
    alerts.push({
      kind: "REVISION_REQUIRED",
      severity: "RED",
      submittalId: submittal.id,
      materialCategory: submittal.materialCategory,
      message: `「${submittal.materialCategory}」審查退回需修正重送${submittal.currentRevision ? `（目前 ${submittal.currentRevision} 版）` : ""}`,
    });
  }

  if (submittal.status === "APPROVED") {
    const pending = submittal.pendingRevision && submittal.pendingRevision !== submittal.approvedRevision;
    alerts.push({
      kind: "APPROVED",
      severity: "GREEN",
      submittalId: submittal.id,
      materialCategory: submittal.materialCategory,
      message: pending
        ? `「${submittal.materialCategory}」${submittal.approvedRevision} 版已核可，另有 ${submittal.pendingRevision} 版在途`
        : `「${submittal.materialCategory}」${submittal.approvedRevision ?? ""} 版審核通過`,
    });
  }

  return alerts;
}

export function evaluateAllAlerts(
  submittals: MaterialSubmittal[],
  candidates: MaterialSubmittalCandidate[],
  now?: Date,
): SubmittalAlert[] {
  return submittals.flatMap((s) => evaluateSubmittalAlerts(s, { now, candidates }));
}

/** 依告警類型統計，儀表板用 */
export function summarizeAlerts(alerts: SubmittalAlert[]): Record<SubmittalAlertKind, number> {
  const base: Record<SubmittalAlertKind, number> = {
    OVERDUE: 0,
    MISSING_DATA: 0,
    UNDER_REVIEW: 0,
    REVISION_REQUIRED: 0,
    APPROVED: 0,
  };
  for (const a of alerts) base[a.kind] += 1;
  return base;
}
