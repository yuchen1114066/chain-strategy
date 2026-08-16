// 採購閘門 Procurement Gate（控制介面，尚未接採購交易）
//
// 規格 C：材料送審狀態必須能當成採購的前置閘門。
//   material_submittal.status != APPROVED → 一般採購 / 決標不得進行，
//   除非存在「經授權的例外」。
//
// 範圍界線（重要）：
//   這一支只回答「可不可以」，不執行任何採購動作，也不建立採購單據。
//   Phase 03 的採購交易接上來時，只要在下單前呼叫 evaluateProcurementGate()，
//   不需要改動這裡的判斷邏輯。
//
// 為什麼例外要這麼囉唆（要人、要理由、要期限）？
//   沒有這三樣，「例外」就會變成常態，閘門等於不存在。
//   稽核時要答得出：誰放行的、為什麼、放行到什麼時候。

import { compareIsoDate, todayIso } from "./excel-date";
import { SUBMITTAL_STATUS_LABEL, type MaterialSubmittal } from "./types";

export type GateDecisionCode =
  | "ALLOWED_APPROVED" // 已核可，正常放行
  | "ALLOWED_BY_EXCEPTION" // 未核可，但有有效例外
  | "BLOCKED_NOT_APPROVED" // 未核可且無例外
  | "BLOCKED_NO_SUBMITTAL" // 根本找不到送審單
  | "BLOCKED_EXCEPTION_EXPIRED" // 例外已過期
  | "BLOCKED_EXCEPTION_REVOKED"; // 例外已撤銷

export const GATE_DECISION_LABEL: Record<GateDecisionCode, string> = {
  ALLOWED_APPROVED: "材料已核可，可進行採購",
  ALLOWED_BY_EXCEPTION: "材料未核可，但已授權例外放行",
  BLOCKED_NOT_APPROVED: "材料尚未核可，採購暫停",
  BLOCKED_NO_SUBMITTAL: "查無對應的材料送審單，採購暫停",
  BLOCKED_EXCEPTION_EXPIRED: "例外授權已逾期，採購暫停",
  BLOCKED_EXCEPTION_REVOKED: "例外授權已撤銷，採購暫停",
};

/**
 * 例外授權。
 *
 * scope 決定這張例外能蓋住什麼：
 *   SUBMITTAL — 整張送審單
 *   CATEGORY  — 某個材料類別（同專案）
 */
export type ProcurementGateException = {
  id: string;
  projectRef: string;
  scope: "SUBMITTAL" | "CATEGORY";
  /** scope=SUBMITTAL 時填送審單 id；scope=CATEGORY 時填材料類別 */
  scopeRef: string;
  /** 授權人 —— 不可為空 */
  authorizedBy: string;
  /** 授權理由 —— 不可為空 */
  reason: string;
  authorizedAt: string;
  /** 有效期限（ISO 日期）。過期即失效 */
  validUntil: string;
  revokedAt?: string | null;
  revokedBy?: string | null;
};

export type ProcurementGateDecision = {
  allowed: boolean;
  code: GateDecisionCode;
  /** 繁體中文說明 */
  message: string;
  submittalId?: string | null;
  submittalStatus?: MaterialSubmittal["status"] | null;
  /** 實際生效的例外 */
  appliedException?: ProcurementGateException | null;
  /** 曾經比對到、但已失效的例外（供 UI 說明為什麼還是被擋） */
  rejectedExceptions: Array<{ exception: ProcurementGateException; reason: string }>;
};

export type GateRequest = {
  projectRef: string;
  /** 指定送審單 id；或用材料類別去找 */
  submittalId?: string | null;
  materialCategory?: string | null;
};

export type GateContext = {
  submittals: MaterialSubmittal[];
  exceptions?: ProcurementGateException[];
  now?: Date;
};

function findSubmittal(request: GateRequest, submittals: MaterialSubmittal[]): MaterialSubmittal | null {
  if (request.submittalId) {
    return submittals.find((s) => s.id === request.submittalId) ?? null;
  }
  if (request.materialCategory) {
    return (
      submittals.find(
        (s) => s.projectRef === request.projectRef && s.materialCategory === request.materialCategory,
      ) ?? null
    );
  }
  return null;
}

/** 例外是否適用於這張送審單 */
function exceptionApplies(
  ex: ProcurementGateException,
  submittal: MaterialSubmittal | null,
  request: GateRequest,
): boolean {
  if (ex.projectRef !== request.projectRef) return false;
  if (ex.scope === "SUBMITTAL") return submittal !== null && ex.scopeRef === submittal.id;
  return ex.scopeRef === (submittal?.materialCategory ?? request.materialCategory);
}

/**
 * 採購閘門判斷。
 *
 * 沒有副作用，也不寫任何紀錄 —— 呼叫端要留稽核軌跡自己留。
 */
export function evaluateProcurementGate(
  request: GateRequest,
  context: GateContext,
): ProcurementGateDecision {
  const today = todayIso(context.now);
  const submittal = findSubmittal(request, context.submittals);
  const rejectedExceptions: ProcurementGateDecision["rejectedExceptions"] = [];

  // --- 已核可 → 直接放行 ---
  if (submittal && submittal.status === "APPROVED") {
    return {
      allowed: true,
      code: "ALLOWED_APPROVED",
      message: `「${submittal.materialCategory}」送審狀態為「${SUBMITTAL_STATUS_LABEL[submittal.status]}」${submittal.approvedRevision ? `（${submittal.approvedRevision} 版）` : ""}，可進行採購`,
      submittalId: submittal.id,
      submittalStatus: submittal.status,
      appliedException: null,
      rejectedExceptions,
    };
  }

  // --- 找例外 ---
  const candidates = (context.exceptions ?? []).filter((ex) => exceptionApplies(ex, submittal, request));
  let applied: ProcurementGateException | null = null;

  for (const ex of candidates) {
    if (ex.revokedAt) {
      rejectedExceptions.push({ exception: ex, reason: `已於 ${ex.revokedAt} 撤銷` });
      continue;
    }
    if (!ex.authorizedBy?.trim() || !ex.reason?.trim()) {
      rejectedExceptions.push({ exception: ex, reason: "缺少授權人或授權理由，視為無效" });
      continue;
    }
    if (compareIsoDate(ex.validUntil, today) < 0) {
      rejectedExceptions.push({ exception: ex, reason: `有效期限 ${ex.validUntil} 已過` });
      continue;
    }
    applied = ex;
    break;
  }

  if (applied) {
    const target = submittal
      ? `「${submittal.materialCategory}」`
      : `「${request.materialCategory ?? request.submittalId ?? ""}」`;
    return {
      allowed: true,
      code: "ALLOWED_BY_EXCEPTION",
      message: `${target}尚未核可，但已由 ${applied.authorizedBy} 授權例外放行（理由：${applied.reason}，有效至 ${applied.validUntil}）`,
      submittalId: submittal?.id ?? null,
      submittalStatus: submittal?.status ?? null,
      appliedException: applied,
      rejectedExceptions,
    };
  }

  // --- 沒有送審單 ---
  if (!submittal) {
    return {
      allowed: false,
      code: "BLOCKED_NO_SUBMITTAL",
      message: `查無「${request.materialCategory ?? request.submittalId ?? ""}」的材料送審單，採購暫停`,
      submittalId: null,
      submittalStatus: null,
      appliedException: null,
      rejectedExceptions,
    };
  }

  // --- 有送審單但未核可；若曾比對到例外，說明為何仍被擋 ---
  const expired = rejectedExceptions.find((r) => r.reason.includes("已過"));
  const revoked = rejectedExceptions.find((r) => r.reason.includes("撤銷"));
  const code: GateDecisionCode = expired
    ? "BLOCKED_EXCEPTION_EXPIRED"
    : revoked
      ? "BLOCKED_EXCEPTION_REVOKED"
      : "BLOCKED_NOT_APPROVED";

  return {
    allowed: false,
    code,
    message: `「${submittal.materialCategory}」送審狀態為「${SUBMITTAL_STATUS_LABEL[submittal.status]}」，未達核可，採購暫停${
      expired ? `（例外授權${expired.reason}）` : revoked ? `（例外授權${revoked.reason}）` : ""
    }`,
    submittalId: submittal.id,
    submittalStatus: submittal.status,
    appliedException: null,
    rejectedExceptions,
  };
}

/** 批次評估，採購清單畫面用 */
export function evaluateProcurementGates(
  requests: GateRequest[],
  context: GateContext,
): ProcurementGateDecision[] {
  return requests.map((r) => evaluateProcurementGate(r, context));
}
