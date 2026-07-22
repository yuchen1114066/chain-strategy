import type {
  Inventory,
  PurchaseOrder,
  SupplierPromise,
  ManufacturingOrder,
  ProjectedInventory,
  MaterialPeggingResult,
  ManufacturingOrderAllocation,
  PurchaseOrderAllocation,
  PurchaseOrderMoAllocation,
  SupplyDemandEntry,
  NextRequiredPo,
} from '../types/models';

export interface MaterialData {
  materialNo: string;
  inventory: Inventory[];
  purchaseOrders: PurchaseOrder[];
  supplierPromises: SupplierPromise[];
  manufacturingOrders: ManufacturingOrder[];
  projectedInventory: ProjectedInventory[];
}

export function computeMaterialPegging(data: MaterialData): MaterialPeggingResult {
  const materialNo = data.materialNo;

  const materialName =
    data.inventory[0]?.materialName ||
    data.purchaseOrders[0]?.materialName ||
    data.projectedInventory[0]?.materialName ||
    '';
  const unit =
    data.inventory[0]?.unit ||
    data.purchaseOrders[0]?.unit ||
    '';

  const currentStock = computeCurrentStock(data.inventory);

  const ledger = buildSupplyDemandLedger(data.projectedInventory, currentStock);

  const moAllocations = allocateStockToMos(data.manufacturingOrders, currentStock);

  const totalAllocated = moAllocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
  const unallocatedStock = Math.max(currentStock - totalAllocated, 0);

  const firstShortageMo = moAllocations.find((a) => a.shortageQuantity > 0)?.moNo ?? null;
  const lastFullyMetMo = findLastFullyMetMo(moAllocations);

  const shortageMos = moAllocations.filter((a) => a.shortageQuantity > 0);
  const poAllocations = allocatePosToShortages(
    data.purchaseOrders,
    data.supplierPromises,
    shortageMos,
    materialNo
  );

  const nextRequiredPo = computeNextRequiredPo(poAllocations, shortageMos);

  return {
    materialNo,
    materialName,
    unit,
    currentStock,
    totalAllocated,
    unallocatedStock,
    supplyDemandLedger: ledger,
    moAllocations,
    firstShortageMo,
    lastFullyMetMo,
    poAllocations,
    nextRequiredPo,
  };
}

function computeCurrentStock(inventory: Inventory[]): number {
  return inventory.reduce((sum, inv) => sum + (inv.availableQuantity || inv.quantity || 0), 0);
}

function buildSupplyDemandLedger(
  projected: ProjectedInventory[],
  startingStock: number
): SupplyDemandEntry[] {
  if (projected.length === 0) return [];

  const sorted = [...projected].sort((a, b) => {
    const dateA = a.demandDate || a.supplyDate || '';
    const dateB = b.demandDate || b.supplyDate || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return (a._sourceRow || 0) - (b._sourceRow || 0);
  });

  const entries: SupplyDemandEntry[] = [];
  let balance = startingStock;

  for (const item of sorted) {
    const isInitBalance = item.transactionType === '庫存可用量:' ||
      item.transactionType === '庫存可用量';
    if (isInitBalance) {
      balance = item.projectedQuantity || item.supplyQuantity || startingStock;
      entries.push({
        date: '',
        transactionType: '庫存可用量',
        quantity: balance,
        documentNo: '',
        balanceAfter: balance,
        sourceReport: item._sourceReport,
        sourceRow: item._sourceRow,
        sourceFile: item._sourceFile,
      });
      continue;
    }

    const isDemand = item.demandQuantity > 0;
    const isSupply = item.supplyQuantity > 0;
    const qty = isDemand ? -item.demandQuantity : (isSupply ? item.supplyQuantity : 0);

    if (qty === 0) continue;

    balance += qty;

    entries.push({
      date: item.demandDate || item.supplyDate || '',
      transactionType: item.transactionType,
      quantity: qty,
      documentNo: item.documentNo,
      balanceAfter: balance,
      sourceReport: item._sourceReport,
      sourceRow: item._sourceRow,
      sourceFile: item._sourceFile,
    });
  }

  return entries;
}

function allocateStockToMos(
  mos: ManufacturingOrder[],
  currentStock: number
): ManufacturingOrderAllocation[] {
  if (mos.length === 0) return [];

  const sorted = [...mos]
    .filter((mo) => mo.openQuantity > 0)
    .sort((a, b) => {
      const dateA = a.requiredDate || a.plannedStartDate || '';
      const dateB = b.requiredDate || b.plannedStartDate || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return a.moNo.localeCompare(b.moNo);
    });

  const allocations: ManufacturingOrderAllocation[] = [];
  let remaining = currentStock;

  for (const mo of sorted) {
    const demand = mo.openQuantity;
    const balanceBefore = remaining;
    const allocated = Math.min(Math.max(remaining, 0), demand);
    remaining -= demand;
    const shortage = Math.max(demand - allocated, 0);

    allocations.push({
      moNo: mo.moNo,
      productNo: mo.productNo,
      productName: mo.productName,
      requiredDate: mo.requiredDate || mo.plannedStartDate || '',
      demandQuantity: demand,
      allocatedQuantity: allocated,
      shortageQuantity: shortage,
      balanceBefore,
      balanceAfter: Math.max(remaining, 0),
    });
  }

  return allocations;
}

function findLastFullyMetMo(allocations: ManufacturingOrderAllocation[]): string | null {
  let last: string | null = null;
  for (const a of allocations) {
    if (a.shortageQuantity === 0) {
      last = a.moNo;
    } else {
      break;
    }
  }
  return last;
}

function getEffectivePOs(
  purchaseOrders: PurchaseOrder[],
  supplierPromises: SupplierPromise[],
  materialNo: string
): Array<{
  poNo: string;
  poLine: string;
  supplierNo: string;
  supplierName: string;
  materialNo: string;
  openQuantity: number;
  promisedDate: string;
  latestPromiseDate: string;
  erpExpectedDate: string;
}> {
  const promiseMap = new Map<string, SupplierPromise>();
  for (const sp of supplierPromises) {
    const key = `${sp.poNo}|${sp.poLine}`;
    const existing = promiseMap.get(key);
    if (!existing || (sp.latestPromiseDate || '') > (existing.latestPromiseDate || '')) {
      promiseMap.set(key, sp);
    }
  }

  return purchaseOrders
    .filter((po) => {
      if (po.materialNo !== materialNo) return false;
      if (po.openQuantity <= 0) return false;
      const status = (po.status || '').toUpperCase();
      if (status === '取消' || status === '結案' || status === 'CANCELLED' || status === 'CLOSED') {
        return false;
      }
      return true;
    })
    .map((po) => {
      const key = `${po.poNo}|${po.poLine}`;
      const promise = promiseMap.get(key);
      return {
        poNo: po.poNo,
        poLine: po.poLine,
        supplierNo: po.supplierNo,
        supplierName: po.supplierName,
        materialNo: po.materialNo,
        openQuantity: po.openQuantity,
        promisedDate: promise?.promisedDate || po.expectedDate || '',
        latestPromiseDate: promise?.latestPromiseDate || '',
        erpExpectedDate: po.expectedDate || '',
      };
    })
    .sort((a, b) => {
      const dateA = a.latestPromiseDate || a.promisedDate || a.erpExpectedDate;
      const dateB = b.latestPromiseDate || b.promisedDate || b.erpExpectedDate;
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      if (a.poNo !== b.poNo) return a.poNo.localeCompare(b.poNo);
      return a.poLine.localeCompare(b.poLine);
    });
}

function allocatePosToShortages(
  purchaseOrders: PurchaseOrder[],
  supplierPromises: SupplierPromise[],
  shortageMos: ManufacturingOrderAllocation[],
  materialNo: string
): PurchaseOrderAllocation[] {
  const effectivePOs = getEffectivePOs(purchaseOrders, supplierPromises, materialNo);
  if (effectivePOs.length === 0) return [];

  const moShortages = shortageMos
    .filter((mo) => mo.shortageQuantity > 0)
    .map((mo) => ({
      moNo: mo.moNo,
      remaining: mo.shortageQuantity,
      requiredDate: mo.requiredDate,
    }));

  const poAllocations: PurchaseOrderAllocation[] = effectivePOs.map((po) => ({
    poNo: po.poNo,
    poLine: po.poLine,
    supplierNo: po.supplierNo,
    supplierName: po.supplierName,
    materialNo: po.materialNo,
    openQuantity: po.openQuantity,
    promisedDate: po.promisedDate,
    latestPromiseDate: po.latestPromiseDate,
    allocations: [],
    remainingQuantity: po.openQuantity,
    earliestAffectedMo: '',
    isLate: false,
  }));

  for (const mo of moShortages) {
    for (const poAlloc of poAllocations) {
      if (mo.remaining <= 0) break;
      if (poAlloc.remainingQuantity <= 0) continue;

      const qty = Math.min(mo.remaining, poAlloc.remainingQuantity);
      poAlloc.allocations.push({
        moNo: mo.moNo,
        allocatedQuantity: qty,
        moRequiredDate: mo.requiredDate,
      });
      poAlloc.remainingQuantity -= qty;
      mo.remaining -= qty;

      if (!poAlloc.earliestAffectedMo) {
        poAlloc.earliestAffectedMo = mo.moNo;
      }

      const effectiveDate = poAlloc.latestPromiseDate || poAlloc.promisedDate;
      if (effectiveDate && mo.requiredDate && effectiveDate > mo.requiredDate) {
        poAlloc.isLate = true;
      }
    }
  }

  return poAllocations;
}

function computeNextRequiredPo(
  poAllocations: PurchaseOrderAllocation[],
  shortageMos: ManufacturingOrderAllocation[]
): NextRequiredPo | null {
  const firstShortage = shortageMos.find((m) => m.shortageQuantity > 0);
  if (!firstShortage) return null;

  const allocatedPo = poAllocations.find((po) => po.allocations.length > 0);
  if (!allocatedPo) return null;

  let minimumQty = 0;
  const affectedMos: string[] = [];
  const firstShortageDate = firstShortage.requiredDate;

  for (const mo of shortageMos) {
    if (mo.requiredDate <= firstShortageDate || mo.requiredDate === firstShortageDate) {
      minimumQty += mo.shortageQuantity;
      affectedMos.push(mo.moNo);
    }
  }

  const effectiveDate = allocatedPo.latestPromiseDate || allocatedPo.promisedDate;
  let delayDays = 0;
  if (effectiveDate && firstShortageDate) {
    const promised = new Date(effectiveDate);
    const required = new Date(firstShortageDate);
    delayDays = Math.ceil((promised.getTime() - required.getTime()) / (1000 * 60 * 60 * 24));
    if (delayDays < 0) delayDays = 0;
  }

  return {
    poNo: allocatedPo.poNo,
    poLine: allocatedPo.poLine,
    minimumReceiptQuantity: minimumQty,
    latestRequiredReceiptDate: firstShortageDate,
    currentPromisedDate: effectiveDate,
    delayDays,
    affectedManufacturingOrders: affectedMos,
  };
}
