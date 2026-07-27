import { describe, it, expect } from 'vitest';
import { computeMaterialPegging, type MaterialData } from '../engines/supply-demand-engine';
import type { Inventory, ManufacturingOrder, PurchaseOrder, SupplierPromise } from '../types/models';

const SOURCE = { _sourceReport: 'TEST', _sourceRow: 1, _sourceFile: 'test.xlsx', _rawData: {} };

function makeInventory(overrides: Partial<Inventory>): Inventory {
  return {
    warehouse: 'A01', materialNo: 'M001', materialName: '螺絲', quantity: 0,
    availableQuantity: 0, allocatedQuantity: 0, unit: 'PCS', lotNo: '', ...SOURCE, ...overrides,
  };
}

function makeMO(overrides: Partial<ManufacturingOrder>): ManufacturingOrder {
  return {
    moNo: '', productNo: 'P001', productName: '產品A', plannedQuantity: 0,
    completedQuantity: 0, openQuantity: 0, plannedStartDate: '', requiredDate: '',
    status: '', ...SOURCE, ...overrides,
  };
}

function makePO(overrides: Partial<PurchaseOrder>): PurchaseOrder {
  return {
    poNo: '', poLine: '', supplierNo: 'V001', supplierName: '供應商A',
    materialNo: 'M001', materialName: '螺絲', specification: '', unit: 'PCS',
    orderQuantity: 0, receivedQuantity: 0, openQuantity: 0,
    orderDate: '', expectedDate: '', status: '', buyer: '', ...SOURCE, ...overrides,
  };
}

function makeSP(overrides: Partial<SupplierPromise>): SupplierPromise {
  return {
    poNo: '', poLine: '', supplierNo: 'V001', supplierName: '供應商A',
    materialNo: 'M001', materialName: '螺絲', openQuantity: 0,
    promisedDate: '', latestPromiseDate: '', remark: '', ...SOURCE, ...overrides,
  };
}

describe('computeMaterialPegging', () => {
  it('validates the acceptance test case: stock 500, MO-A 200, MO-B 250, MO-C 180', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [makeInventory({ availableQuantity: 500 })],
      purchaseOrders: [],
      supplierPromises: [],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-A', openQuantity: 200, requiredDate: '2026-07-01' }),
        makeMO({ moNo: 'MO-B', openQuantity: 250, requiredDate: '2026-07-05' }),
        makeMO({ moNo: 'MO-C', openQuantity: 180, requiredDate: '2026-07-10' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.currentStock).toBe(500);

    // MO-A: allocated 200, shortage 0
    expect(result.moAllocations[0].moNo).toBe('MO-A');
    expect(result.moAllocations[0].allocatedQuantity).toBe(200);
    expect(result.moAllocations[0].shortageQuantity).toBe(0);

    // MO-B: allocated 250, shortage 0
    expect(result.moAllocations[1].moNo).toBe('MO-B');
    expect(result.moAllocations[1].allocatedQuantity).toBe(250);
    expect(result.moAllocations[1].shortageQuantity).toBe(0);

    // MO-C: allocated 50, shortage 130
    expect(result.moAllocations[2].moNo).toBe('MO-C');
    expect(result.moAllocations[2].allocatedQuantity).toBe(50);
    expect(result.moAllocations[2].shortageQuantity).toBe(130);

    expect(result.totalAllocated).toBe(500);
    expect(result.unallocatedStock).toBe(0);
    expect(result.firstShortageMo).toBe('MO-C');
    expect(result.lastFullyMetMo).toBe('MO-B');
  });

  it('validates PO allocation to shortage MOs', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [makeInventory({ availableQuantity: 500 })],
      purchaseOrders: [
        makePO({ poNo: 'PO1', poLine: '001', openQuantity: 300, expectedDate: '2026-07-08' }),
      ],
      supplierPromises: [],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-A', openQuantity: 200, requiredDate: '2026-07-01' }),
        makeMO({ moNo: 'MO-B', openQuantity: 250, requiredDate: '2026-07-05' }),
        makeMO({ moNo: 'MO-C', openQuantity: 180, requiredDate: '2026-07-10' }),
        makeMO({ moNo: 'MO-D', openQuantity: 100, requiredDate: '2026-07-15' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    // MO-C shortage 130, MO-D shortage 100
    expect(result.moAllocations[2].shortageQuantity).toBe(130);
    expect(result.moAllocations[3].shortageQuantity).toBe(100);

    // PO1 should allocate: 130 to MO-C, 100 to MO-D, remaining 70
    expect(result.poAllocations.length).toBe(1);
    const po1 = result.poAllocations[0];
    expect(po1.allocations.length).toBe(2);
    expect(po1.allocations[0].moNo).toBe('MO-C');
    expect(po1.allocations[0].allocatedQuantity).toBe(130);
    expect(po1.allocations[1].moNo).toBe('MO-D');
    expect(po1.allocations[1].allocatedQuantity).toBe(100);
    expect(po1.remainingQuantity).toBe(70);
  });

  it('computes nextRequiredPo correctly', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [makeInventory({ availableQuantity: 100 })],
      purchaseOrders: [
        makePO({ poNo: 'PO1', poLine: '001', openQuantity: 200, expectedDate: '2026-08-01' }),
      ],
      supplierPromises: [
        makeSP({ poNo: 'PO1', poLine: '001', promisedDate: '2026-08-01', latestPromiseDate: '2026-08-05' }),
      ],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-X', openQuantity: 250, requiredDate: '2026-07-20' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.moAllocations[0].shortageQuantity).toBe(150);

    expect(result.nextRequiredPo).not.toBeNull();
    expect(result.nextRequiredPo!.poNo).toBe('PO1');
    expect(result.nextRequiredPo!.minimumReceiptQuantity).toBe(150);
    expect(result.nextRequiredPo!.latestRequiredReceiptDate).toBe('2026-07-20');
    expect(result.nextRequiredPo!.currentPromisedDate).toBe('2026-08-05');
    expect(result.nextRequiredPo!.delayDays).toBe(16);
    expect(result.nextRequiredPo!.affectedManufacturingOrders).toEqual(['MO-X']);
  });

  it('returns no shortage when stock covers all MOs', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [makeInventory({ availableQuantity: 1000 })],
      purchaseOrders: [],
      supplierPromises: [],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-A', openQuantity: 200, requiredDate: '2026-07-01' }),
        makeMO({ moNo: 'MO-B', openQuantity: 300, requiredDate: '2026-07-05' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.totalAllocated).toBe(500);
    expect(result.unallocatedStock).toBe(500);
    expect(result.firstShortageMo).toBeNull();
    expect(result.lastFullyMetMo).toBe('MO-B');
    expect(result.nextRequiredPo).toBeNull();
  });

  it('handles empty data gracefully', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [],
      purchaseOrders: [],
      supplierPromises: [],
      manufacturingOrders: [],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.currentStock).toBe(0);
    expect(result.totalAllocated).toBe(0);
    expect(result.unallocatedStock).toBe(0);
    expect(result.moAllocations).toEqual([]);
    expect(result.poAllocations).toEqual([]);
    expect(result.firstShortageMo).toBeNull();
    expect(result.nextRequiredPo).toBeNull();
  });

  it('filters out cancelled/closed POs', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [makeInventory({ availableQuantity: 0 })],
      purchaseOrders: [
        makePO({ poNo: 'PO1', poLine: '001', openQuantity: 100, status: '取消' }),
        makePO({ poNo: 'PO2', poLine: '001', openQuantity: 100, status: '結案' }),
        makePO({ poNo: 'PO3', poLine: '001', openQuantity: 100, status: '', expectedDate: '2026-07-20' }),
      ],
      supplierPromises: [],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-A', openQuantity: 50, requiredDate: '2026-07-15' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.poAllocations.length).toBe(1);
    expect(result.poAllocations[0].poNo).toBe('PO3');
  });

  it('aggregates stock across multiple warehouses', () => {
    const data: MaterialData = {
      materialNo: 'M001',
      inventory: [
        makeInventory({ warehouse: 'A01', availableQuantity: 200 }),
        makeInventory({ warehouse: 'B01', availableQuantity: 150 }),
        makeInventory({ warehouse: 'C01', availableQuantity: 50 }),
      ],
      purchaseOrders: [],
      supplierPromises: [],
      manufacturingOrders: [
        makeMO({ moNo: 'MO-A', openQuantity: 300, requiredDate: '2026-07-01' }),
      ],
      projectedInventory: [],
    };

    const result = computeMaterialPegging(data);

    expect(result.currentStock).toBe(400);
    expect(result.moAllocations[0].allocatedQuantity).toBe(300);
    expect(result.moAllocations[0].shortageQuantity).toBe(0);
    expect(result.unallocatedStock).toBe(100);
  });
});
