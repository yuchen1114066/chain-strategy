import test from "node:test";
import assert from "node:assert/strict";

import { evaluateSubmittalAlerts, summarizeAlerts } from "../alerts";
import {
  evaluateProcurementGate,
  type ProcurementGateException,
} from "../procurement-gate";
import type { MaterialSubmittal, MaterialSubmittalCandidate, SubmittalStatus } from "../types";

const TODAY = new Date(2026, 7, 16); // 2026-08-16

function submittal(over: Partial<MaterialSubmittal> = {}): MaterialSubmittal {
  return {
    id: "s1",
    projectRef: "P1",
    materialCategory: "類別一",
    plannedSubmissionDate: "2026-09-30",
    informationObtainedDate: "2026-08-01",
    status: "UNDER_REVIEW",
    currentRevision: "A",
    requiredDocumentKinds: [],
    ...over,
  } as MaterialSubmittal;
}

function candidate(over: Partial<MaterialSubmittalCandidate> = {}): MaterialSubmittalCandidate {
  return {
    id: "c1",
    submittalId: "s1",
    manufacturerName: "廠商甲",
    brandName: "品牌甲",
    distributorName: null,
    materialDescription: "材料甲",
    isProvisional: false,
    isSelected: false,
    ...over,
  };
}

// ---------------------------------------------------------------- 告警

test("預定完成日已過且未核可 → OVERDUE（紅燈）並算出逾期天數", () => {
  const alerts = evaluateSubmittalAlerts(
    submittal({ plannedSubmissionDate: "2026-07-31", status: "UNDER_REVIEW" }),
    { now: TODAY, candidates: [candidate()] },
  );
  const overdue = alerts.find((a) => a.kind === "OVERDUE")!;
  assert.ok(overdue);
  assert.equal(overdue.severity, "RED");
  assert.equal(overdue.overdueDays, 16);
  assert.ok(overdue.message.includes("逾期 16 天"));
});

test("已核可就算超過預定日也不算逾期", () => {
  const alerts = evaluateSubmittalAlerts(
    submittal({ plannedSubmissionDate: "2026-06-30", status: "APPROVED", approvedRevision: "0" }),
    { now: TODAY, candidates: [candidate()] },
  );
  assert.equal(alerts.find((a) => a.kind === "OVERDUE"), undefined);
  assert.ok(alerts.some((a) => a.kind === "APPROVED"));
});

test("全為暫定廠商 → MISSING_DATA 並列出缺什麼", () => {
  const alerts = evaluateSubmittalAlerts(submittal({ status: "NO_DATA" }), {
    now: TODAY,
    candidates: [candidate({ isProvisional: true, materialDescription: null })],
  });
  const missing = alerts.find((a) => a.kind === "MISSING_DATA")!;
  assert.ok(missing);
  assert.equal(missing.severity, "YELLOW");
  assert.ok(missing.missing!.some((m) => m.includes("正式廠商")));
});

test("完全沒有候選廠商也算資料不足", () => {
  const alerts = evaluateSubmittalAlerts(submittal({ status: "NO_DATA" }), {
    now: TODAY,
    candidates: [],
  });
  assert.ok(alerts.find((a) => a.kind === "MISSING_DATA")!.missing!.includes("候選廠商"));
});

test("需修正重送為紅燈", () => {
  const alerts = evaluateSubmittalAlerts(submittal({ status: "REVISION_REQUIRED" }), {
    now: TODAY,
    candidates: [candidate()],
  });
  const a = alerts.find((x) => x.kind === "REVISION_REQUIRED")!;
  assert.equal(a.severity, "RED");
});

test("已核可但有在途版次時，訊息要講出來", () => {
  const alerts = evaluateSubmittalAlerts(
    submittal({ status: "APPROVED", approvedRevision: "0", pendingRevision: "0A" }),
    { now: TODAY, candidates: [candidate()] },
  );
  const a = alerts.find((x) => x.kind === "APPROVED")!;
  assert.ok(a.message.includes("0A"));
});

test("告警訊息一律為繁體中文", () => {
  const alerts = evaluateSubmittalAlerts(
    submittal({ plannedSubmissionDate: "2026-07-31" }),
    { now: TODAY, candidates: [candidate()] },
  );
  for (const a of alerts) {
    assert.ok(/[一-鿿]/.test(a.message), `訊息應含中文：${a.message}`);
  }
});

test("summarizeAlerts 依類型統計", () => {
  const alerts = evaluateSubmittalAlerts(
    submittal({ plannedSubmissionDate: "2026-07-31", status: "UNDER_REVIEW" }),
    { now: TODAY, candidates: [candidate()] },
  );
  const s = summarizeAlerts(alerts);
  assert.equal(s.OVERDUE, 1);
  assert.equal(s.UNDER_REVIEW, 1);
});

// ---------------------------------------------------------------- 採購閘門

test("APPROVED 才放行採購", () => {
  const s = submittal({ status: "APPROVED", approvedRevision: "0" });
  const d = evaluateProcurementGate({ projectRef: "P1", submittalId: "s1" }, { submittals: [s], now: TODAY });
  assert.equal(d.allowed, true);
  assert.equal(d.code, "ALLOWED_APPROVED");
});

const NOT_APPROVED: SubmittalStatus[] = [
  "NOT_STARTED",
  "NO_DATA",
  "DRAFTING",
  "IN_CLARIFICATION",
  "UNDER_REVIEW",
  "REVISION_REQUIRED",
  "REJECTED",
];

for (const status of NOT_APPROVED) {
  test(`狀態 ${status} 未達核可 → 採購暫停`, () => {
    const s = submittal({ status });
    const d = evaluateProcurementGate(
      { projectRef: "P1", submittalId: "s1" },
      { submittals: [s], now: TODAY },
    );
    assert.equal(d.allowed, false);
    assert.equal(d.code, "BLOCKED_NOT_APPROVED");
  });
}

test("查無送審單時採購暫停，不預設放行", () => {
  const d = evaluateProcurementGate(
    { projectRef: "P1", materialCategory: "沒建過的類別" },
    { submittals: [], now: TODAY },
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, "BLOCKED_NO_SUBMITTAL");
});

function exception(over: Partial<ProcurementGateException> = {}): ProcurementGateException {
  return {
    id: "e1",
    projectRef: "P1",
    scope: "SUBMITTAL",
    scopeRef: "s1",
    authorizedBy: "授權人甲",
    reason: "工期急迫，先行採購",
    authorizedAt: "2026-08-01T00:00:00Z",
    validUntil: "2026-12-31",
    ...over,
  };
}

test("有效的例外授權可放行未核可的材料", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  const d = evaluateProcurementGate(
    { projectRef: "P1", submittalId: "s1" },
    { submittals: [s], exceptions: [exception()], now: TODAY },
  );
  assert.equal(d.allowed, true);
  assert.equal(d.code, "ALLOWED_BY_EXCEPTION");
  assert.ok(d.message.includes("授權人甲"));
});

test("過期的例外授權不放行", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  const d = evaluateProcurementGate(
    { projectRef: "P1", submittalId: "s1" },
    { submittals: [s], exceptions: [exception({ validUntil: "2026-07-01" })], now: TODAY },
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, "BLOCKED_EXCEPTION_EXPIRED");
});

test("已撤銷的例外授權不放行", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  const d = evaluateProcurementGate(
    { projectRef: "P1", submittalId: "s1" },
    { submittals: [s], exceptions: [exception({ revokedAt: "2026-08-10T00:00:00Z" })], now: TODAY },
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, "BLOCKED_EXCEPTION_REVOKED");
});

test("缺授權人或理由的例外視為無效", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  for (const bad of [exception({ authorizedBy: "  " }), exception({ reason: "" })]) {
    const d = evaluateProcurementGate(
      { projectRef: "P1", submittalId: "s1" },
      { submittals: [s], exceptions: [bad], now: TODAY },
    );
    assert.equal(d.allowed, false, "缺授權人或理由不應放行");
  }
});

test("其他專案的例外不會跨專案放行", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  const d = evaluateProcurementGate(
    { projectRef: "P1", submittalId: "s1" },
    { submittals: [s], exceptions: [exception({ projectRef: "P2" })], now: TODAY },
  );
  assert.equal(d.allowed, false);
});

test("類別範圍的例外可涵蓋同類別的送審單", () => {
  const s = submittal({ status: "NO_DATA", materialCategory: "類別一" });
  const d = evaluateProcurementGate(
    { projectRef: "P1", submittalId: "s1" },
    {
      submittals: [s],
      exceptions: [exception({ scope: "CATEGORY", scopeRef: "類別一" })],
      now: TODAY,
    },
  );
  assert.equal(d.allowed, true);
  assert.equal(d.code, "ALLOWED_BY_EXCEPTION");
});

test("閘門判斷不改動送審單（無副作用）", () => {
  const s = submittal({ status: "UNDER_REVIEW" });
  const before = JSON.stringify(s);
  evaluateProcurementGate({ projectRef: "P1", submittalId: "s1" }, { submittals: [s], now: TODAY });
  assert.equal(JSON.stringify(s), before);
});
