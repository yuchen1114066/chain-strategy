// 技術註記結構化
//
// 為什麼不讓備註欄就這樣躺著？
//   規格 F 的重點：像「CE認證 / NFC17-102 / SUS304 / 歐盟進口」這種內容，
//   是材料送審要用的佐證需求，不是隨手寫的閒話。
//   埋在自由文字裡，就沒辦法回答「哪些項目需要 CE 認證佐證」。
//
// 分類規則只認「規範性詞彙」（認證縮寫、標準編號、材質代號），
// 不含任何公司 / 品牌名稱 —— 那些一律留在 unclassified 帶原文走。

import type { TechnicalNote } from "../quotation-types";

/** 認證類：詞彙本身是國際 / 國家認證名稱 */
const CERTIFICATION_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bCE\s*認證|\bCE\b/i, label: "CE" },
  { re: /\bCNS\s*\d*|\bCNS\b/i, label: "CNS" },
  { re: /\bISO\s*\d+/i, label: "ISO" },
  { re: /\bUL\b/i, label: "UL" },
  { re: /正字標記/, label: "正字標記" },
];

/**
 * 標準 / 規範編號：字母開頭 + 數字（可含連字號），例 NFC17-102。
 * 排除已被認證規則吃掉的字樣。
 */
const STANDARD_RE = /\b([A-Z]{2,5}\s?\d{2,5}(?:-\d{1,4})?)\b/g;

/** 材質 / 表面處理 */
const MATERIAL_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /SUS\s?\d{3}L?/i, label: "" }, // 以實際命中字串為準
  { re: /不鏽鋼|不銹鋼/, label: "不鏽鋼" },
  { re: /銅包鋼/, label: "銅包鋼" },
  { re: /鐵皮烤漆/, label: "鐵皮烤漆" },
  { re: /熱浸鍍鋅|鍍鋅/, label: "鍍鋅" },
];

/** 尺寸：40*35*15cm、150*2mm、H=4M、W40xH35xD15cm */
const DIMENSION_RE =
  /(?:[WHDwhd]\s*=?\s*)?\d+(?:\.\d+)?\s*(?:[*xX×]\s*(?:[WHDwhd]\s*)?\d+(?:\.\d+)?\s*)+(?:mm|cm|m|MM|CM|M|T)?|\b[WHD]\s*=\s*\d+(?:\.\d+)?\s*(?:mm|cm|m|MM|CM|M)\b/g;

/** 產地 / 來源 */
const ORIGIN_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /歐盟進口|歐盟/, label: "歐盟" },
  { re: /日本進口|日製/, label: "日本" },
  { re: /台灣製|國產/, label: "台灣" },
  { re: /進口/, label: "進口" },
];

function uniq(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
}

/**
 * 把備註自由文字拆成結構化技術註記。
 * 原文一律保留在 raw；沒被任何規則命中的片段進 unclassified。
 */
export function parseTechnicalNote(raw: string | null | undefined): TechnicalNote | null {
  const original = raw == null ? "" : String(raw);
  if (!original.trim()) return null;

  const text = original.replace(/\r\n|\r/g, "\n");
  const certifications: string[] = [];
  const standards: string[] = [];
  const materials: string[] = [];
  const dimensions: string[] = [];
  const origins: string[] = [];

  // 記錄已被消化的片段，用來算出殘餘文字
  const consumed: string[] = [];

  for (const { re, label } of CERTIFICATION_PATTERNS) {
    const m = re.exec(text);
    if (m) {
      certifications.push(label || m[0]);
      consumed.push(m[0]);
    }
  }

  for (const { re, label } of MATERIAL_PATTERNS) {
    const m = re.exec(text);
    if (m) {
      materials.push(label || m[0].toUpperCase());
      consumed.push(m[0]);
    }
  }

  for (const { re, label } of ORIGIN_PATTERNS) {
    const m = re.exec(text);
    if (m) {
      origins.push(label);
      consumed.push(m[0]);
      break; // 產地只取第一個命中，避免「歐盟進口」同時算成歐盟與進口
    }
  }

  DIMENSION_RE.lastIndex = 0;
  for (const m of text.matchAll(DIMENSION_RE)) {
    dimensions.push(m[0]);
    consumed.push(m[0]);
  }

  STANDARD_RE.lastIndex = 0;
  for (const m of text.matchAll(STANDARD_RE)) {
    const token = m[1];
    // 已被認證規則收走的（CE / CNS / ISO / UL）不重複列為標準
    if (certifications.some((c) => token.toUpperCase().startsWith(c.toUpperCase()))) continue;
    // 已被尺寸規則收走的不重複
    if (dimensions.some((d) => d.includes(token))) continue;
    // 材質代號長得很像標準編號（SUS304），已歸為材質就不再重複列為標準
    if (materials.some((m) => m.toUpperCase() === token.toUpperCase())) continue;
    standards.push(token);
    consumed.push(token);
  }

  // 殘餘：逐行扣掉已消化片段，剩下有意義的文字
  const unclassified: string[] = [];
  for (const line of text.split("\n")) {
    let rest = line;
    for (const c of consumed) rest = rest.split(c).join(" ");
    const cleaned = rest.replace(/[認證\s，,、。;；:：()（）"”“]/g, " ").trim();
    if (cleaned) unclassified.push(cleaned);
  }

  return {
    raw: original,
    certifications: uniq(certifications),
    standards: uniq(standards),
    materials: uniq(materials),
    dimensions: uniq(dimensions),
    origins: uniq(origins),
    unclassified: uniq(unclassified),
  };
}

/** 技術註記是否含有任何可用於送審佐證的結構化需求 */
export function hasSubmittalEvidenceRequirement(note: TechnicalNote | null | undefined): boolean {
  if (!note) return false;
  return (
    note.certifications.length > 0 ||
    note.standards.length > 0 ||
    note.materials.length > 0 ||
    note.origins.length > 0
  );
}
