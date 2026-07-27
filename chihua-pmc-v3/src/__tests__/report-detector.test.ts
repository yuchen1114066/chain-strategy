import { describe, it, expect } from 'vitest';
import { detectReportType } from '../parsers/report-detector';

describe('detectReportType', () => {
  it('detects BOMR02 from header row', () => {
    const rows = [
      ['祺驊實業股份有限公司'],
      ['BOM用料清單 BOMR02'],
      [],
      ['母件料號', '母件品名', '子件料號', '子件品名', '組成用量', '損耗率', '單位', '階層'],
      ['A001', '產品A', 'B001', '零件B', 1, 0, 'PCS', 1],
    ];
    const result = detectReportType('BOM', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('BOMR02');
    expect(result!.headerRow).toBe(3);
  });

  it('detects INVR17 from header row', () => {
    const rows = [
      ['庫存明細報表 INVR17'],
      [],
      ['庫別', '料號', '品名', '庫存量', '可用量', '已分配量', '單位'],
      ['A01', 'M001', '螺絲', 100, 80, 20, 'PCS'],
    ];
    const result = detectReportType('INVR17', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('INVR17');
    expect(result!.headerRow).toBe(2);
  });

  it('detects PURR16 from header row', () => {
    const rows = [
      ['採購明細 PURR16'],
      [],
      ['採購單號', '項次', '廠商代號', '廠商簡稱', '料號', '品名', '採購量', '已交量', '未交量'],
      ['PO001', '1', 'V001', '供應商A', 'M001', '螺絲', 100, 50, 50],
    ];
    const result = detectReportType('Sheet1', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('PURR16');
  });

  it('detects MOCR10 from header row', () => {
    const rows = [
      ['製令資料 MOCR10'],
      [],
      ['製令號碼', '產品料號', '產品品名', '預計產量', '已完工量', '未完工量', '預計開工日', '需求日期', '狀態'],
    ];
    const result = detectReportType('MOCR10', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('MOCR10');
  });

  it('detects PURR25 from header row', () => {
    const rows = [
      ['廠商預交資料 PURR25'],
      [],
      ['採購單號', '項次', '廠商代號', '廠商簡稱', '料號', '品名', '未交量', '預交日期', '最新回覆日'],
    ];
    const result = detectReportType('PURR25', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('PURR25');
  });

  it('detects LRPR05 from header row', () => {
    const rows = [
      ['品號供需明細表'],
      [],
      ['品號', '品名', '規格', '單位', '日期', '異動別', '庫別', '庫別名稱', '異動數量', '預計結存', '結存<安全存量', '備註'],
    ];
    const result = detectReportType('LRPR05', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('LRPR05');
  });

  it('returns null for unrecognizable data', () => {
    const rows = [
      ['Some random data'],
      ['col1', 'col2', 'col3'],
      [1, 2, 3],
    ];
    const result = detectReportType('Sheet1', rows, 'test.xlsx');
    expect(result).toBeNull();
  });

  it('handles ERP headers with company info before real headers', () => {
    const rows = [
      ['祺驊實業股份有限公司'],
      ['報表名稱: BOM用料清單'],
      ['查詢條件: 全部'],
      ['列印日期: 2024/01/15'],
      [],
      ['母件料號', '母件品名', '子件料號', '子件品名', '組成用量', '損耗率', '單位', '階層'],
      ['A001', '產品A', 'B001', '零件B', 1, 0, 'PCS', 1],
    ];
    const result = detectReportType('BOMR02', rows, 'test.xlsx');
    expect(result).not.toBeNull();
    expect(result!.reportType).toBe('BOMR02');
    expect(result!.headerRow).toBe(5);
  });
});
