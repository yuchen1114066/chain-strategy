// Excel 日期序號 → 真實日期
//
// 為什麼要自己轉？
//   總表的日期欄讀出來是 46203 這種數字。直接存進去，
//   報表上就會出現「預定送審完成日：46203」，而且沒辦法做逾期判斷。
//
// 1900 閏年臭蟲：
//   Excel 為相容 Lotus 1-2-3，誤認 1900 是閏年，多出一個不存在的 1900-02-29
//   （序號 60）。所以序號 > 60 時要用 1899-12-30 當基準日才對得上。

/** Excel 序號基準（已含 1900 閏年臭蟲補償） */
const EPOCH_UTC = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86400000;

/** 合理的序號範圍：1970-01-01（25569）之後、2200 年之前 */
const MIN_REASONABLE_SERIAL = 25569;
const MAX_REASONABLE_SERIAL = 110000;

export type ExcelDateResult = {
  /** ISO 日期 YYYY-MM-DD，無法轉換則為 null */
  iso: string | null;
  /** 原始值 */
  raw: unknown;
  /** 來源型態 */
  kind: "serial" | "date" | "string" | "empty" | "invalid";
  /** 轉換過程的說明（給驗證訊息用） */
  warning?: string;
};

function toIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * 把 Excel 儲存格值轉成 ISO 日期字串。
 *
 * 接受：數字序號 / Date 物件 / 已是 YYYY-MM-DD 或 YYYY/MM/DD 的字串。
 * 不硬猜：轉不出來就回 null + warning，交給驗證層決定要不要擋。
 */
export function excelSerialToDate(value: unknown): ExcelDateResult {
  if (value === null || value === undefined || value === "") {
    return { iso: null, raw: value, kind: "empty" };
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return { iso: null, raw: value, kind: "invalid", warning: "無效的日期物件" };
    }
    return {
      iso: toIso(new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()))),
      raw: value,
      kind: "date",
    };
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    if (value < MIN_REASONABLE_SERIAL || value > MAX_REASONABLE_SERIAL) {
      return {
        iso: null,
        raw: value,
        kind: "invalid",
        warning: `數值 ${value} 超出合理日期序號範圍，未轉換`,
      };
    }
    // 序號可能帶小數（時間部分），日期只取整數天
    const days = Math.floor(value);
    return { iso: toIso(new Date(EPOCH_UTC + days * MS_PER_DAY)), raw: value, kind: "serial" };
  }

  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return { iso: null, raw: value, kind: "empty" };

    // 純數字字串也可能是序號
    if (/^\d+(\.\d+)?$/.test(text)) {
      return excelSerialToDate(Number(text));
    }

    const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      const dt = new Date(Date.UTC(y, mo - 1, d));
      // 反查：擋掉 2026-02-31 這種不存在的日期
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) {
        return { iso: toIso(dt), raw: value, kind: "string" };
      }
      return { iso: null, raw: value, kind: "invalid", warning: `日期 ${text} 不存在` };
    }

    return { iso: null, raw: value, kind: "invalid", warning: `無法解析日期字串「${text}」` };
  }

  return { iso: null, raw: value, kind: "invalid", warning: "無法辨識的日期型態" };
}

/** 以 UTC 日界線比較兩個 ISO 日期；a < b 回傳負數 */
export function compareIsoDate(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 取得今天的 ISO 日期（可注入，測試才不會隨時間漂移） */
export function todayIso(now?: Date): string {
  const d = now ?? new Date();
  return toIso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}
