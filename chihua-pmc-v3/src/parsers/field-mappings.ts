export interface FieldMapping {
  standard: string;
  aliases: string[];
}

function normalize(s: string): string {
  return s
    .replace(/[\r\n\t]/g, '')
    .replace(/[\s　]+/g, '')
    .replace(/[（-），：；]/g, '')
    .trim();
}

export function matchField(
  header: string,
  mappings: FieldMapping[]
): string | null {
  const norm = normalize(header);
  for (const m of mappings) {
    if (normalize(m.standard) === norm) return m.standard;
    for (const alias of m.aliases) {
      if (normalize(alias) === norm) return m.standard;
    }
  }
  return null;
}

export const BOMR02_FIELDS: FieldMapping[] = [
  { standard: '母件料號', aliases: ['母件品號', '父階料號', '父件料號', '母件品號/Mother Item No', '主件品號'] },
  { standard: '母件品名', aliases: ['母件名稱', '父階品名', '父件品名'] },
  { standard: '子件料號', aliases: ['子件品號', '子階料號', '元件料號', '子件品號/Component Item No', '元件品號'] },
  { standard: '子件品名', aliases: ['子件名稱', '子階品名', '元件品名'] },
  { standard: '組成用量', aliases: ['用量', '基本用量', '每單位用量', '組成數量'] },
  { standard: '損耗率', aliases: ['損耗比率', '報廢率', '損耗%', '損耗率%'] },
  { standard: '單位', aliases: ['計量單位', '庫存單位'] },
  { standard: '階層', aliases: ['BOM階', 'BOM階層', '層級', '展階', '階次'] },
  { standard: '底數', aliases: [] },
  { standard: '規格', aliases: [] },
  { standard: '屬性', aliases: ['材料型態'] },
  { standard: '生效日期', aliases: [] },
  { standard: '失效日期', aliases: [] },
];

export const INVR17_FIELDS: FieldMapping[] = [
  { standard: '庫別', aliases: ['倉庫', '庫房', '倉別', '庫房代碼'] },
  { standard: '料號', aliases: ['品號', '物料編號', '品號/Item No'] },
  { standard: '品名', aliases: ['物料名稱', '名稱', '品名/Item Name'] },
  { standard: '規格', aliases: ['規格/Specification'] },
  { standard: '庫存量', aliases: ['庫存數量', '數量', '帳面數量', '結存數量'] },
  { standard: '可用量', aliases: ['可用數量', '可用庫存'] },
  { standard: '已分配量', aliases: ['分配量', '已分配數量', '預約量'] },
  { standard: '單位', aliases: ['計量單位', '庫存單位'] },
  { standard: '批號', aliases: ['批次', 'LOT', '批號/Lot No'] },
  { standard: '庫別名稱', aliases: ['倉庫名稱'] },
];

export const LRPR05_FIELDS: FieldMapping[] = [
  { standard: '料號', aliases: ['品號', '物料編號'] },
  { standard: '品名', aliases: ['物料名稱', '名稱'] },
  { standard: '規格', aliases: [] },
  { standard: '單位', aliases: ['計量單位'] },
  { standard: '日期', aliases: ['需求日期', '供給日期', '需求日', '供給日', '預計日'] },
  { standard: '異動類型', aliases: ['來源型態', '單據類型', '類型', '型態', '異動別', '供需型態'] },
  { standard: '庫別', aliases: ['倉庫'] },
  { standard: '庫別名稱', aliases: ['倉庫名稱'] },
  { standard: '異動數量', aliases: ['需求量', '供給量', '需求數量', '供給數量', '數量', '扣帳數量', '入庫數量'] },
  { standard: '預計量', aliases: ['預計數量', '預估結存', '預計庫存', '結存量', '預計結存', '結存數量'] },
  { standard: '結存低於安全', aliases: ['結存<安全存量', '低於安全存量'] },
  { standard: '備註', aliases: ['說明', '附註', '摘要'] },
  { standard: '單據號碼', aliases: ['單號', '來源單號', '文件號碼'] },
];

export const MOCR11_FIELDS: FieldMapping[] = [
  { standard: '領料日期', aliases: ['發料日期', '出庫日期'] },
  { standard: '領料單號', aliases: ['發料單號'] },
  { standard: '廠別', aliases: ['工廠'] },
  { standard: '生產線別', aliases: ['線別'] },
  { standard: '材料品號', aliases: ['品號', '料號', '物料編號'] },
  { standard: '領料數量', aliases: ['發料數量', '出庫數量'] },
  { standard: '製令單號', aliases: ['製令號碼', '工單號碼'] },
  { standard: '批號', aliases: [] },
];

export const PURR16_FIELDS: FieldMapping[] = [
  { standard: '採購單號', aliases: ['訂單單號', '採購單別-單號', '單號', '採購單別'] },
  { standard: '項次', aliases: ['項目', '序號', '採購序'] },
  { standard: '廠商代號', aliases: ['供應商代號', '廠商編號', '供應商編號'] },
  { standard: '廠商簡稱', aliases: ['供應商名稱', '廠商名稱', '供應商簡稱', '簡稱'] },
  { standard: '料號', aliases: ['品號', '物料編號', '採購品號', '品    號'] },
  { standard: '品名', aliases: ['物料名稱', '名稱', '採購品名', '品    名'] },
  { standard: '規格', aliases: ['規    格'] },
  { standard: '單位', aliases: ['計量單位', '採購單位'] },
  { standard: '採購量', aliases: ['採購數量', '訂單數量', '訂購量', '原幣採購量'] },
  { standard: '已交量', aliases: ['已交數量', '已收數量', '已驗收量', '已收量'] },
  { standard: '未交量', aliases: ['未交數量', '未收數量', '餘額', '尚未交量'] },
  { standard: '採購日期', aliases: ['訂單日期', '下單日期'] },
  { standard: '預交日期', aliases: ['預計交期', '交貨日期', '預計交貨日', '預交日'] },
  { standard: '狀態', aliases: ['單據狀態', '訂單狀態'] },
  { standard: '採購人員', aliases: ['採購員', '請購人', '負責人'] },
  { standard: '急料', aliases: [] },
  { standard: '單價', aliases: ['單    價'] },
  { standard: '金額', aliases: ['金    額'] },
  { standard: '請購單號', aliases: [] },
];

export const PURR25_FIELDS: FieldMapping[] = [
  { standard: '採購單號', aliases: ['訂單單號', '採購單別-單號', '單號'] },
  { standard: '項次', aliases: ['項目', '序號'] },
  { standard: '廠商代號', aliases: ['供應商代號', '廠商編號'] },
  { standard: '廠商簡稱', aliases: ['供應商名稱', '廠商名稱', '供應商簡稱'] },
  { standard: '料號', aliases: ['品號', '物料編號'] },
  { standard: '品名', aliases: ['物料名稱', '名稱'] },
  { standard: '未交量', aliases: ['未交數量', '未收數量', '餘額'] },
  { standard: '預交日期', aliases: ['預計交期', '交貨日期', '廠商回覆交期', '預交日'] },
  { standard: '最新回覆日', aliases: ['最新回覆交期', '最近回覆日', '回覆日期'] },
  { standard: '備註', aliases: ['說明', '附註', '摘要'] },
  { standard: '採購日期', aliases: ['訂單日期', '下單日期'] },
  { standard: '規格', aliases: [] },
  { standard: '採購量', aliases: ['採購數量', '訂單數量'] },
  { standard: '已交量', aliases: ['已交數量', '已收數量'] },
  { standard: '待驗中量', aliases: [] },
  { standard: '單位', aliases: ['計量單位'] },
  { standard: '採購人員', aliases: ['採購員'] },
];

export const MOCR10_FIELDS: FieldMapping[] = [
  { standard: '製令號碼', aliases: ['製令單號', '製令號', '工單號碼', '工單號', '製令單別-單號', '製令編號'] },
  { standard: '產品料號', aliases: ['產品品號', '料號', '品號'] },
  { standard: '產品品名', aliases: ['品名', '產品名稱', '名稱'] },
  { standard: '預計產量', aliases: ['計劃量', '計畫量', '預計數量', '生產數量'] },
  { standard: '已完工量', aliases: ['完工數量', '已完成量', '已生產量', '完工量'] },
  { standard: '未完工量', aliases: ['待完工量', '未完成量', '欠數', '未生產量'] },
  { standard: '預計開工日', aliases: ['開工日期', '計劃開工日', '預計開工日期', '預計開工'] },
  { standard: '需求日期', aliases: ['需求日', '預計完工日', '完工日期', '預計完工'] },
  { standard: '狀態', aliases: ['製令狀態', '工單狀態', '狀態碼'] },
  { standard: '確認碼', aliases: [] },
  { standard: '開單日期', aliases: [] },
  { standard: '急料', aliases: [] },
  { standard: '入庫庫別', aliases: [] },
  { standard: '備註', aliases: ['說明'] },
];

export const REPORT_FIELD_MAPPINGS: Record<string, FieldMapping[]> = {
  BOMR02: BOMR02_FIELDS,
  INVR17: INVR17_FIELDS,
  LRPR05: LRPR05_FIELDS,
  PURR16: PURR16_FIELDS,
  PURR25: PURR25_FIELDS,
  MOCR10: MOCR10_FIELDS,
  MOCR11: MOCR11_FIELDS,
};
