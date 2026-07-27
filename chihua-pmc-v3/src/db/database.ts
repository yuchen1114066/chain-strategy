import { openDB, type IDBPDatabase } from 'idb';
import type {
  BomItem,
  Inventory,
  PurchaseOrder,
  SupplierPromise,
  ManufacturingOrder,
  ProjectedInventory,
  ImportRecord,
  ReportType,
} from '../types/models';

const DB_NAME = 'chihua-pmc-v3';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('bomItems')) {
          const store = db.createObjectStore('bomItems', { autoIncrement: true });
          store.createIndex('parentMaterialNo', 'parentMaterialNo', { unique: false });
          store.createIndex('componentMaterialNo', 'componentMaterialNo', { unique: false });
        }

        if (!db.objectStoreNames.contains('inventory')) {
          const store = db.createObjectStore('inventory', { autoIncrement: true });
          store.createIndex('materialNo', 'materialNo', { unique: false });
          store.createIndex('warehouse', 'warehouse', { unique: false });
        }

        if (!db.objectStoreNames.contains('purchaseOrders')) {
          const store = db.createObjectStore('purchaseOrders', { autoIncrement: true });
          store.createIndex('materialNo', 'materialNo', { unique: false });
          store.createIndex('poNo', 'poNo', { unique: false });
          store.createIndex('supplierNo', 'supplierNo', { unique: false });
        }

        if (!db.objectStoreNames.contains('supplierPromises')) {
          const store = db.createObjectStore('supplierPromises', { autoIncrement: true });
          store.createIndex('materialNo', 'materialNo', { unique: false });
          store.createIndex('poNo', 'poNo', { unique: false });
        }

        if (!db.objectStoreNames.contains('manufacturingOrders')) {
          const store = db.createObjectStore('manufacturingOrders', { autoIncrement: true });
          store.createIndex('productNo', 'productNo', { unique: false });
          store.createIndex('moNo', 'moNo', { unique: false });
        }

        if (!db.objectStoreNames.contains('projectedInventory')) {
          const store = db.createObjectStore('projectedInventory', { autoIncrement: true });
          store.createIndex('materialNo', 'materialNo', { unique: false });
          store.createIndex('documentNo', 'documentNo', { unique: false });
        }

        if (!db.objectStoreNames.contains('importRecords')) {
          const store = db.createObjectStore('importRecords', { autoIncrement: true });
          store.createIndex('reportType', 'reportType', { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

const STORE_MAP: Record<ReportType, string> = {
  BOMR02: 'bomItems',
  INVR17: 'inventory',
  PURR16: 'purchaseOrders',
  PURR25: 'supplierPromises',
  MOCR10: 'manufacturingOrders',
  LRPR05: 'projectedInventory',
};

export async function saveImportData(
  reportType: ReportType,
  data: unknown[],
  importRecord: ImportRecord
): Promise<void> {
  const db = await getDB();
  const storeName = STORE_MAP[reportType];

  const tx = db.transaction([storeName, 'importRecords'], 'readwrite');
  const store = tx.objectStore(storeName);
  const importStore = tx.objectStore('importRecords');

  for (const item of data) {
    await store.add(item);
  }
  await importStore.add(importRecord);
  await tx.done;
}

export async function clearReportData(reportType: ReportType): Promise<void> {
  const db = await getDB();
  const storeName = STORE_MAP[reportType];

  const tx = db.transaction([storeName, 'importRecords'], 'readwrite');
  await tx.objectStore(storeName).clear();

  const importStore = tx.objectStore('importRecords');
  const index = importStore.index('reportType');
  let cursor = await index.openCursor(reportType);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function clearAllData(): Promise<void> {
  const db = await getDB();
  const storeNames = [
    'bomItems',
    'inventory',
    'purchaseOrders',
    'supplierPromises',
    'manufacturingOrders',
    'projectedInventory',
    'importRecords',
  ];
  const tx = db.transaction(storeNames, 'readwrite');
  for (const name of storeNames) {
    await tx.objectStore(name).clear();
  }
  await tx.done;
}

export async function getImportRecords(): Promise<ImportRecord[]> {
  const db = await getDB();
  return db.getAll('importRecords');
}

export async function queryByMaterialNo(materialNo: string): Promise<{
  inventory: Inventory[];
  purchaseOrders: PurchaseOrder[];
  supplierPromises: SupplierPromise[];
  manufacturingOrders: ManufacturingOrder[];
  bomAsParent: BomItem[];
  bomAsComponent: BomItem[];
  projectedInventory: ProjectedInventory[];
}> {
  const db = await getDB();

  const [
    inventory,
    purchaseOrders,
    supplierPromises,
    manufacturingOrders,
    bomAsParent,
    bomAsComponent,
    projectedInventory,
  ] = await Promise.all([
    db.getAllFromIndex('inventory', 'materialNo', materialNo),
    db.getAllFromIndex('purchaseOrders', 'materialNo', materialNo),
    db.getAllFromIndex('supplierPromises', 'materialNo', materialNo),
    db.getAllFromIndex('manufacturingOrders', 'productNo', materialNo),
    db.getAllFromIndex('bomItems', 'parentMaterialNo', materialNo),
    db.getAllFromIndex('bomItems', 'componentMaterialNo', materialNo),
    db.getAllFromIndex('projectedInventory', 'materialNo', materialNo),
  ]);

  return {
    inventory: inventory as Inventory[],
    purchaseOrders: purchaseOrders as PurchaseOrder[],
    supplierPromises: supplierPromises as SupplierPromise[],
    manufacturingOrders: manufacturingOrders as ManufacturingOrder[],
    bomAsParent: bomAsParent as BomItem[],
    bomAsComponent: bomAsComponent as BomItem[],
    projectedInventory: projectedInventory as ProjectedInventory[],
  };
}

export async function exportBackup(): Promise<string> {
  const db = await getDB();
  const storeNames = [
    'bomItems',
    'inventory',
    'purchaseOrders',
    'supplierPromises',
    'manufacturingOrders',
    'projectedInventory',
    'importRecords',
  ];

  const backup: Record<string, unknown[]> = {};
  for (const name of storeNames) {
    backup[name] = await db.getAll(name);
  }

  return JSON.stringify({
    version: DB_VERSION,
    exportTime: new Date().toISOString(),
    data: backup,
  });
}

export async function importBackup(jsonStr: string): Promise<void> {
  const parsed = JSON.parse(jsonStr);
  if (!parsed.data) throw new Error('無效的備份檔案');

  const db = await getDB();
  const storeNames = Object.keys(parsed.data);
  const tx = db.transaction(storeNames, 'readwrite');

  for (const name of storeNames) {
    const store = tx.objectStore(name);
    await store.clear();
    for (const item of parsed.data[name]) {
      await store.add(item);
    }
  }

  await tx.done;
}
