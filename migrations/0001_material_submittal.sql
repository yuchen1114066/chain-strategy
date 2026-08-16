-- ============================================================
-- 0001 — 材料送審 Material Submittal + 廠商報價 + 數量計算佐證
--
-- 這個專案沒有 Alembic / ORM migration 工具，既有慣例是手寫 .sql
-- （見 erp-schema.sql / supabase-schema.sql）。此處沿用同一套慣例，
-- 額外加上 migration 版本表，讓後續異動有先後順序可循。
--
-- 目標資料庫：PostgreSQL 15+（含 18）
-- 冪等：整份可重複執行
-- ============================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 1. 品牌主檔
--
-- 為什麼品牌要獨立一張表？
--   廠商（法人）和廠牌（商標）不是同一件事：
--   同一家廠商可代理多個廠牌，同一個廠牌也可能由多家經銷。
--   壓成同一個「供應商」欄位之後，就再也分不出
--   「這個廠牌有沒有送審過」和「這家廠商有沒有送審過」。
--
-- 組織（廠商 / 經銷商 / 報價廠商）沿用既有的 erp_suppliers 主檔，
-- 不另建新的組織主檔 —— 避免同一家公司在系統裡有兩個身分。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_brands (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  -- 品牌所屬廠商（可空：資料初期常常只知道廠牌不知道法人）
  owner_supplier_id UUID REFERENCES erp_suppliers(id),
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 2. 關係人角色
--
-- 規格 I：Manufacturer / Brand / Quotation Vendor / Distributor
-- 四種角色不可壓成同一個 Supplier。
-- 角色掛在「關聯」上而非主檔上，因為同一家公司
-- 在 A 案是製造商、在 B 案可能只是經銷商。
-- ============================================================
DO $$ BEGIN
  CREATE TYPE erp_party_role AS ENUM (
    'MANUFACTURER',      -- 廠商 / 製造商
    'BRAND_OWNER',       -- 廠牌所有者
    'QUOTATION_VENDOR',  -- 報價廠商
    'DISTRIBUTOR'        -- 經銷商
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE erp_submittal_status AS ENUM (
    'NOT_STARTED',       -- 未開始
    'NO_DATA',           -- 無資料
    'DRAFTING',          -- 撰寫中
    'IN_CLARIFICATION',  -- 釋疑中
    'UNDER_REVIEW',      -- 送審中
    'REVISION_REQUIRED', -- 需修正重送
    'APPROVED',          -- 審核通過
    'REJECTED'           -- 退件
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE erp_document_verification AS ENUM (
    'UPLOADED',  -- 已上傳，未查驗
    'VERIFIED',  -- 查驗通過
    'REJECTED',  -- 查驗不通過
    'EXPIRED'    -- 證書逾期
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- 3. 材料送審單
--
-- wbs_code / work_package_code 目前是可空的文字欄位：
-- 本系統尚未建立 WBS 主檔，等 WBS 模組上線再升級為外鍵，
-- 屆時送審單的語意不需要改動。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_material_submittals (
  id                        UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project_ref               TEXT NOT NULL,
  wbs_code                  TEXT,
  work_package_code         TEXT,

  material_category         TEXT NOT NULL,
  planned_submission_date   DATE,
  information_obtained_date DATE,
  actual_submission_date    DATE,

  status                    erp_submittal_status NOT NULL DEFAULT 'NOT_STARTED',
  current_revision          TEXT,
  approved_revision         TEXT,
  pending_revision          TEXT,

  responsible_user_ref      TEXT,
  technical_specification   TEXT,
  required_document_kinds   TEXT[] NOT NULL DEFAULT '{}',
  review_result             TEXT,
  approval_date             DATE,

  -- 解析前的原始文字永遠保留，稽核時要能回到人寫的那句話
  raw_status_text           TEXT,
  notes                     TEXT,
  source_row_start          INTEGER,
  source_row_end            INTEGER,
  import_batch_id           TEXT,

  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (project_ref, material_category)
);
CREATE INDEX IF NOT EXISTS idx_submittal_project ON erp_material_submittals (project_ref);
CREATE INDEX IF NOT EXISTS idx_submittal_status  ON erp_material_submittals (status);
-- 逾期查詢：預定完成日 + 未核可
CREATE INDEX IF NOT EXISTS idx_submittal_overdue
  ON erp_material_submittals (planned_submission_date)
  WHERE status <> 'APPROVED';

-- ============================================================
-- 4. 送審版次歷程
-- revision_code 保留原始寫法（0 / 0A / A / B），不強轉數字：
-- 「0A 版」這種寫法在工程實務上有意義，轉成數字就丟失了。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_material_submittal_revisions (
  id             UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  submittal_id   UUID NOT NULL REFERENCES erp_material_submittals(id) ON DELETE CASCADE,
  revision_code  TEXT NOT NULL,
  status         erp_submittal_status NOT NULL,
  submitted_date DATE,
  result_date    DATE,
  review_result  TEXT,
  remarks        TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (submittal_id, revision_code)
);
CREATE INDEX IF NOT EXISTS idx_submittal_rev ON erp_material_submittal_revisions (submittal_id);

-- ============================================================
-- 5. 送審候選廠商
--
-- Excel 用合併儲存格表達「一個送審類別、多個候選廠商」。
-- 攤平成子表後才問得出「哪些送審單到現在還只有暫定廠商」。
--
-- 三個角色分開存，不共用同一個 supplier_id 欄位。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_material_submittal_candidates (
  id                   UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  submittal_id         UUID NOT NULL REFERENCES erp_material_submittals(id) ON DELETE CASCADE,

  manufacturer_id      UUID REFERENCES erp_suppliers(id),
  brand_id             UUID REFERENCES erp_brands(id),
  distributor_id       UUID REFERENCES erp_suppliers(id),

  -- 匯入當下的原始名稱：主檔比對不到時仍要留下線索，不能靜默丟棄
  manufacturer_name    TEXT,
  brand_name           TEXT,
  distributor_name     TEXT,

  material_description TEXT,
  -- 原文標記「(暫)」→ 暫定廠商
  is_provisional       BOOLEAN NOT NULL DEFAULT false,
  -- 選商是人的決定，匯入一律 false
  is_selected          BOOLEAN NOT NULL DEFAULT false,
  source_row           INTEGER,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_submittal_cand ON erp_material_submittal_candidates (submittal_id);
-- 一張送審單最多一家選定廠商
CREATE UNIQUE INDEX IF NOT EXISTS idx_submittal_selected
  ON erp_material_submittal_candidates (submittal_id)
  WHERE is_selected;

-- ============================================================
-- 6. 送審佐證文件
--
-- 規格 J：上傳 ≠ 有效。verification_state 預設 UPLOADED，
-- 要有人查驗過才會變 VERIFIED。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_material_submittal_documents (
  id                 UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  submittal_id       UUID NOT NULL REFERENCES erp_material_submittals(id) ON DELETE CASCADE,
  revision_id        UUID REFERENCES erp_material_submittal_revisions(id) ON DELETE SET NULL,
  kind               TEXT NOT NULL,  -- CNS_CERTIFICATE / CE_CERTIFICATE / TEST_REPORT ...
  title              TEXT NOT NULL,
  file_ref           TEXT,
  verification_state erp_document_verification NOT NULL DEFAULT 'UPLOADED',
  issued_date        DATE,
  expiry_date        DATE,
  verified_by        TEXT,
  verified_at        TIMESTAMPTZ,
  remarks            TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_submittal_doc ON erp_material_submittal_documents (submittal_id);

-- ============================================================
-- 7. 廠商報價單
--
-- *_declared 是文件上寫的；*_computed 是系統重算的。
-- 兩個都存，因為「對方報的」和「我們算的」不一致本身就是資訊。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_vendor_quotations (
  id                       UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project_ref              TEXT,
  project_name_on_document TEXT,
  vendor_id                UUID REFERENCES erp_suppliers(id),
  vendor_name              TEXT,
  document_title           TEXT,
  quote_date               DATE,
  site_location            TEXT,
  project_code             TEXT,
  account_code             TEXT,
  currency                 TEXT NOT NULL DEFAULT 'TWD',

  subtotal_declared        NUMERIC(16,4),
  tax_declared             NUMERIC(16,4),
  total_declared           NUMERIC(16,4),
  subtotal_computed        NUMERIC(16,4) NOT NULL,
  total_computed           NUMERIC(16,4) NOT NULL,
  tax_rate_implied         NUMERIC(10,6),
  -- 系統重算與文件是否一致；false 代表要人看
  subtotal_matches         BOOLEAN NOT NULL DEFAULT false,
  total_matches            BOOLEAN NOT NULL DEFAULT false,

  source_sheet             TEXT,
  import_batch_id          TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quotation_project ON erp_vendor_quotations (project_ref);

CREATE TABLE IF NOT EXISTS erp_vendor_quotation_lines (
  id                   UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  quotation_id         UUID NOT NULL REFERENCES erp_vendor_quotations(id) ON DELETE CASCADE,
  item_code            TEXT,
  description          TEXT NOT NULL,
  unit                 TEXT,
  quantity             NUMERIC(16,4),
  unit_price           NUMERIC(16,4),
  line_amount_declared NUMERIC(16,4),
  line_amount_computed NUMERIC(16,4),
  amount_matches       BOOLEAN NOT NULL DEFAULT false,
  -- 分類標題列（只有標題沒有數量單價）不參與加總
  is_section_header    BOOLEAN NOT NULL DEFAULT false,

  -- 技術註記：原文保留 + 結構化欄位（規格 F）
  technical_note_raw   TEXT,
  certifications       TEXT[] NOT NULL DEFAULT '{}',
  standards            TEXT[] NOT NULL DEFAULT '{}',
  materials            TEXT[] NOT NULL DEFAULT '{}',
  dimensions           TEXT[] NOT NULL DEFAULT '{}',
  origins              TEXT[] NOT NULL DEFAULT '{}',

  source_row           INTEGER,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quotation_line ON erp_vendor_quotation_lines (quotation_id);
-- 「哪些報價項目需要 CE / CNS 佐證」→ 送審佐證需求對應
CREATE INDEX IF NOT EXISTS idx_quotation_line_cert
  ON erp_vendor_quotation_lines USING GIN (certifications);

-- ============================================================
-- 8. 數量計算佐證（圖說證據）
--
-- 規格 E：報價單右側的樓層數量表不是報價資料，是數量來源憑證。
--   報價行 → 數量來源 → 圖號 → 樓層 → 實測數量
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_quantity_takeoffs (
  id                 UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  quotation_id       UUID NOT NULL REFERENCES erp_vendor_quotations(id) ON DELETE CASCADE,
  quotation_line_id  UUID REFERENCES erp_vendor_quotation_lines(id) ON DELETE SET NULL,
  drawing_reference  TEXT,
  fixture_type       TEXT,
  spec_description   TEXT,
  measured_total     NUMERIC(16,4) NOT NULL,
  declared_total     NUMERIC(16,4),
  total_matches      BOOLEAN NOT NULL DEFAULT false,
  -- 與報價行數量是否一致
  quotation_matches  BOOLEAN,
  source_row         INTEGER,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_takeoff_quotation ON erp_quantity_takeoffs (quotation_id);
CREATE INDEX IF NOT EXISTS idx_takeoff_line      ON erp_quantity_takeoffs (quotation_line_id);

CREATE TABLE IF NOT EXISTS erp_quantity_takeoff_floors (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  takeoff_id  UUID NOT NULL REFERENCES erp_quantity_takeoffs(id) ON DELETE CASCADE,
  floor       TEXT NOT NULL,
  quantity    NUMERIC(16,4) NOT NULL,
  UNIQUE (takeoff_id, floor)
);
CREATE INDEX IF NOT EXISTS idx_takeoff_floor ON erp_quantity_takeoff_floors (takeoff_id);

-- ============================================================
-- 9. 採購閘門例外授權（規格 C）
--
-- 沒有「誰放行、為什麼、到什麼時候」，例外就會變成常態，
-- 閘門等於不存在。三個欄位都設成 NOT NULL 是刻意的。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_procurement_gate_exceptions (
  id             UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project_ref    TEXT NOT NULL,
  scope          TEXT NOT NULL CHECK (scope IN ('SUBMITTAL','CATEGORY')),
  scope_ref      TEXT NOT NULL,
  authorized_by  TEXT NOT NULL,
  reason         TEXT NOT NULL,
  authorized_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_until    DATE NOT NULL,
  revoked_at     TIMESTAMPTZ,
  revoked_by     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_exception_authorizer CHECK (length(trim(authorized_by)) > 0),
  CONSTRAINT chk_exception_reason     CHECK (length(trim(reason)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_gate_exception_lookup
  ON erp_procurement_gate_exceptions (project_ref, scope, scope_ref)
  WHERE revoked_at IS NULL;

-- ============================================================
-- 10. 匯入批次稽核
--
-- 規格 K：解析出來的儲存格不可直接寫進正式表。
-- 批次要先 STAGED → 人工確認 CONFIRMED → 才能 COMMITTED。
-- ============================================================
CREATE TABLE IF NOT EXISTS erp_import_batches (
  id            TEXT PRIMARY KEY,
  file_name     TEXT NOT NULL,
  project_ref   TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'STAGED'
                CHECK (status IN ('STAGED','CONFIRMED','COMMITTED','REJECTED')),
  staged_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_by  TEXT,
  confirmed_at  TIMESTAMPTZ,
  committed_at  TIMESTAMPTZ,
  -- 工作表分類結果與驗證訊息原樣保存，供事後稽核
  sheet_report  JSONB,
  issues        JSONB,
  -- 已入庫的批次一定要有確認人
  CONSTRAINT chk_committed_confirmed
    CHECK (status <> 'COMMITTED' OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL))
);

-- ============================================================
-- 11. 採購閘門視圖 — 一眼看出哪些材料擋著採購
-- ============================================================
CREATE OR REPLACE VIEW erp_v_procurement_gate AS
SELECT
  s.id                       AS submittal_id,
  s.project_ref,
  s.material_category,
  s.status,
  s.planned_submission_date,
  s.approved_revision,
  (s.status = 'APPROVED')    AS is_approved,
  EXISTS (
    SELECT 1 FROM erp_procurement_gate_exceptions e
    WHERE e.project_ref = s.project_ref
      AND e.revoked_at IS NULL
      AND e.valid_until >= CURRENT_DATE
      AND ((e.scope = 'SUBMITTAL' AND e.scope_ref = s.id::text)
        OR (e.scope = 'CATEGORY'  AND e.scope_ref = s.material_category))
  )                          AS has_active_exception,
  (s.planned_submission_date < CURRENT_DATE AND s.status <> 'APPROVED') AS is_overdue
FROM erp_material_submittals s;

INSERT INTO schema_migrations (version)
VALUES ('0001_material_submittal')
ON CONFLICT (version) DO NOTHING;
