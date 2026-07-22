import { useState, useCallback } from 'react';
import { queryByMaterialNo } from '../db/database';
import { displayValue } from '../utils/data-utils';
import type {
  Inventory,
  PurchaseOrder,
  SupplierPromise,
  ManufacturingOrder,
  BomItem,
  ProjectedInventory,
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
      queryResults.push({ materialNo, ...result });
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
          <InventorySection data={result.inventory} />
          <PurchaseOrderSection data={result.purchaseOrders} />
          <SupplierPromiseSection data={result.supplierPromises} />
          <ManufacturingOrderSection data={result.manufacturingOrders} />
          <BomSection
            asParent={result.bomAsParent}
            asComponent={result.bomAsComponent}
          />
          <ProjectedInventorySection data={result.projectedInventory} />
        </>
      )}
    </div>
  );
}

function InventorySection({ data }: { data: Inventory[] }) {
  if (data.length === 0) return null;
  return (
    <div className="data-section">
      <div className="data-section-header">
        <span>B. 各倉庫庫存</span>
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
        <span>C. 採購未交</span>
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
        <span>D. 廠商預交</span>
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
        <span>E. 製令需求</span>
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
        <span>F. BOM使用位置</span>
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
        <span>G. 庫存預計異動</span>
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
              <th>料號</th>
              <th>品名</th>
              <th>異動類型</th>
              <th>單據號碼</th>
              <th>需求日期</th>
              <th>供給日期</th>
              <th>需求量</th>
              <th>供給量</th>
              <th>預計量</th>
              <th>來源列</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={idx}>
                <td>{displayValue(item.materialNo)}</td>
                <td>{displayValue(item.materialName)}</td>
                <td>{displayValue(item.transactionType)}</td>
                <td>{displayValue(item.documentNo)}</td>
                <td>{displayValue(item.demandDate)}</td>
                <td>{displayValue(item.supplyDate)}</td>
                <td className="number">{displayValue(item.demandQuantity)}</td>
                <td className="number">{displayValue(item.supplyQuantity)}</td>
                <td className="number">{displayValue(item.projectedQuantity)}</td>
                <td>{item._sourceRow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
