export interface Material {
  materialNo: string;
  materialName: string;
  specification: string;
  unit: string;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface Inventory {
  warehouse: string;
  materialNo: string;
  materialName: string;
  quantity: number;
  availableQuantity: number;
  allocatedQuantity: number;
  unit: string;
  lotNo: string;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface PurchaseOrder {
  poNo: string;
  poLine: string;
  supplierNo: string;
  supplierName: string;
  materialNo: string;
  materialName: string;
  specification: string;
  unit: string;
  orderQuantity: number;
  receivedQuantity: number;
  openQuantity: number;
  orderDate: string;
  expectedDate: string;
  status: string;
  buyer: string;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface SupplierPromise {
  poNo: string;
  poLine: string;
  supplierNo: string;
  supplierName: string;
  materialNo: string;
  materialName: string;
  openQuantity: number;
  promisedDate: string;
  latestPromiseDate: string;
  remark: string;
  orderQuantity?: number;
  receivedQuantity?: number;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface ManufacturingOrder {
  moNo: string;
  productNo: string;
  productName: string;
  plannedQuantity: number;
  completedQuantity: number;
  openQuantity: number;
  plannedStartDate: string;
  requiredDate: string;
  status: string;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface BomItem {
  parentMaterialNo: string;
  parentMaterialName: string;
  componentMaterialNo: string;
  componentName: string;
  quantityPer: number;
  scrapRate: number;
  unit: string;
  bomLevel: number;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export interface ProjectedInventory {
  materialNo: string;
  materialName: string;
  transactionType: string;
  documentNo: string;
  demandDate: string;
  supplyDate: string;
  demandQuantity: number;
  supplyQuantity: number;
  projectedQuantity: number;
  _sourceReport: string;
  _sourceRow: number;
  _sourceFile: string;
  _rawData: Record<string, unknown>;
}

export type ReportType =
  | 'BOMR02'
  | 'INVR17'
  | 'LRPR05'
  | 'PURR16'
  | 'PURR25'
  | 'MOCR10';

export interface ImportRecord {
  id?: number;
  reportType: ReportType;
  fileName: string;
  sheetName: string;
  headerRow: number;
  totalRows: number;
  successRows: number;
  warningRows: number;
  failedRows: number;
  importTime: string;
  fieldMapping: Record<string, string>;
  errors: ImportError[];
}

export interface ImportError {
  row: number;
  field: string;
  value: unknown;
  message: string;
  severity: 'warning' | 'error';
}

export interface ParseResult<T> {
  reportType: ReportType;
  sheetName: string;
  headerRow: number;
  fieldMapping: Record<string, string>;
  data: T[];
  errors: ImportError[];
  totalRows: number;
  successRows: number;
  warningRows: number;
  failedRows: number;
}

export const REPORT_LABELS: Record<ReportType, string> = {
  BOMR02: 'BOM資料',
  INVR17: '庫存明細',
  LRPR05: '庫存預計狀況',
  PURR16: '採購明細',
  PURR25: '廠商預交資料',
  MOCR10: '製令資料',
};

// ─── Supply-Demand Pegging Models ───

export interface SupplyDemandEntry {
  date: string;
  transactionType: string;
  quantity: number;
  documentNo: string;
  balanceAfter: number;
  sourceReport: string;
  sourceRow: number;
  sourceFile: string;
}

export interface ManufacturingOrderAllocation {
  moNo: string;
  productNo: string;
  productName: string;
  requiredDate: string;
  demandQuantity: number;
  allocatedQuantity: number;
  shortageQuantity: number;
  balanceBefore: number;
  balanceAfter: number;
}

export interface PurchaseOrderAllocation {
  poNo: string;
  poLine: string;
  supplierNo: string;
  supplierName: string;
  materialNo: string;
  openQuantity: number;
  promisedDate: string;
  latestPromiseDate: string;
  allocations: PurchaseOrderMoAllocation[];
  remainingQuantity: number;
  earliestAffectedMo: string;
  isLate: boolean;
}

export interface PurchaseOrderMoAllocation {
  moNo: string;
  allocatedQuantity: number;
  moRequiredDate: string;
}

export interface NextRequiredPo {
  poNo: string;
  poLine: string;
  minimumReceiptQuantity: number;
  latestRequiredReceiptDate: string;
  currentPromisedDate: string;
  delayDays: number;
  affectedManufacturingOrders: string[];
}

export interface MaterialPeggingResult {
  materialNo: string;
  materialName: string;
  unit: string;
  currentStock: number;
  totalAllocated: number;
  unallocatedStock: number;
  supplyDemandLedger: SupplyDemandEntry[];
  moAllocations: ManufacturingOrderAllocation[];
  firstShortageMo: string | null;
  lastFullyMetMo: string | null;
  poAllocations: PurchaseOrderAllocation[];
  nextRequiredPo: NextRequiredPo | null;
}
