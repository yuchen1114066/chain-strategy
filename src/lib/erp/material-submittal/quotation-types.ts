// 廠商報價單 Vendor Quotation + 數量計算佐證 Quantity Takeoff — 領域模型
//
// 為什麼報價單金額要「重算」而不是直接信？
//   報價單是廠商給的檔案，小計 / 稅金 / 總計都是對方 Excel 算的。
//   實務上常見：改了數量沒重算金額、稅率打錯、漏加某一行。
//   所以系統一律自己算 quantity × unitPrice，再跟文件上的數字比對，
//   不一致就出 WARNING 讓人看 —— 而不是安靜地採用其中一邊。
//
// 為什麼要有 Takeoff（數量計算）？
//   報價單右側那張「各樓層數量表」不是報價資料，是數量的來源憑證：
//   某盞燈報 127 盞，是因為 B1F 101 + 2F 24 + RF 2。
//   把它建成獨立證據鏈後，數量爭議可以追到圖號與樓層，而不是「廠商說的」。

/** 報價單行的技術註記 — 從備註欄的自由文字結構化出來 */
export type TechnicalNote = {
  /** 原文永遠保留 */
  raw: string;
  /** 認證（例：CE / CNS） */
  certifications: string[];
  /** 標準 / 規範編號（例：NFC17-102） */
  standards: string[];
  /** 材質 / 表面處理（例：SUS304） */
  materials: string[];
  /** 尺寸描述 */
  dimensions: string[];
  /** 產地 / 來源 */
  origins: string[];
  /** 沒有被任何規則分類到的殘餘文字 — 不丟掉 */
  unclassified: string[];
};

/** 金額比對結果 */
export type AmountReconciliation = {
  /** 系統重算值 */
  computed: number;
  /** 文件上寫的值（可能不存在） */
  declared?: number | null;
  /** computed - declared */
  difference?: number | null;
  /** 是否在容差內一致 */
  matches: boolean;
  /** 文件未提供該數字 */
  declaredMissing: boolean;
};

/** 報價單明細行 */
export type VendorQuotationLine = {
  id: string;
  quotationId: string;
  /** 項次 / BOQ 編號（例：壹.一.1 或 四.(一).F.39.1） */
  itemCode?: string | null;
  description: string;
  unit?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  /** 文件上的金額 */
  lineAmountDeclared?: number | null;
  /** 系統重算：quantity × unitPrice */
  lineAmountComputed?: number | null;
  amountReconciliation?: AmountReconciliation | null;
  /**
   * 是否為分類標題列（例：「室內照明」只有標題沒有數量單價）。
   * 標題列不參與金額加總 —— 這是最容易算錯的地方。
   */
  isSectionHeader: boolean;
  technicalNote?: TechnicalNote | null;
  sourceRow: number;
};

/** 廠商報價單 */
export type VendorQuotation = {
  id: string;
  /** 專案 — 匯入時綁定，報價單上抓到的工程名稱只當「建議值」 */
  projectRef?: string | null;
  /** 報價單上寫的工程名稱原文（供人工比對，不自動建專案） */
  projectNameOnDocument?: string | null;
  /** 報價廠商名稱（原文） */
  vendorName?: string | null;
  documentTitle?: string | null;
  quoteDate?: string | null;
  siteLocation?: string | null;
  projectCode?: string | null;
  accountCode?: string | null;
  currency: string;

  /** 文件上的小計 / 稅 / 總計 */
  subtotalDeclared?: number | null;
  taxDeclared?: number | null;
  totalDeclared?: number | null;

  /** 系統重算 */
  subtotalComputed: number;
  totalComputed: number;
  /** 由 subtotal 與 tax 推回的稅率（無稅則為 null） */
  taxRateImplied?: number | null;

  subtotalReconciliation: AmountReconciliation;
  totalReconciliation: AmountReconciliation;

  lines: VendorQuotationLine[];
  sourceSheet: string;
};

/** 單一樓層的數量 */
export type TakeoffFloorQuantity = {
  /** 樓層標籤原文（例：B1F / 1F / RF） */
  floor: string;
  quantity: number;
};

/**
 * 數量計算佐證（圖說證據）。
 *
 * 一筆 takeoff = 一種燈具在某張圖上、各樓層的數量明細。
 */
export type QuantityTakeoff = {
  id: string;
  quotationId: string;
  /** 對應到的報價行 id（比對不到則為 null，並產生 WARNING） */
  quotationLineId?: string | null;
  /** 圖號 / 圖說參照（例：E23~27 照明平面圖） */
  drawingReference?: string | null;
  /** 品項分類（例：吸頂式工事燈） */
  fixtureType?: string | null;
  /** 規格描述 */
  specDescription?: string | null;
  floors: TakeoffFloorQuantity[];
  /** 各樓層加總（系統算的） */
  measuredTotal: number;
  /** 表上 TOTAL 欄寫的數字 */
  declaredTotal?: number | null;
  /** 樓層加總 vs 表上 TOTAL */
  totalReconciliation: AmountReconciliation;
  /** 對應報價行數量 vs measuredTotal */
  quotationReconciliation?: AmountReconciliation | null;
  sourceRow: number;
};
