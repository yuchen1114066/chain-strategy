"use client";

// 材料送審匯入中心 — 預覽畫面
//
// 這一頁刻意「只到預覽為止」：上傳 → 分類 → 暫存 → 驗證 → 預覽 → 人工確認。
// 按下確認之前不會有任何一筆資料進入正式表（規格 K）。
//
// UI 不含業務邏輯（架構憲法鐵律 2）：所有解析、驗證、告警、閘門判斷
// 都在 lib/erp/material-submittal 內完成，這裡只負責呈現。

import { useMemo, useState } from "react";
import {
  BATCH_STATUS_LABEL,
  buildPreview,
  confirmBatch,
  evaluateAllAlerts,
  evaluateProcurementGate,
  ImportConfirmationError,
  parseWorkbook,
  readWorkbookGrids,
  SUBMITTAL_ALERT_LABEL,
  SUBMITTAL_STATUS_LABEL,
  summarizeAlerts,
  type ImportBatch,
  type SubmittalAlert,
} from "@/lib/erp/material-submittal";

const SEVERITY_STYLE: Record<string, string> = {
  ERROR: "bg-rose-100 text-rose-800 border-rose-200",
  WARNING: "bg-amber-100 text-amber-800 border-amber-200",
  INFO: "bg-sky-100 text-sky-800 border-sky-200",
};

const ALERT_STYLE: Record<string, string> = {
  RED: "bg-rose-50 border-rose-300 text-rose-900",
  YELLOW: "bg-amber-50 border-amber-300 text-amber-900",
  GREEN: "bg-emerald-50 border-emerald-300 text-emerald-900",
};

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <h2 className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-800 text-sm">
        {title}
      </h2>
      <div className="p-4 overflow-x-auto">{children}</div>
    </section>
  );
}

export default function MaterialSubmittalClient() {
  const [projectRef, setProjectRef] = useState("");
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmedBy, setConfirmedBy] = useState("");

  const preview = useMemo(() => (batch ? buildPreview(batch) : null), [batch]);

  const submittalSheet = batch?.sheets.find((s) => s.submittalData);
  const alerts: SubmittalAlert[] = useMemo(() => {
    if (!submittalSheet?.submittalData) return [];
    return evaluateAllAlerts(
      submittalSheet.submittalData.submittals,
      submittalSheet.submittalData.candidates,
    );
  }, [submittalSheet]);

  const alertSummary = useMemo(() => summarizeAlerts(alerts), [alerts]);

  async function handleFile(file: File) {
    setBusy(true);
    setError("");
    setBatch(null);
    setFileName(file.name);
    try {
      if (!projectRef.trim()) {
        setError("請先填寫專案代碼 —— 專案由匯入者指定，系統不會從試算表自行建立專案主檔。");
        setBusy(false);
        return;
      }
      const grids = readWorkbookGrids(await file.arrayBuffer());
      setBatch(parseWorkbook(grids, { fileName: file.name, projectRef: projectRef.trim() }));
    } catch (e: unknown) {
      setError(`讀檔失敗：${e instanceof Error ? e.message : String(e)}`);
    }
    setBusy(false);
  }

  function handleConfirm(acceptErrors: boolean) {
    if (!batch) return;
    try {
      setBatch(confirmBatch(batch, { confirmedBy: confirmedBy.trim(), acceptErrors }));
      setError("");
    } catch (e: unknown) {
      setError(e instanceof ImportConfirmationError ? e.message : String(e));
    }
  }

  return (
    <div className="p-6 max-w-[1400px] space-y-5">
      <header>
        <h1 className="text-2xl font-bold">📋 材料送審匯入中心</h1>
        <p className="text-sm text-slate-500 mt-1">
          上傳工程用活頁簿 → 自動辨識工作表類型 → 暫存驗證 → 預覽 →{" "}
          <b className="text-emerald-700">人工確認後才入庫</b>。
          解析結果不會直接寫進正式資料表。
        </p>
      </header>

      {/* 上傳 */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-sm">
            <span className="block text-slate-600 mb-1">專案代碼 *</span>
            <input
              value={projectRef}
              onChange={(e) => setProjectRef(e.target.value)}
              placeholder="例：2026-A01"
              className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-56"
            />
          </label>
          <label className="text-sm">
            <span className="block text-slate-600 mb-1">活頁簿檔案（.xlsx）</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
              className="text-sm"
            />
          </label>
          {busy && <span className="text-sm text-slate-500">解析中…</span>}
        </div>
        {fileName && <div className="text-xs text-slate-500">檔案：{fileName}</div>}
        {error && (
          <div className="text-sm bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
      </section>

      {preview && batch && (
        <>
          {/* 批次總覽 */}
          <Card title={`匯入批次總覽 — 狀態：${BATCH_STATUS_LABEL[preview.status]}`}>
            <div className="flex flex-wrap gap-2 mb-3 text-xs">
              <span className="px-2 py-1 rounded border bg-slate-50">送審單 {preview.totals.submittals}</span>
              <span className="px-2 py-1 rounded border bg-slate-50">候選廠商 {preview.totals.candidates}</span>
              <span className="px-2 py-1 rounded border bg-slate-50">報價單 {preview.totals.quotations}</span>
              <span className="px-2 py-1 rounded border bg-slate-50">報價明細 {preview.totals.quotationLines}</span>
              <span className="px-2 py-1 rounded border bg-slate-50">數量佐證 {preview.totals.takeoffs}</span>
              <span className="px-2 py-1 rounded border bg-slate-50">略過工作表 {preview.totals.skippedSheets}</span>
              <span className={`px-2 py-1 rounded border ${SEVERITY_STYLE.ERROR}`}>錯誤 {preview.severity.ERROR}</span>
              <span className={`px-2 py-1 rounded border ${SEVERITY_STYLE.WARNING}`}>警告 {preview.severity.WARNING}</span>
              <span className={`px-2 py-1 rounded border ${SEVERITY_STYLE.INFO}`}>提示 {preview.severity.INFO}</span>
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500 border-b">
                <tr>
                  <th className="py-1.5 pr-3">工作表</th>
                  <th className="py-1.5 pr-3">辨識類型</th>
                  <th className="py-1.5 pr-3 text-right">筆數</th>
                  <th className="py-1.5 pr-3">是否入庫</th>
                  <th className="py-1.5 pr-3 text-right">錯誤</th>
                  <th className="py-1.5 text-right">警告</th>
                </tr>
              </thead>
              <tbody>
                {preview.sheetSummaries.map((s) => (
                  <tr key={s.sheetName} className="border-b last:border-0">
                    <td className="py-1.5 pr-3 font-medium">{s.sheetName}</td>
                    <td className="py-1.5 pr-3">{s.classificationLabel}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{s.recordCount}</td>
                    <td className="py-1.5 pr-3">
                      {s.willImport ? (
                        <span className="text-emerald-700">是</span>
                      ) : (
                        <span className="text-slate-400">否（不產生資料）</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{s.errors}</td>
                    <td className="py-1.5 text-right tabular-nums">{s.warnings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* 送審單 */}
          {submittalSheet?.submittalData && (
            <Card title={`1. 材料送審列（${submittalSheet.sheetName}）`}>
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500 border-b">
                  <tr>
                    <th className="py-1.5 pr-3">來源列</th>
                    <th className="py-1.5 pr-3">送審類別</th>
                    <th className="py-1.5 pr-3">預定完成日</th>
                    <th className="py-1.5 pr-3">資料取得日</th>
                    <th className="py-1.5 pr-3">狀態</th>
                    <th className="py-1.5 pr-3">版次</th>
                    <th className="py-1.5">原始文字</th>
                  </tr>
                </thead>
                <tbody>
                  {submittalSheet.submittalData.submittals.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="py-1.5 pr-3 text-slate-400 tabular-nums">
                        {s.sourceRowRange?.start}–{s.sourceRowRange?.end}
                      </td>
                      <td className="py-1.5 pr-3 font-medium">{s.materialCategory}</td>
                      <td className="py-1.5 pr-3 tabular-nums">{s.plannedSubmissionDate ?? "—"}</td>
                      <td className="py-1.5 pr-3 tabular-nums">{s.informationObtainedDate ?? "—"}</td>
                      <td className="py-1.5 pr-3">{SUBMITTAL_STATUS_LABEL[s.status]}</td>
                      <td className="py-1.5 pr-3">
                        {s.currentRevision ?? "—"}
                        {s.pendingRevision && s.pendingRevision !== s.approvedRevision && (
                          <span className="ml-1 text-xs text-amber-700">（{s.approvedRevision} 已核可）</span>
                        )}
                      </td>
                      <td className="py-1.5 text-xs text-slate-500">
                        {(s.rawStatusText ?? "").replace(/\s+/g, " ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3 className="mt-5 mb-2 font-semibold text-sm text-slate-700">
                候選廠商 — 廠商 / 廠牌 / 經銷商 分開保存，不壓成單一「供應商」
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500 border-b">
                  <tr>
                    <th className="py-1.5 pr-3">列</th>
                    <th className="py-1.5 pr-3">送審類別</th>
                    <th className="py-1.5 pr-3">廠商</th>
                    <th className="py-1.5 pr-3">廠牌</th>
                    <th className="py-1.5 pr-3">經銷商</th>
                    <th className="py-1.5">材料</th>
                  </tr>
                </thead>
                <tbody>
                  {submittalSheet.submittalData.candidates.map((c) => {
                    const parent = submittalSheet.submittalData!.submittals.find(
                      (s) => s.id === c.submittalId,
                    );
                    return (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="py-1.5 pr-3 text-slate-400 tabular-nums">{c.sourceRow}</td>
                        <td className="py-1.5 pr-3">{parent?.materialCategory}</td>
                        <td className="py-1.5 pr-3">
                          {c.manufacturerName ?? "—"}
                          {c.isProvisional && (
                            <span className="ml-1 text-xs px-1 rounded bg-amber-100 text-amber-800">暫定</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3">{c.brandName ?? "—"}</td>
                        <td className="py-1.5 pr-3">{c.distributorName ?? "—"}</td>
                        <td className="py-1.5 text-xs text-slate-600">{c.materialDescription ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}

          {/* 告警 + 採購閘門 */}
          {submittalSheet?.submittalData && (
            <Card title="送審控管告警 · 採購閘門">
              <div className="flex flex-wrap gap-2 mb-3 text-xs">
                {Object.entries(alertSummary).map(([k, v]) => (
                  <span key={k} className="px-2 py-1 rounded border bg-slate-50">
                    {SUBMITTAL_ALERT_LABEL[k as keyof typeof alertSummary]} {v}
                  </span>
                ))}
              </div>
              <div className="space-y-1.5 mb-5">
                {alerts.map((a, i) => (
                  <div
                    key={`${a.submittalId}-${a.kind}-${i}`}
                    className={`text-sm border rounded-lg px-3 py-1.5 ${ALERT_STYLE[a.severity]}`}
                  >
                    <b>{SUBMITTAL_ALERT_LABEL[a.kind]}</b>　{a.message}
                  </div>
                ))}
              </div>

              <h3 className="mb-2 font-semibold text-sm text-slate-700">
                採購閘門試算（Phase 03 採購交易尚未實作，此處僅驗證控制介面）
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500 border-b">
                  <tr>
                    <th className="py-1.5 pr-3">送審類別</th>
                    <th className="py-1.5 pr-3">可否採購</th>
                    <th className="py-1.5">判定說明</th>
                  </tr>
                </thead>
                <tbody>
                  {submittalSheet.submittalData.submittals.map((s) => {
                    const d = evaluateProcurementGate(
                      { projectRef: batch.projectRef, submittalId: s.id },
                      { submittals: submittalSheet.submittalData!.submittals },
                    );
                    return (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-1.5 pr-3">{s.materialCategory}</td>
                        <td className="py-1.5 pr-3">
                          <span
                            className={
                              d.allowed
                                ? "px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs"
                                : "px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-xs"
                            }
                          >
                            {d.allowed ? "放行" : "暫停"}
                          </span>
                        </td>
                        <td className="py-1.5 text-xs text-slate-600">{d.message}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}

          {/* 報價單 */}
          {batch.sheets
            .filter((s) => s.quotationData)
            .map((s) => {
              const q = s.quotationData!.quotation;
              return (
                <Card key={s.sheetName} title={`廠商報價單（${s.sheetName}）`}>
                  <div className="text-xs text-slate-600 mb-3 space-x-3">
                    <span>報價廠商：{q.vendorName ?? "（文件無抬頭，待人工指定）"}</span>
                    <span>報價日期：{q.quoteDate ?? "—"}</span>
                    <span>文件工程名稱：{q.projectNameOnDocument ?? "—"}</span>
                  </div>

                  <table className="w-full text-sm">
                    <thead className="text-left text-slate-500 border-b">
                      <tr>
                        <th className="py-1.5 pr-3">項次</th>
                        <th className="py-1.5 pr-3">說明</th>
                        <th className="py-1.5 pr-3">單位</th>
                        <th className="py-1.5 pr-3 text-right">數量</th>
                        <th className="py-1.5 pr-3 text-right">單價</th>
                        <th className="py-1.5 pr-3 text-right">文件金額</th>
                        <th className="py-1.5 pr-3 text-right">重算金額</th>
                        <th className="py-1.5 pr-3">一致</th>
                        <th className="py-1.5">技術註記</th>
                      </tr>
                    </thead>
                    <tbody>
                      {q.lines.map((l) => (
                        <tr key={l.id} className="border-b last:border-0">
                          <td className="py-1.5 pr-3 whitespace-nowrap">{l.itemCode ?? "—"}</td>
                          <td className="py-1.5 pr-3 text-xs">
                            {l.description.replace(/\s+/g, " ").slice(0, 40)}
                          </td>
                          <td className="py-1.5 pr-3">{l.unit ?? "—"}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{l.quantity ?? "—"}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{l.unitPrice ?? "—"}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            {l.lineAmountDeclared?.toLocaleString() ?? "—"}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            {l.lineAmountComputed?.toLocaleString() ?? "—"}
                          </td>
                          <td className="py-1.5 pr-3">
                            {l.isSectionHeader ? (
                              <span className="text-xs text-slate-400">標題列</span>
                            ) : l.amountReconciliation?.matches ? (
                              <span className="text-emerald-600">✓</span>
                            ) : (
                              <span className="text-rose-600">✗</span>
                            )}
                          </td>
                          <td className="py-1.5 text-xs text-slate-600">
                            {l.technicalNote
                              ? [
                                  ...l.technicalNote.certifications.map((c) => `認證:${c}`),
                                  ...l.technicalNote.standards.map((x) => `標準:${x}`),
                                  ...l.technicalNote.materials.map((m) => `材質:${m}`),
                                  ...l.technicalNote.origins.map((o) => `產地:${o}`),
                                ].join(" ")
                              : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="mt-3 text-sm bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                    <div className="font-semibold text-slate-700 mb-1">
                      總額驗證（一律以系統重算為準，文件數字只作比對）
                    </div>
                    <div>
                      小計：文件 {q.subtotalDeclared?.toLocaleString() ?? "未提供"} ／ 重算{" "}
                      {q.subtotalComputed.toLocaleString()} —{" "}
                      {q.subtotalReconciliation.declaredMissing
                        ? "文件未提供，無法互相驗證"
                        : q.subtotalReconciliation.matches
                          ? "一致"
                          : `不一致（差 ${q.subtotalReconciliation.difference}）`}
                    </div>
                    <div>
                      稅金：{q.taxDeclared?.toLocaleString() ?? "未提供"}
                      {q.taxRateImplied !== null && q.taxRateImplied !== undefined
                        ? `（推得稅率 ${(q.taxRateImplied * 100).toFixed(2)}%）`
                        : ""}
                    </div>
                    <div>
                      總計：文件 {q.totalDeclared?.toLocaleString() ?? "未提供"} ／ 重算{" "}
                      {q.totalComputed.toLocaleString()} —{" "}
                      {q.totalReconciliation.declaredMissing
                        ? "文件未提供"
                        : q.totalReconciliation.matches
                          ? "一致"
                          : `不一致（差 ${q.totalReconciliation.difference}）`}
                    </div>
                  </div>

                  {/* 數量佐證 */}
                  {s.quotationData!.takeoffs.length > 0 && (
                    <>
                      <h3 className="mt-5 mb-2 font-semibold text-sm text-slate-700">
                        圖說 / 樓層數量計算佐證 — 這不是報價資料，是數量的來源憑證
                      </h3>
                      <div className="text-xs text-slate-500 mb-2">
                        圖號：{s.quotationData!.drawingReferences.join("　|　") || "—"}
                      </div>
                      <table className="w-full text-sm">
                        <thead className="text-left text-slate-500 border-b">
                          <tr>
                            <th className="py-1.5 pr-3">圖號</th>
                            <th className="py-1.5 pr-3">品項</th>
                            <th className="py-1.5 pr-3">樓層明細</th>
                            <th className="py-1.5 pr-3 text-right">樓層加總</th>
                            <th className="py-1.5 pr-3 text-right">表上合計</th>
                            <th className="py-1.5 pr-3">對應報價</th>
                            <th className="py-1.5">數量勾稽</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.quotationData!.takeoffs.map((t) => {
                            const line = q.lines.find((l) => l.id === t.quotationLineId);
                            return (
                              <tr key={t.id} className="border-b last:border-0">
                                <td className="py-1.5 pr-3 text-xs">{t.drawingReference ?? "—"}</td>
                                <td className="py-1.5 pr-3">{t.fixtureType ?? "—"}</td>
                                <td className="py-1.5 pr-3 text-xs tabular-nums">
                                  {t.floors.map((f) => `${f.floor}:${f.quantity}`).join("  ")}
                                </td>
                                <td className="py-1.5 pr-3 text-right tabular-nums">{t.measuredTotal}</td>
                                <td className="py-1.5 pr-3 text-right tabular-nums">
                                  {t.declaredTotal ?? "—"}
                                </td>
                                <td className="py-1.5 pr-3 text-xs">{line?.itemCode ?? "未對應"}</td>
                                <td className="py-1.5">
                                  {t.quotationReconciliation?.matches ? (
                                    <span className="text-emerald-600">✓ 相符</span>
                                  ) : t.quotationLineId ? (
                                    <span className="text-rose-600">✗ 不符</span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </>
                  )}
                </Card>
              );
            })}

          {/* 略過的工作表 */}
          <Card title="空白 / 未使用工作表">
            {preview.sheetSummaries.filter((s) => !s.willImport).length === 0 ? (
              <div className="text-sm text-slate-500">（無）</div>
            ) : (
              <ul className="text-sm space-y-1">
                {batch.sheets
                  .filter((s) => !s.willImport)
                  .map((s) => (
                    <li key={s.sheetName} className="text-amber-800">
                      <b>{s.sheetName}</b>　{s.classification.classification}　—{" "}
                      {s.issues.map((i) => i.message).join("；")}
                    </li>
                  ))}
              </ul>
            )}
          </Card>

          {/* 驗證訊息 */}
          <Card title={`驗證訊息（錯誤 ${preview.severity.ERROR}／警告 ${preview.severity.WARNING}／提示 ${preview.severity.INFO}）`}>
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500 border-b">
                <tr>
                  <th className="py-1.5 pr-3">等級</th>
                  <th className="py-1.5 pr-3">代碼</th>
                  <th className="py-1.5 pr-3">工作表</th>
                  <th className="py-1.5 pr-3">位置</th>
                  <th className="py-1.5">訊息</th>
                </tr>
              </thead>
              <tbody>
                {batch.issues.map((i, idx) => (
                  <tr key={idx} className="border-b last:border-0">
                    <td className="py-1.5 pr-3">
                      <span className={`text-xs px-1.5 py-0.5 rounded border ${SEVERITY_STYLE[i.severity]}`}>
                        {i.severity}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-xs font-mono">{i.code}</td>
                    <td className="py-1.5 pr-3">{i.sheet}</td>
                    <td className="py-1.5 pr-3 text-xs tabular-nums">
                      {i.row ? `${i.column ?? ""}${i.row}` : "—"}
                    </td>
                    <td className="py-1.5 text-xs">{i.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* 人工確認 */}
          <Card title="人工確認">
            <div className="flex flex-wrap gap-3 items-end">
              <label className="text-sm">
                <span className="block text-slate-600 mb-1">確認人 *</span>
                <input
                  value={confirmedBy}
                  onChange={(e) => setConfirmedBy(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-48"
                />
              </label>
              <button
                onClick={() => handleConfirm(false)}
                disabled={batch.status !== "STAGED"}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-sm disabled:bg-slate-300"
              >
                確認匯入
              </button>
              {preview.severity.ERROR > 0 && (
                <button
                  onClick={() => handleConfirm(true)}
                  disabled={batch.status !== "STAGED"}
                  className="px-4 py-1.5 rounded-lg bg-amber-600 text-white text-sm disabled:bg-slate-300"
                >
                  帶錯誤強制確認
                </button>
              )}
              <span className="text-sm text-slate-500">
                目前狀態：{BATCH_STATUS_LABEL[batch.status]}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2">
              有驗證錯誤時預設無法確認。確認後才會進入入庫步驟；本頁停在確認為止，
              不會自動寫入正式資料表。
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
