import { useState, useCallback } from 'react';
import { queryByMaterialNo } from '../db/database';
import { displayValue } from '../utils/data-utils';
import { computeMaterialPegging } from '../engines/supply-demand-engine';
import type {
  Inventory,
  PurchaseOrder,
  SupplierPromise,
  ManufacturingOrder,
  BomItem,
  ProjectedInventory,
  MaterialPeggingResult,
} from '../types/models';

interface QueryResult {
  materialNo: string;
  inventory: Inventory[];
  purchaseOrders: PurchaseOrder[];
  supplierPromises: SupplierPromise[];
  manufacturingOrders: ManufacturingOrder[];
  bomAsParent: BomItem[];
  bomAsComponent: BomItem[];
  projectedInventory: ProjectedInventory[];
  pegging: MaterialPeggingResult | null;
}

export default function QueryPage() {
  const [searchInput, setSearchInput] = useState('');
  const [results, setResults] = useState<QueryResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const handleSearch = useCallback(async () => {
    const input = searchInput.trim();
    if (!input) return;

    setLoading(true);
    setSearched(true);

    const materialNos = input
      .split(/[,，\s\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const queryResults: QueryResult[] = [];
    for (const materialNo of materialNos) {
      const result = await queryByMaterialNo(materialNo);

      let pegging: MaterialPeggingResult | null = null;
      if (
        result.inventory.length > 0 ||
        result.manufacturingOrders.length > 0 ||
        result.projectedInventory.length > 0
      ) {
        pegging = computeMaterialPegging({
          materialNo,
          inventory: result.inventory,
          purchaseOrders: result.purchaseOrders,
          supplierPromises: result.supplierPromises,
          manufacturingOrders: result.manufacturingOrders,
          projectedInventory: result.projectedInventory,
        });
      }

      queryResults.push({ materialNo, ...result, pegging });
    }

    setResults(queryResults);
    setLoading(false);
  }, [searchInput]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  return (
    <div className="query-page">
      <h2>查詢驗證</h2>

      <div className="search-bar no-print">
        <input
          type="text"
          placeholder="輸入料號（多筆以逗號或空格分隔）"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button className="btn btn-primary" onClick={handleSearch}>
          查詢
        </button>
      </div>

      {loading && <div className="loading">查詢中...</div>}

      {!loading && searched && results.length === 0 && (
        <div className="no-data">查無資料</div>
      )}

      {!loading &&
        results.map((result) => (
          <MaterialResult key={result.materialNo} result={result} />
        ))}
    </div>
  );
}

function MaterialResult({ result }: { result: QueryResult }) {
  const hasAnyData =
    result.inventory.length > 0 ||
    result.purchaseOrders.length > 0 ||
    result.supplierPromises.length > 0 ||
    result.manufacturingOrders.length > 0 ||
    result.bomAsParent.length > 0 ||
    result.bomAsComponent.length > 0 ||
    result.projectedInventory.length > 0;

  const materialName =
    result.inventory[0]?.materialName ||
    result.purchaseOrders[0]?.materialName ||
    result.supplierPromises[0]?.materialName ||
    result.projectedInventory[0]?.materialName ||
    '';

  return (
    <div style={{ marginBottom: 32 }}>
      <h3
        style={{
          fontSize: 16,
          padding: '12px 16px',
          background: '#1a1a2e',
          color: '#fff',
          borderRadius: '6px 6px 0 0',
        }}
      >
        料號：{result.materialNo}
        {materialName && <span style={{ fontWeight: 400, marginLeft: 12 }}>{materialName}</span>}
      </h3>

      {!hasAnyData && <div className="no-data">此料號查無任何資料</div>}

      {hasAnyData && (
        <>
          {result.pegging && <PeggingSummarySection pegging={result.pegging} />}
          {result.pegging && result.pegging.moAllocations.length > 0 && (
            <MoAllocationSection pegging={result.pegging} />
          )}
          {result.pegging && result.pegging.poAllocations.length > 0 && (
            <PoAllocationSection pegging={result.pegging} />
          )}
          {result.pegging && result.pegging.nextRequiredPo && (
            <NextRequiredPoSection pegging={result.pegging} />
          )}
          <InventorySection data={result.inventory} />
          <PurchaseOrderSection data={result.purchaseOrders} />
          <SupplierPromiseSection data={result.supplierPromises} />
          <ManufacturingOrderSection data={result.manufacturingOrders} />
          <BomSection
            asParent={result.bomAsParent}
            asComponent={result.bomAsComponent}
          />
          <ProjectedInventorySection data={result.projectedInventory} />
          {result.pegging && result.pegging.supplyDemandLedger.length > 0 && (
            <SupplyDemandLedgerSection pegging={result.pegging} />
          )}
        </>
      )}
    </div>
  );
}

// ─── NEW: Pegging Summary (Sections A-F, H) ───

function PeggingSummarySection({ pegging }: { pegging: MaterialPeggingResult }) {
  const hasShortage = pegging.firstShortageMo !== null;
  const statusColor = hasShortage ? '#dc3545' : '#28a745';
  const statusText = hasShortage ? '缺料' : '備料充足';

  return (
    <div className="data-section">
      <div className="data-section-header" style={{ background: statusColor, color: '#fff' }}>
        <span>供需扣帳總覽</span>
        <span style={{ fontWeight: 700 }}>{statusText}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 0 }}>
        <SummaryCard label="A. 目前庫存" value={pegging.currentStock} unit={pegging.unit} />
        <SummaryCard label="B. 已分配數量" value={pegging.totalAllocated} unit={pegging.unit} />
        <SummaryCard label="C. 尚未分配庫存" value={pegging.unallocatedStock} unit={pegging.unit} highlight={pegging.unallocatedStock <= 0 ? 'danger' : undefined} />
        <SummaryCard
          label="H. 首次缺料製令"
          textValue={pegging.firstShortageMo || '（無）'}
          highlight={pegging.firstShortageMo ? 'danger' : 'success'}
        />
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  textValue,
  unit,
  highlight,
}: {
  label: string;
  value?: number;
  textValue?: string;
  unit?: string;
  highlight?: 'danger' | 'success';
}) {
  const bg = highlight === 'danger' ? '#fff5f5' : highlight === 'success' ? '#f0fff4' : '#fafafa';
  const color = highlight === 'danger' ? '#dc3545' : highlight === 'success' ? '#28a745' : '#333';
  return (
    <div
      style={{
        padding: '12px 16px',
        borderBottom: '1px solid #eee',
        borderRight: '1px solid #eee',
        background: bg,
      }}
    >
      <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color }}>
        {textValue ?? (
          <>
            {typeof value === 'number' ? value.toLocaleString() : '—'}
            {unit && <span style={{ fontSize: 12, fontWeight: 400, marginLeft: 4 }}>{unit}</span>}
          </>
        )}
      </div>
    </div>
  );
}

// ─── NEW: MO Allocation Table (Sections D-G, H) ───

function MoAllocationSection({ pegging }: { pegging: MaterialPeggingResult }) {
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>G. 庫存扣帳製令清單</span>
        <span>
          <span className="count-badge">{pegging.moAllocations.length} 張製令</span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>順序</th>
              <th>製令號碼</th>
              <th>產品料號</th>
              <th>產品品名</th>
              <th>需求日期</th>
              <th>D. 需求量</th>
              <th>扣帳前結存</th>
              <th>E. 可取得量</th>
              <th>F. 缺料量</th>
              <th>扣帳後結存</th>
            </tr>
          </thead>
          <tbody>
            {pegging.moAllocations.map((alloc, idx) => {
              const isShortage = alloc.shortageQuantity > 0;
              const isFirstShortage = alloc.moNo === pegging.firstShortageMo;
              return (
                <tr
                  key={idx}
                  style={{
                    background: isFirstShortage
                      ? '#fff0f0'
                      : isShortage
                        ? '#fff8f0'
                        : undefined,
                  }}
                >
                  <td>{idx + 1}</td>
                  <td style={{ fontWeight: isFirstShortage ? 700 : 400 }}>
                    {alloc.moNo}
                    {isFirstShortage && (
                      <span style={{ color: '#dc3545', fontSize: 11, marginLeft: 4 }}>
                        首次缺料
                      </span>
                    )}
                  </td>
                  <td>{displayValue(alloc.productNo)}</td>
                  <td>{displayValue(alloc.productName)}</td>
                  <td>{displayValue(alloc.requiredDate)}</td>
                  <td className="number">{alloc.demandQuantity.toLocaleString()}</td>
                  <td className="number">{alloc.balanceBefore.toLocaleString()}</td>
                  <td className="number" style={{ color: '#28a745', fontWeight: 600 }}>
                    {alloc.allocatedQuantity.toLocaleString()}
                  </td>
                  <td
                    className="number"
                    style={{
                      color: isShortage ? '#dc3545' : '#28a745',
                      fontWeight: 700,
                    }}
                  >
                    {isShortage ? alloc.shortageQuantity.toLocaleString() : '0'}
                  </td>
                  <td className="number">{alloc.balanceAfter.toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ fontWeight: 700, background: '#f5f5f5' }}>
              <td colSpan={5}>合計</td>
              <td className="number">
                {pegging.moAllocations.reduce((s, a) => s + a.demandQuantity, 0).toLocaleString()}
              </td>
              <td></td>
              <td className="number" style={{ color: '#28a745' }}>
                {pegging.totalAllocated.toLocaleString()}
              </td>
              <td className="number" style={{ color: '#dc3545' }}>
                {pegging.moAllocations.reduce((s, a) => s + a.shortageQuantity, 0).toLocaleString()}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// ─── NEW: PO Allocation Table (Sections I-M) ───

function PoAllocationSection({ pegging }: { pegging: MaterialPeggingResult }) {
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>M. 採購單供給分配</span>
        <span>
          <span className="count-badge">{pegging.poAllocations.length} 張PO</span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>I. 採購單號</th>
              <th>項次</th>
              <th>廠商</th>
              <th>J. 未交量</th>
              <th>承諾交期</th>
              <th>最新回覆日</th>
              <th>K. 已分配量</th>
              <th>L. 剩餘可用量</th>
              <th>最早影響製令</th>
              <th>是否延遲</th>
              <th>分配明細</th>
            </tr>
          </thead>
          <tbody>
            {pegging.poAllocations.map((po, idx) => {
              const totalAllocated = po.allocations.reduce((s, a) => s + a.allocatedQuantity, 0);
              return (
                <tr key={idx} style={{ background: po.isLate ? '#fff8f0' : undefined }}>
                  <td style={{ fontWeight: 600 }}>{displayValue(po.poNo)}</td>
                  <td>{displayValue(po.poLine)}</td>
                  <td>{displayValue(po.supplierName)}</td>
                  <td className="number">{po.openQuantity.toLocaleString()}</td>
                  <td>{displayValue(po.promisedDate)}</td>
                  <td>{displayValue(po.latestPromiseDate)}</td>
                  <td className="number" style={{ color: '#0056b3', fontWeight: 600 }}>
                    {totalAllocated.toLocaleString()}
                  </td>
                  <td className="number">{po.remainingQuantity.toLocaleString()}</td>
                  <td>{displayValue(po.earliestAffectedMo)}</td>
                  <td style={{ color: po.isLate ? '#dc3545' : '#28a745', fontWeight: 600 }}>
                    {po.isLate ? '延遲' : '正常'}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {po.allocations.length === 0
                      ? '—'
                      : po.allocations
                          .map((a) => `${a.moNo}: ${a.allocatedQuantity}`)
                          .join(', ')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── NEW: Next Required PO (Sections N-R) ───

function NextRequiredPoSection({ pegging }: { pegging: MaterialPeggingResult }) {
  const nrp = pegging.nextRequiredPo;
  if (!nrp) return null;

  const isDelayed = nrp.delayDays > 0;

  return (
    <div className="data-section">
      <div
        className="data-section-header"
        style={{ background: isDelayed ? '#dc3545' : '#17a2b8', color: '#fff' }}
      >
        <span>N. 下一張應進貨 PO</span>
        <span style={{ fontWeight: 700 }}>
          {isDelayed ? `延遲 ${nrp.delayDays} 天` : '交期正常'}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 0 }}>
        <SummaryCard label="N. 採購單號/項次" textValue={`${nrp.poNo} / ${nrp.poLine}`} />
        <SummaryCard label="O. 最低應進貨量" value={nrp.minimumReceiptQuantity} unit={pegging.unit} highlight="danger" />
        <SummaryCard label="P. 最晚應進貨日" textValue={nrp.latestRequiredReceiptDate || '—'} highlight={isDelayed ? 'danger' : undefined} />
        <SummaryCard label="Q. 廠商承諾日" textValue={nrp.currentPromisedDate || '—'} />
        <SummaryCard label="R. 延誤天數" textValue={isDelayed ? `${nrp.delayDays} 天` : '0 天'} highlight={isDelayed ? 'danger' : 'success'} />
      </div>
      {nrp.affectedManufacturingOrders.length > 0 && (
        <div style={{ padding: '8px 16px', fontSize: 13, background: '#fff5f5', borderBottom: '1px solid #eee' }}>
          <strong>受影響製令：</strong>
          {nrp.affectedManufacturingOrders.join(', ')}
        </div>
      )}
    </div>
  );
}

// ─── NEW: Supply-Demand Ledger (time-series) ───

function SupplyDemandLedgerSection({ pegging }: { pegging: MaterialPeggingResult }) {
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>供需時序帳冊 (LRPR05)</span>
        <span>
          <span className="count-badge">{pegging.supplyDemandLedger.length} 筆</span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>日期</th>
              <th>異動類型</th>
              <th>異動數量</th>
              <th>預計結存</th>
              <th>單據/備註</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {pegging.supplyDemandLedger.map((entry, idx) => {
              const isDemand = entry.quantity < 0;
              const isBelowZero = entry.balanceAfter < 0;
              return (
                <tr
                  key={idx}
                  style={{ background: isBelowZero ? '#fff0f0' : undefined }}
                >
                  <td>{displayValue(entry.date)}</td>
                  <td>{displayValue(entry.transactionType)}</td>
                  <td
                    className="number"
                    style={{
                      color: isDemand ? '#dc3545' : '#28a745',
                      fontWeight: 600,
                    }}
                  >
                    {entry.quantity > 0 ? '+' : ''}
                    {entry.quantity.toLocaleString()}
                  </td>
                  <td
                    className="number"
                    style={{
                      fontWeight: 600,
                      color: isBelowZero ? '#dc3545' : undefined,
                    }}
                  >
                    {entry.balanceAfter.toLocaleString()}
                  </td>
                  <td>{displayValue(entry.documentNo)}</td>
                  <td>{entry.sourceRow}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Existing sections (unchanged) ───

function InventorySection({ data }: { data: Inventory[] }) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>各倉庫庫存明細</span>
        <span>
          <span className="count-badge">{data.length} 筆</span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：INVR17
          </span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>庫別</th>
              <th>料號</th>
              <th>品名</th>
              <th>庫存量</th>
              <th>可用量</th>
              <th>已分配量</th>
              <th>單位</th>
              <th>批號</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.warehouse)}</td>
                <td>{displayValue(item.materialNo)}</td>
                <td>{displayValue(item.materialName)}</td>
                <td className="number">{displayValue(item.quantity)}</td>
                <td className="number">{displayValue(item.availableQuantity)}</td>
                <td className="number">{displayValue(item.allocatedQuantity)}</td>
                <td>{displayValue(item.unit)}</td>
                <td>{displayValue(item.lotNo)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PurchaseOrderSection({ data }: { data: PurchaseOrder[] }) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>採購未交明細</span>
        <span>
          <span className="count-badge">{data.length} 筆</span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：PURR16
          </span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>採購單號</th>
              <th>項次</th>
              <th>廠商代號</th>
              <th>廠商名稱</th>
              <th>料號</th>
              <th>品名</th>
              <th>採購量</th>
              <th>已交量</th>
              <th>未交量</th>
              <th>採購日期</th>
              <th>預交日期</th>
              <th>狀態</th>
              <th>採購人員</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.poNo)}</td>
                <td>{displayValue(item.poLine)}</td>
                <td>{displayValue(item.supplierNo)}</td>
                <td>{displayValue(item.supplierName)}</td>
                <td>{displayValue(item.materialNo)}</td>
                <td>{displayValue(item.materialName)}</td>
                <td className="number">{displayValue(item.orderQuantity)}</td>
                <td className="number">{displayValue(item.receivedQuantity)}</td>
                <td className="number">{displayValue(item.openQuantity)}</td>
                <td>{displayValue(item.orderDate)}</td>
                <td>{displayValue(item.expectedDate)}</td>
                <td>{displayValue(item.status)}</td>
                <td>{displayValue(item.buyer)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SupplierPromiseSection({ data }: { data: SupplierPromise[] }) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>廠商預交明細</span>
        <span>
          <span className="count-badge">{data.length} 筆</span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：PURR25
          </span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>採購單號</th>
              <th>項次</th>
              <th>廠商代號</th>
              <th>廠商名稱</th>
              <th>料號</th>
              <th>品名</th>
              <th>未交量</th>
              <th>預交日期</th>
              <th>最新回覆日</th>
              <th>備註</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.poNo)}</td>
                <td>{displayValue(item.poLine)}</td>
                <td>{displayValue(item.supplierNo)}</td>
                <td>{displayValue(item.supplierName)}</td>
                <td>{displayValue(item.materialNo)}</td>
                <td>{displayValue(item.materialName)}</td>
                <td className="number">{displayValue(item.openQuantity)}</td>
                <td>{displayValue(item.promisedDate)}</td>
                <td>{displayValue(item.latestPromiseDate)}</td>
                <td>{displayValue(item.remark)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ManufacturingOrderSection({
  data,
}: {
  data: ManufacturingOrder[];
}) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>製令需求明細</span>
        <span>
          <span className="count-badge">{data.length} 筆</span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：MOCR10
          </span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>製令號碼</th>
              <th>產品料號</th>
              <th>產品品名</th>
              <th>預計產量</th>
              <th>已完工量</th>
              <th>未完工量</th>
              <th>預計開工日</th>
              <th>需求日期</th>
              <th>狀態</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.moNo)}</td>
                <td>{displayValue(item.productNo)}</td>
                <td>{displayValue(item.productName)}</td>
                <td className="number">{displayValue(item.plannedQuantity)}</td>
                <td className="number">{displayValue(item.completedQuantity)}</td>
                <td className="number">{displayValue(item.openQuantity)}</td>
                <td>{displayValue(item.plannedStartDate)}</td>
                <td>{displayValue(item.requiredDate)}</td>
                <td>{displayValue(item.status)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BomSection({
  asParent,
  asComponent,
}: {
  asParent: BomItem[];
  asComponent: BomItem[];
}) {
  if (asParent.length === 0 && asComponent.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>BOM使用位置</span>
        <span>
          <span className="count-badge">
            子件 {asParent.length} / 母件 {asComponent.length}
          </span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：BOMR02
          </span>
        </span>
      </div>

      {asParent.length > 0 && (
        <>
          <div
            style={{
              padding: '8px 16px',
              background: '#f0f6ff',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            作為母件（子件清單）
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>母件料號</th>
                  <th>母件品名</th>
                  <th>子件料號</th>
                  <th>子件品名</th>
                  <th>組成用量</th>
                  <th>損耗率</th>
                  <th>單位</th>
                  <th>階層</th>
                  <th>來源列</th>
                </tr>
              </thead>
              <tbody>
                {asParent.map((item, idx) => (
                  <tr key={idx}>
                    <td>{displayValue(item.parentMaterialNo)}</td>
                    <td>{displayValue(item.parentMaterialName)}</td>
                    <td>{displayValue(item.componentMaterialNo)}</td>
                    <td>{displayValue(item.componentName)}</td>
                    <td className="number">{displayValue(item.quantityPer)}</td>
                    <td className="number">{displayValue(item.scrapRate)}</td>
                    <td>{displayValue(item.unit)}</td>
                    <td>{displayValue(item.bomLevel)}</td>
                    <td>{item._sourceRow}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {asComponent.length > 0 && (
        <>
          <div
            style={{
              padding: '8px 16px',
              background: '#fff3e0',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            作為子件（被哪些母件使用）
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>母件料號</th>
                  <th>母件品名</th>
                  <th>子件料號</th>
                  <th>子件品名</th>
                  <th>組成用量</th>
                  <th>損耗率</th>
                  <th>單位</th>
                  <th>階層</th>
                  <th>來源列</th>
                </tr>
              </thead>
              <tbody>
                {asComponent.map((item, idx) => (
                  <tr key={idx}>
                    <td>{displayValue(item.parentMaterialNo)}</td>
                    <td>{displayValue(item.parentMaterialName)}</td>
                    <td>{displayValue(item.componentMaterialNo)}</td>
                    <td>{displayValue(item.componentName)}</td>
                    <td className="number">{displayValue(item.quantityPer)}</td>
                    <td className="number">{displayValue(item.scrapRate)}</td>
                    <td>{displayValue(item.unit)}</td>
                    <td>{displayValue(item.bomLevel)}</td>
                    <td>{item._sourceRow}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function ProjectedInventorySection({
  data,
}: {
  data: ProjectedInventory[];
}) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>庫存預計異動 (原始)</span>
        <span>
          <span className="count-badge">{data.length} 筆</span>
          <span className="source-badge" style={{ marginLeft: 8 }}>
            來源：LRPR05
          </span>
        </span>
      </div>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>日期</th>
              <th>異動類型</th>
              <th>異動數量</th>
              <th>預計結存</th>
              <th>單據/備註</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.demandDate || item.supplyDate)}</td>
                <td>{displayValue(item.transactionType)}</td>
                <td className="number">{displayValue(item.demandQuantity || item.supplyQuantity || 0)}</td>
                <td className="number">{displayValue(item.projectedQuantity)}</td>
                <td>{displayValue(item.documentNo)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
