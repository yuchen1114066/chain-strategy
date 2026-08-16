// 材料送審 Material Submittal — 領域模型
//
// 為什麼要有這一層？
//   工程專案的「材料送審」是採購的前置閘門：材料沒審過就下單，
//   等於賭監造會事後追認。實務上這件事現在靠一張 Excel 總表在管，
//   而 Excel 把「狀態」和「版次」寫在同一格（例：送審中(B版)），
//   導致沒辦法用程式問「哪些材料逾期未審」。
//
// 這個模型做三件 Excel 做不到的事：
//   1. status 與 revision 結構化分離 → 可查詢、可告警
//   2. 候選廠商多筆並存（Excel 用合併儲存格表達）→ candidates 子表
//   3. 送審狀態成為採購閘門的輸入 → procurement-gate.ts
//
// 邊界（重要）：
//   - 這裡不做採購交易本身（下單 / 決標）。只提供閘門判斷介面。
//   - 這裡不建立新的「供應商主檔」。廠商 / 經銷商都指向既有組織主檔，
//     只是掛在不同角色上（見 PartyRole）。

/** 送審狀態 — 由 Excel 自由文字解析而來，不再是自由文字 */
export type SubmittalStatus =
  | "NOT_STARTED" // 未開始
  | "NO_DATA" // 無資料（廠商 / 規格都還沒收集到）
  | "DRAFTING" // 撰寫中（送審文件製作中，尚未送出）
  | "IN_CLARIFICATION" // 釋疑中（需求 / 圖說待業主釋疑）
  | "UNDER_REVIEW" // 送審中（已送出，等監造審查）
  | "REVISION_REQUIRED" // 需修正重送（審查退回）
  | "APPROVED" // 審核通過
  | "REJECTED"; // 退件不予採用

/** 狀態的繁體中文顯示字串 — UI 只讀這裡，不自己拼字 */
export const SUBMITTAL_STATUS_LABEL: Record<SubmittalStatus, string> = {
  NOT_STARTED: "未開始",
  NO_DATA: "無資料",
  DRAFTING: "撰寫中",
  IN_CLARIFICATION: "釋疑中",
  UNDER_REVIEW: "送審中",
  REVISION_REQUIRED: "需修正重送",
  APPROVED: "審核通過",
  REJECTED: "退件",
};

/**
 * 關係人角色 — 鐵律：不可把四種角色壓成同一個「供應商」。
 *
 * 同一家公司可以在 A 案是製造商、在 B 案是經銷商，
 * 所以角色掛在「送審候選」上，不是掛在組織主檔上。
 */
export type PartyRole =
  | "MANUFACTURER" // 廠商 / 製造商
  | "BRAND_OWNER" // 廠牌所有者
  | "QUOTATION_VENDOR" // 報價廠商（開報價單的人）
  | "DISTRIBUTOR"; // 經銷商

export const PARTY_ROLE_LABEL: Record<PartyRole, string> = {
  MANUFACTURER: "廠商",
  BRAND_OWNER: "廠牌",
  QUOTATION_VENDOR: "報價廠商",
  DISTRIBUTOR: "經銷商",
};

/**
 * 送審佐證文件類型。
 *
 * 注意：上傳 ≠ 有效。verificationState 才是效力，kind 只是分類。
 */
export type SubmittalDocumentKind =
  | "CNS_CERTIFICATE" // CNS 正字標記 / 檢驗證明
  | "CE_CERTIFICATE" // CE 認證
  | "PRODUCT_CATALOGUE" // 型錄
  | "TEST_REPORT" // 試驗報告
  | "SPECIFICATION" // 規範 / 規格書
  | "DRAWING" // 圖說
  | "QUOTATION" // 報價單
  | "SUPPLIER_QUALIFICATION" // 廠商資格文件
  | "OTHER";

export const SUBMITTAL_DOCUMENT_KIND_LABEL: Record<SubmittalDocumentKind, string> = {
  CNS_CERTIFICATE: "CNS 證明",
  CE_CERTIFICATE: "CE 認證",
  PRODUCT_CATALOGUE: "產品型錄",
  TEST_REPORT: "試驗報告",
  SPECIFICATION: "規格書",
  DRAWING: "圖說",
  QUOTATION: "報價單",
  SUPPLIER_QUALIFICATION: "廠商資格文件",
  OTHER: "其他",
};

/**
 * 文件查核狀態 — 這是規格 J 的核心：
 * 「上傳佐證不代表該材料就算通過」。預設一律 UPLOADED。
 */
export type DocumentVerificationState =
  | "UPLOADED" // 已上傳，尚未查驗
  | "VERIFIED" // 查驗通過
  | "REJECTED" // 查驗不通過
  | "EXPIRED"; // 證書逾期

export const DOCUMENT_VERIFICATION_LABEL: Record<DocumentVerificationState, string> = {
  UPLOADED: "已上傳（未查驗）",
  VERIFIED: "查驗通過",
  REJECTED: "查驗不通過",
  EXPIRED: "證書逾期",
};

/** 送審單本體 */
export type MaterialSubmittal = {
  id: string;
  /** 專案 — 匯入時由使用者綁定，絕不從試算表自動建立專案主檔 */
  projectRef: string;
  /**
   * WBS / 工作包 — 目前系統尚無 WBS 主檔，故為可空的代碼欄位。
   * WBS 模組上線後改為外鍵，不需要改動送審單語意。
   */
  wbsCode?: string | null;
  workPackageCode?: string | null;

  /** 送審類別（例：照明系統 / 配電盤）— 來自總表 C 欄 */
  materialCategory: string;
  /** 預定送審完成日 — 總表 A 欄，Excel 序號已轉真實日期 */
  plannedSubmissionDate?: string | null;
  /** 資料取得日期 — 總表 B 欄 */
  informationObtainedDate?: string | null;
  /** 實際送審日 — 總表沒有這欄，由後續作業填入 */
  actualSubmissionDate?: string | null;

  status: SubmittalStatus;
  /** 目前版次（例：A / B / 0 / 0A） */
  currentRevision?: string | null;
  /** 已核可版次 — 「完成0版進0A版」這種情境下 = 0 */
  approvedRevision?: string | null;
  /** 在途版次 — 上例 = 0A */
  pendingRevision?: string | null;

  responsibleUserRef?: string | null;
  technicalSpecification?: string | null;
  requiredDocumentKinds: SubmittalDocumentKind[];
  reviewResult?: string | null;
  approvalDate?: string | null;

  /**
   * 原始狀態文字 — 永遠保留。
   * 解析器再聰明也可能誤判，稽核時要能回到人寫的那句話。
   */
  rawStatusText?: string | null;
  notes?: string | null;

  /** 來源列範圍（合併儲存格群組），供匯入稽核回溯 */
  sourceRowRange?: { start: number; end: number } | null;
};

/** 送審版次歷程 */
export type MaterialSubmittalRevision = {
  id: string;
  submittalId: string;
  /** 版次代碼，保留原始寫法（0 / 0A / A / B），不強制轉數字 */
  revisionCode: string;
  status: SubmittalStatus;
  submittedDate?: string | null;
  resultDate?: string | null;
  reviewResult?: string | null;
  remarks?: string | null;
};

/**
 * 送審候選廠商。
 *
 * Excel 用合併儲存格表達「一個送審類別、多個候選廠商」，
 * 例如泵浦有兩家暫定廠商。攤平成子表後才問得出
 * 「哪些送審單到現在還只有暫定廠商」。
 */
export type MaterialSubmittalCandidate = {
  id: string;
  submittalId: string;
  /** 廠商（製造商）— 總表 E 欄 */
  manufacturerName?: string | null;
  /** 廠牌 — 總表 F 欄 */
  brandName?: string | null;
  /** 經銷商 — 總表 H 欄。原始的 "X" 佔位符會被正規化成 null */
  distributorName?: string | null;
  /** 材料說明 — 總表 G 欄 */
  materialDescription?: string | null;
  /** 是否為暫定廠商（原文標記「(暫)」） */
  isProvisional: boolean;
  /** 是否為最終選定廠商 — 匯入時一律 false，由人工決定 */
  isSelected: boolean;
  sourceRow?: number | null;
};

/** 送審佐證文件 */
export type MaterialSubmittalDocument = {
  id: string;
  submittalId: string;
  revisionId?: string | null;
  kind: SubmittalDocumentKind;
  title: string;
  fileRef?: string | null;
  verificationState: DocumentVerificationState;
  issuedDate?: string | null;
  expiryDate?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  remarks?: string | null;
};

/** 送審單 + 其子表的聚合視圖（UI / 預覽用） */
export type MaterialSubmittalAggregate = {
  submittal: MaterialSubmittal;
  candidates: MaterialSubmittalCandidate[];
  revisions: MaterialSubmittalRevision[];
  documents: MaterialSubmittalDocument[];
};
