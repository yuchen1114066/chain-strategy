import type { ReportType } from '../types/models';
import {
  REPORT_FIELD_MAPPINGS,
  matchField,
  type FieldMapping,
} from './field-mappings';

interface DetectionResult {
  reportType: ReportType;
  confidence: number;
  headerRow: number;
  fieldMapping: Record<string, string>;
  sheetName: string;
}

interface ReportSignature {
  type: ReportType;
  sheetKeywords: string[];
  titleKeywords: string[];
  requiredFields: string[];
}

const REPORT_SIGNATURES: ReportSignature[] = [
  {
    type: 'BOMR02',
    sheetKeywords: ['BOM', 'BOMR02', '用料', '物料清單'],
    titleKeywords: ['BOM', '用料清單', '物料清單', 'BOMR02', '產品結構'],
    requiredFields: ['母件料號', '子件料號'],
  },
  {
    type: 'INVR17',
    sheetKeywords: ['INVR17', 'INVR18', '庫存', '存貨'],
    titleKeywords: ['庫存明細', 'INVR17', 'INVR18', '存貨明細', '庫存報表'],
    requiredFields: ['料號', '庫存量'],
  },
  {
    type: 'LRPR05',
    sheetKeywords: ['LRPR05', '預計', '庫存預計', '供需'],
    titleKeywords: ['庫存預計', 'LRPR05', '預計狀況', '庫存預計狀況', '品號供需', '供需明細'],
    requiredFields: ['料號', '異動類型'],
  },
  {
    type: 'PURR16',
    sheetKeywords: ['PURR16', '採購', '訂單'],
    titleKeywords: ['採購明細', 'PURR16', '採購單明細', '採購報表'],
    requiredFields: ['採購單號', '料號'],
  },
  {
    type: 'PURR25',
    sheetKeywords: ['PURR25', '預交', '廠商', '預計進貨'],
    titleKeywords: ['廠商預交', 'PURR25', '預交資料', '供應商回覆', '廠商預計進貨', '預計進貨表'],
    requiredFields: ['採購單號', '料號'],
  },
  {
    type: 'MOCR10',
    sheetKeywords: ['MOCR10', '製令', '工單'],
    titleKeywords: ['製令', 'MOCR10', '製造命令', '工單', '製令資料', '製令明細'],
    requiredFields: ['製令號碼', '產品料號'],
  },
];

const FILE_NAME_REPORT_MAP: Record<string, ReportType> = {
  BOMR02: 'BOMR02',
  INVR17: 'INVR17',
  INVR18: 'INVR17',
  LRPR05: 'LRPR05',
  PURR16: 'PURR16',
  PURR25: 'PURR25',
  MOCR10: 'MOCR10',
};

export function detectReportType(
  sheetName: string,
  rows: unknown[][],
  fileName: string
): DetectionResult | null {
  const results: DetectionResult[] = [];

  for (const sig of REPORT_SIGNATURES) {
    let score = 0;

    const normFile = fileName.replace(/\s/g, '').toUpperCase();
    for (const [code, type] of Object.entries(FILE_NAME_REPORT_MAP)) {
      if (type === sig.type && normFile.includes(code.toUpperCase())) {
        score += 25;
        break;
      }
    }

    const normSheet = sheetName.replace(/\s/g, '').toUpperCase();
    for (const kw of sig.sheetKeywords) {
      if (normSheet.includes(kw.toUpperCase())) {
        score += 20;
        break;
      }
    }

    const topRows = rows.slice(0, Math.min(15, rows.length));
    for (const row of topRows) {
      const rowText = row.map((c) => String(c ?? '')).join(' ');
      for (const kw of sig.titleKeywords) {
        if (rowText.includes(kw)) {
          score += 15;
          break;
        }
      }
    }

    const fieldMappings = REPORT_FIELD_MAPPINGS[sig.type];
    const { headerRow, mapping, matchCount } = findHeaderRow(
      rows,
      fieldMappings
    );

    if (headerRow >= 0) {
      score += matchCount * 10;

      const requiredMatched = sig.requiredFields.filter((f) =>
        Object.values(mapping).includes(f)
      ).length;
      score += requiredMatched * 15;

      if (requiredMatched === sig.requiredFields.length) {
        score += 20;
      }
    }

    if (score > 20 && headerRow >= 0) {
      results.push({
        reportType: sig.type,
        confidence: score,
        headerRow,
        fieldMapping: mapping,
        sheetName,
      });
    }
  }

  if (results.length === 0) return null;

  results.sort((a, b) => b.confidence - a.confidence);
  return results[0];
}

function findHeaderRow(
  rows: unknown[][],
  fieldMappings: FieldMapping[]
): { headerRow: number; mapping: Record<string, string>; matchCount: number } {
  let bestRow = -1;
  let bestMapping: Record<string, string> = {};
  let bestCount = 0;

  const searchLimit = Math.min(20, rows.length);

  for (let i = 0; i < searchLimit; i++) {
    const row = rows[i];
    if (!row || row.length < 2) continue;

    const mapping: Record<string, string> = {};
    let matchCount = 0;

    for (let colIdx = 0; colIdx < row.length; colIdx++) {
      const cellVal = String(row[colIdx] ?? '').trim();
      if (!cellVal) continue;

      const matched = matchField(cellVal, fieldMappings);
      if (matched) {
        mapping[`col_${colIdx}`] = matched;
        mapping[`${matched}_col`] = String(colIdx);
        mapping[`${matched}_original`] = cellVal;
        matchCount++;
      }
    }

    if (matchCount > bestCount) {
      bestCount = matchCount;
      bestRow = i;
      bestMapping = mapping;
    }
  }

  return { headerRow: bestRow, mapping: bestMapping, matchCount: bestCount };
}
