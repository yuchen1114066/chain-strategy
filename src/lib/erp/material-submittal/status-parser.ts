// 送審狀態解析 — 把「送審中(B版)」拆成 status + revision
//
// 為什麼要拆？
//   Excel 那格是給人看的，對程式是死的：
//   要問「哪些材料逾期還沒審過」就得字串比對，一改寫法就全掛。
//   拆開後 status 是列舉、revision 是版次代碼，才查得動、才告警得了。
//
// 為什麼保留原文？
//   解析器一定有沒見過的寫法。rawStatusText 永遠帶著走，
//   稽核時能回到人真正寫的那句話；解析不出來就標 UNPARSED 讓人處理，
//   而不是猜一個狀態塞進去。

import type { SubmittalStatus } from "./types";

export type ParsedSubmittalStatus = {
  status: SubmittalStatus;
  /** 目前版次 */
  revision?: string | null;
  /** 已核可版次（「完成0版進0A版」→ 0） */
  approvedRevision?: string | null;
  /** 在途版次（「完成0版進0A版」→ 0A） */
  pendingRevision?: string | null;
  /** 括號內的補充說明（例：加送某廠商） */
  note?: string | null;
  /** 原文 */
  raw: string;
  /**
   * 解析信心。
   *   exact    — 命中已知句型
   *   compound — 命中但屬複合語意（同時有完成版與在途版），建議人工確認
   *   unknown  — 無法解析，狀態退回 NOT_STARTED 並要求人工判讀
   */
  confidence: "exact" | "compound" | "unknown";
};

/**
 * 狀態關鍵詞 → 列舉。
 * 只放「狀態動詞」，不含任何公司 / 品牌 / 專案名稱。
 * 順序有意義：先比對長的，避免「完成」被「成」之類的子字串誤命中。
 */
const STATUS_KEYWORDS: Array<{ match: string[]; status: SubmittalStatus }> = [
  { match: ["審核通過", "審查通過", "核可", "已核准", "通過"], status: "APPROVED" },
  { match: ["完成"], status: "APPROVED" },
  { match: ["退件", "不予採用"], status: "REJECTED" },
  { match: ["需修正", "修正重送", "退回修正", "重送"], status: "REVISION_REQUIRED" },
  { match: ["釋疑", "需求修正"], status: "IN_CLARIFICATION" },
  { match: ["送審中", "審查中", "已送審"], status: "UNDER_REVIEW" },
  { match: ["撰寫中", "製作中", "編製中"], status: "DRAFTING" },
  { match: ["無資料", "尚無資料", "待確認"], status: "NO_DATA" },
];

/**
 * 版次樣式：
 *   (B版) / (A版)        → 括號版次
 *   完成0版 / 進0A版      → 動詞後接版次
 * 版次代碼允許「數字 + 英文字母」組合（0、A、B、0A）。
 */
const REVISION_IN_PAREN = /[（(]\s*([0-9A-Za-z]{1,4})\s*版\s*[)）]?/;
const REVISION_AFTER_VERB = /([0-9A-Za-z]{1,4})\s*版/g;

/** 「完成X版進Y版」這種複合寫法 */
const COMPOUND_PROGRESS = /完成\s*([0-9A-Za-z]{1,4})\s*版.*?進\s*([0-9A-Za-z]{1,4})\s*版/;

/** 抓括號內的補充說明，但排除掉「(X版)」這種純版次括號 */
function extractNote(text: string): string | null {
  const notes: string[] = [];
  // 全形與半形括號都要收；來源資料有未閉合的括號，所以結尾括號設為可選
  const re = /[（(]([^）)]*)[)）]?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const inner = m[1].trim();
    if (!inner) continue;
    // 純版次括號不算註記
    if (/^[0-9A-Za-z]{1,4}\s*版$/.test(inner)) continue;
    notes.push(inner);
  }
  return notes.length ? notes.join(" / ") : null;
}

/** 正規化：全形空白、換行、前後空白 */
function normalize(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ").replace(/　/g, " ").trim();
}

/**
 * 解析送審狀態自由文字。
 *
 * @param raw Excel「送審」欄的原始文字
 */
export function parseSubmittalStatus(raw: string | null | undefined): ParsedSubmittalStatus {
  const original = raw == null ? "" : String(raw);
  const text = normalize(original);

  if (!text) {
    return {
      status: "NOT_STARTED",
      revision: null,
      raw: original,
      note: null,
      confidence: "unknown",
    };
  }

  const note = extractNote(text);

  // --- 1. 複合語意優先：完成 X 版、進 Y 版 ---
  const compound = COMPOUND_PROGRESS.exec(text);
  if (compound) {
    const approved = compound[1];
    const pending = compound[2];
    return {
      // 已有核可版次，但另有版次在途 → 主狀態仍是「已核可」，
      // 在途版次另外帶出來，讓採購閘門與告警各自決定怎麼看。
      status: "APPROVED",
      revision: pending,
      approvedRevision: approved,
      pendingRevision: pending,
      note,
      raw: original,
      confidence: "compound",
    };
  }

  // --- 2. 單一狀態關鍵詞 ---
  let status: SubmittalStatus | null = null;
  for (const entry of STATUS_KEYWORDS) {
    if (entry.match.some((k) => text.includes(k))) {
      status = entry.status;
      break;
    }
  }

  // --- 3. 版次 ---
  let revision: string | null = null;
  const paren = REVISION_IN_PAREN.exec(text);
  if (paren) {
    revision = paren[1];
  } else {
    REVISION_AFTER_VERB.lastIndex = 0;
    const all = [...text.matchAll(REVISION_AFTER_VERB)];
    if (all.length) revision = all[all.length - 1][1];
  }

  if (!status) {
    return {
      status: "NOT_STARTED",
      revision,
      note,
      raw: original,
      confidence: "unknown",
    };
  }

  return {
    status,
    revision,
    approvedRevision: status === "APPROVED" ? revision : null,
    pendingRevision: status === "UNDER_REVIEW" ? revision : null,
    note,
    raw: original,
    confidence: "exact",
  };
}

/** 廠商名稱的「暫定」標記 — 例：某某(暫) */
const PROVISIONAL_MARK = /[（(]\s*暫\s*[)）]/;

export type ParsedPartyName = {
  /** 去掉標記後的名稱 */
  name: string;
  isProvisional: boolean;
  raw: string;
};

/**
 * 解析廠商 / 品牌名稱，抽出「(暫)」暫定標記。
 * 名稱本身完全來自資料，程式不內建任何廠商名。
 */
export function parsePartyName(raw: string | null | undefined): ParsedPartyName | null {
  const original = raw == null ? "" : String(raw);
  const text = normalize(original);
  if (!text) return null;

  const isProvisional = PROVISIONAL_MARK.test(text);
  const name = text.replace(PROVISIONAL_MARK, "").trim();
  if (!name) return null;

  return { name, isProvisional, raw: original };
}

/**
 * 經銷商欄的佔位符正規化。
 *
 * 來源資料用 "X" 表示「沒有經銷商」。若原樣匯入，
 * 系統就會憑空多出一家叫 X 的經銷商 —— 這正是要避免的髒資料。
 */
const NULL_PLACEHOLDERS = new Set(["x", "X", "ｘ", "Ｘ", "-", "—", "無", "n/a", "N/A", "na"]);

export function normalizePlaceholder(raw: string | null | undefined): string | null {
  const original = raw == null ? "" : String(raw);
  const text = normalize(original);
  if (!text) return null;
  if (NULL_PLACEHOLDERS.has(text) || NULL_PLACEHOLDERS.has(text.toLowerCase())) return null;
  return text;
}
