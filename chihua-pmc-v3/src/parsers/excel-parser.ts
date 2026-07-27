import * as XLSX from 'xlsx';
import type {
  ReportType,
  ParseResult,
  ImportError,
  BomItem,
  Inventory,
  PurchaseOrder,
  SupplierPromise,
  ManufacturingOrder,
  ProjectedInventory,
} from '../types/models';
import { detectReportType } from './report-detector';
import { parseNumber, parseDate, preserveString } from '../utils/data-utils';

export interface ExcelParseOptions {
  onProgress?: (percent: number, message: string) => void;
}

export async function parseExcelFile(
  file: File,
  opts?: ExcelParseOptions
): Promise<ParseResult<unknown>[]> {
  opts?.onProgress?.(5, '讀取檔案中...');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });

  const results: ParseResult<unknown>[] = [];

  for (let si = 0; si < workbook.SheetNames.length; si++) {
    const sheetName = workbook.SheetNames[si];
    const sheet = workbook.Sheets[sheetName];

    opts?.onProgress?.(
      10 + (si / workbook.SheetNames.length) * 20,
      `分析工作表：${sheetName}`
    );

    const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: true,
    }) as unknown[][];

    if (rows.length < 2) continue;

    const detection = detectReportType(sheetName, rows, file.name);
    if (!detection) continue;

    opts?.onProgress?.(
      30 + (si / workbook.SheetNames.length) * 60,
      `解析${detection.reportType}資料...`
    );

    const result = parseDetectedReport(
      detection.reportType,
      rows,
      detection.headerRow,
      detection.fieldMapping,
      sheetName,
      file.name,
      opts
    );

    results.push(result);
  }

  opts?.onProgress?.(100, '完成');
  return results;
}

function getColIndex(mapping: Record<string, string>, fieldName: string): number {
  const colStr = mapping[`${fieldName}_col`];
  if (colStr === undefined) return -1;
  return parseInt(colStr, 10);
}

function getCellValue(row: unknown[], colIdx: number): unknown {
  if (colIdx < 0 || colIdx >= row.length) return '';
  return row[colIdx];
}

function forwardFillGroupedColumns(
  dataRows: unknown[][],
  mapping: Record<string, string>,
  fields: string[]
): void {
  const colIndices = fields.map((f) => {
    const colStr = mapping[`${f}_col`];
    return colStr !== undefined ? parseInt(colStr, 10) : -1;
  });
  const lastValues: (unknown)[] = colIndices.map(() => '');
  for (const row of dataRows) {
    if (!row) continue;
    for (let j = 0; j < colIndices.length; j++) {
      const ci = colIndices[j];
      if (ci < 0) continue;
      const val = ci < row.length ? row[ci] : '';
      if (val !== '' && val !== null && val !== undefined) {
        lastValues[j] = val;
      } else if (lastValues[j]) {
        row[ci] = lastValues[j];
      }
    }
  }
}

function parseDetectedReport(
  reportType: ReportType,
  rows: unknown[][],
  headerRow: number,
  fieldMapping: Record<string, string>,
  sheetName: string,
  fileName: string,
  opts?: ExcelParseOptions
): ParseResult<unknown> {
  const dataRows = rows.slice(headerRow + 1);

  if (reportType === 'PURR25') {
    forwardFillGroupedColumns(dataRows, fieldMapping, ['廠商代號', '廠商簡稱']);
  }

  const errors: ImportError[] = [];
  const data: unknown[] = [];
  let successCount = 0;
  let warningCount = 0;
  let failedCount = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || row.every((c) => c === '' || c === null || c === undefined))
      continue;

    if (i % 100 === 0) {
      opts?.onProgress?.(
        30 + (i / dataRows.length) * 60,
        `處理第 ${i + 1} / ${dataRows.length} 筆...`
      );
    }

    const sourceRow = headerRow + 1 + i + 1;
    const rawData: Record<string, unknown> = {};
    row.forEach((v, ci) => {
      rawData[`col_${ci}`] = v;
    });

    try {
      const rowErrors: ImportError[] = [];
      const parsed = parseRow(
        reportType,
        row,
        fieldMapping,
        sourceRow,
        fileName,
        sheetName,
        rawData,
        rowErrors
      );

      if (parsed) {
        data.push(parsed);
        if (rowErrors.length > 0) {
          warningCount++;
          errors.push(...rowErrors);
        } else {
          successCount++;
        }
      } else {
        // key fields missing — likely subtotal, group header, or non-data row; skip silently
      }
    } catch (e) {
      failedCount++;
      errors.push({
        row: sourceRow,
        field: '',
        value: null,
        message: `解析錯誤: ${e instanceof Error ? e.message : String(e)}`,
        severity: 'error',
      });
    }
  }

  return {
    reportType,
    sheetName,
    headerRow,
    fieldMapping,
    data,
    errors,
    totalRows: dataRows.filter(
      (r) => r && !r.every((c) => c === '' || c === null || c === undefined)
    ).length,
    successRows: successCount,
    warningRows: warningCount,
    failedRows: failedCount,
  };
}

function parseRow(
  reportType: ReportType,
  row: unknown[],
  mapping: Record<string, string>,
  sourceRow: number,
  fileName: string,
  _sheetName: string,
  rawData: Record<string, unknown>,
  errors: ImportError[]
): unknown | null {
  const g = (field: string) => getCellValue(row, getColIndex(mapping, field));
  const s = (field: string) => preserveString(g(field));
  const n = (field: string) => {
    const val = g(field);
    const num = parseNumber(val);
    if (val !== '' && val !== null && val !== undefined && isNaN(Number(String(val).replace(/,/g, '').trim())) && String(val).trim() !== '') {
      errors.push({ row: sourceRow, field, value: val, message: `數值轉換警告: "${val}"`, severity: 'warning' });
    }
    return num;
  };
  const d = (field: string) => {
    const val = g(field);
    const date = parseDate(val);
    return date;
  };

  const base = { _sourceReport: reportType, _sourceRow: sourceRow, _sourceFile: fileName, _rawData: rawData };

  switch (reportType) {
    case 'BOMR02': {
      const parentMaterialNo = s('母件料號');
      const componentMaterialNo = s('子件料號');
      if (!parentMaterialNo && !componentMaterialNo) return null;
      const levelStr = s('階層');
      if (levelStr === '0' || levelStr === '.0') return null;
      return {
        parentMaterialNo,
        parentMaterialName: s('母件品名'),
        componentMaterialNo,
        componentName: s('子件品名'),
        quantityPer: n('組成用量'),
        scrapRate: n('損耗率'),
        unit: s('單位'),
        bomLevel: n('階層'),
        ...base,
      } satisfies BomItem;
    }

    case 'INVR17': {
      const materialNo = s('料號');
      if (!materialNo) return null;
      const firstCell = String(row[0] ?? '').trim();
      if (firstCell.includes('小計') || firstCell.includes('會計科目')) return null;
      return {
        warehouse: s('庫別'),
        materialNo,
        materialName: s('品名'),
        quantity: n('庫存量'),
        availableQuantity: n('可用量'),
        allocatedQuantity: n('已分配量'),
        unit: s('單位'),
        lotNo: s('批號'),
        ...base,
      } satisfies Inventory;
    }

    case 'LRPR05': {
      const materialNo = s('料號');
      if (!materialNo) return null;

      const transactionType = s('異動類型');
      const dateVal = d('日期') || d('需求日期') || d('供給日期');
      const qty = n('異動數量');
      const docNo = s('單據號碼') || s('備註');

      const isSupply = /進貨|入庫|供給|採購|生產/.test(transactionType);
      const isDemand = /領用|需求|扣帳|出庫|銷售/.test(transactionType);

      return {
        materialNo,
        materialName: s('品名'),
        transactionType,
        documentNo: docNo,
        demandDate: isDemand ? dateVal : '',
        supplyDate: isSupply ? dateVal : (isDemand ? '' : dateVal),
        demandQuantity: isDemand ? qty : 0,
        supplyQuantity: isSupply ? qty : 0,
        projectedQuantity: n('預計量'),
        ...base,
      } satisfies ProjectedInventory;
    }

    case 'PURR16': {
      const poNo = s('採購單號');
      const materialNo = s('料號');
      if (!poNo && !materialNo) return null;
      return {
        poNo,
        poLine: s('項次'),
        supplierNo: s('廠商代號'),
        supplierName: s('廠商簡稱'),
        materialNo,
        materialName: s('品名'),
        specification: s('規格'),
        unit: s('單位'),
        orderQuantity: n('採購量'),
        receivedQuantity: n('已交量'),
        openQuantity: n('未交量'),
        orderDate: d('採購日期'),
        expectedDate: d('預交日期'),
        status: s('狀態'),
        buyer: s('採購人員'),
        ...base,
      } satisfies PurchaseOrder;
    }

    case 'PURR25': {
      const poNo = s('採購單號');
      const materialNo = s('料號');
      if (!poNo && !materialNo) return null;
      return {
        poNo,
        poLine: s('項次'),
        supplierNo: s('廠商代號'),
        supplierName: s('廠商簡稱'),
        materialNo,
        materialName: s('品名'),
        openQuantity: n('未交量'),
        promisedDate: d('預交日期'),
        latestPromiseDate: d('最新回覆日'),
        remark: s('備註'),
        orderQuantity: n('採購量'),
        receivedQuantity: n('已交量'),
        ...base,
      } satisfies SupplierPromise;
    }

    case 'MOCR10': {
      const moNo = s('製令號碼');
      const productNo = s('產品料號');
      if (!moNo && !productNo) return null;
      return {
        moNo,
        productNo,
        productName: s('產品品名'),
        plannedQuantity: n('預計產量'),
        completedQuantity: n('已完工量'),
        openQuantity: n('未完工量'),
        plannedStartDate: d('預計開工日'),
        requiredDate: d('需求日期'),
        status: s('狀態'),
        ...base,
      } satisfies ManufacturingOrder;
    }

    default:
      return null;
  }
}
