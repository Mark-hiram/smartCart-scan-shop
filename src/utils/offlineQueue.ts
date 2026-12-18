// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import {
  Cart,
  EnrichedProduct,
  GoodbyeSummaryData,
  ShoppingList,
  ShoppingListItem,
  TransactionReceipt,
} from '../types';

export type OfflineQueueActionType =
  | 'scan_add'
  | 'update_qty'
  | 'set_budget'
  | 'clear_cart'
  | 'lock_cart'
  | 'finish_cart'
  | 'list_create'
  | 'list_update';

export interface OfflineQueueOperation {
  id: string;
  seq: number;
  branchId: string;
  callerId: string;
  action: OfflineQueueActionType;
  barcode?: string;
  productName?: string;
  cartId?: string;
  itemId?: string;
  quantity?: number;
  budgetLimit?: number | null;
  listId?: string;
  listTitle?: string;
  listCanEdit?: boolean;
  listItems?: ShoppingListItem[];
  retryCount?: number;
  lastError?: string | null;
  lastAttemptAt?: string | null;
  clientScanId?: string;
  batchId?: string;
  createdAt: string;
}

export type NewOfflineQueueOperation = Omit<
  OfflineQueueOperation,
  'id' | 'seq' | 'createdAt' | 'retryCount' | 'lastError' | 'lastAttemptAt'
>;

export interface EnqueueBarcodeScanParams {
  branchId: string;
  callerId: string;
  barcode: string;
  cartId?: string;
  quantity?: number;
  productName?: string;
  clientScanId?: string;
}

export interface OfflineQueueSyncOptions {
  branchId: string;
  callerId: string;
  getHeaders: () => Record<string, string>;
  initialCart?: Cart | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  onProgress?: (progress: { completed: number; total: number }) => void;
  onQueueChanged?: (remaining: OfflineQueueOperation[]) => void;
  onCartUpdated?: (cart: Cart) => void;
  onCartFinished?: (cart: Cart, summary?: GoodbyeSummaryData) => void;
  onListMutationSynced?: () => void;
}

export interface OfflineQueueSyncResult {
  syncedCount: number;
  failedCount: number;
  remaining: OfflineQueueOperation[];
  workingCart: Cart | null;
  finishedCartSummary?: GoodbyeSummaryData;
  syncedAnyListOp: boolean;
  connectivityLost: boolean;
  lastError?: string;
}

interface CartSnapshotRecord {
  key: string;
  branchId: string;
  callerId: string;
  cart: Cart;
  updatedAt: string;
}

interface ProductCacheRecord {
  branchId: string;
  products: EnrichedProduct[];
  catalogVersion?: string;
  catalogUpdatedAt?: string;
  updatedAt: string;
}

interface ShoppingListsCacheRecord {
  callerId: string;
  lists: ShoppingList[];
  updatedAt: string;
}

interface FinishedReceiptsCacheRecord {
  callerId: string;
  receipts: TransactionReceipt[];
  updatedAt: string;
}

const DB_NAME = 'smartcart_offline_db';
const DB_VERSION = 4;
const STORE_QUEUE = 'scan_queue';
const STORE_CARTS = 'cart_snapshots';
const STORE_PRODUCTS = 'product_cache';
const STORE_LISTS = 'shopping_lists_cache';
const STORE_RECEIPTS = 'finished_receipts_cache';

const FALLBACK_QUEUE_KEY = 'smartcart_idb_fallback_queue';
const FALLBACK_CARTS_KEY = 'smartcart_idb_fallback_carts';
const FALLBACK_PRODUCTS_KEY = 'smartcart_idb_fallback_products';
const FALLBACK_LISTS_KEY = 'smartcart_idb_fallback_lists';
const FALLBACK_RECEIPTS_KEY = 'smartcart_idb_fallback_receipts';

let seqCounter = 0;
const activeSyncLocks = new Map<string, Promise<OfflineQueueSyncResult>>();

export function generateSyncBatchId(): string {
  seqCounter += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `batch_${Date.now()}_${seqCounter}_${rand}`;
}

function getIndexedDBFactory(): IDBFactory | null {
  try {
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
      return globalThis.indexedDB;
    }
    if (typeof window !== 'undefined' && window.indexedDB) {
      return window.indexedDB;
    }
    return null;
  } catch {
    return null;
  }
}

export function isIndexedDBAvailable(): boolean {
  return getIndexedDBFactory() !== null;
}

function isBrowserNavigatorOnline(): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  } catch {
    return true;
  }
}

function openOfflineDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDBFactory();
    if (!idb) {
      reject(new Error('IndexedDB is not supported'));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = idb.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to open IndexedDB'));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction;

      let queueStore: IDBObjectStore;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        queueStore = db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      } else if (tx) {
        queueStore = tx.objectStore(STORE_QUEUE);
      } else {
        return;
      }

      if (!queueStore.indexNames.contains('by_branch')) {
        queueStore.createIndex('by_branch', 'branchId', { unique: false });
      }
      if (!queueStore.indexNames.contains('by_caller')) {
        queueStore.createIndex('by_caller', 'callerId', { unique: false });
      }
      if (!queueStore.indexNames.contains('by_branch_caller')) {
        queueStore.createIndex('by_branch_caller', ['branchId', 'callerId'], { unique: false });
      }
      if (!queueStore.indexNames.contains('by_seq')) {
        queueStore.createIndex('by_seq', 'seq', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_CARTS)) {
        db.createObjectStore(STORE_CARTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: 'branchId' });
      }
      if (!db.objectStoreNames.contains(STORE_LISTS)) {
        db.createObjectStore(STORE_LISTS, { keyPath: 'callerId' });
      }
      if (!db.objectStoreNames.contains(STORE_RECEIPTS)) {
        db.createObjectStore(STORE_RECEIPTS, { keyPath: 'callerId' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore close error
        }
      };
      resolve(db);
    };
    request.onblocked = () => {
      reject(new Error('IndexedDB upgrade blocked'));
    };
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

function readFallbackJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeFallbackJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function isNetworkOfflineError(err: unknown): boolean {
  if (!isBrowserNavigatorOnline()) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') {
      return true;
    }
  }
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '').toLowerCase()
      : String(err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('offline') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 7000,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort();
  }, Math.max(250, timeoutMs));

  try {
    return await fetchImpl(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function checkServerConnectivity(
  timeoutMs = 4000,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  if (!isBrowserNavigatorOnline()) {
    return false;
  }
  try {
    const res = await fetchWithTimeout('/healthz', { cache: 'no-store' }, timeoutMs, fetchImpl);
    return res.ok;
  } catch {
    return false;
  }
}

export async function enqueueOfflineOperation(
  op: NewOfflineQueueOperation
): Promise<OfflineQueueOperation> {
  seqCounter += 1;
  const nowIso = new Date().toISOString();
  const entry: OfflineQueueOperation = {
    ...op,
    id: `q_${Date.now()}_${seqCounter}_${Math.random().toString(36).slice(2, 7)}`,
    seq: Date.now() * 1000 + (seqCounter % 1000),
    retryCount: 0,
    lastError: null,
    lastAttemptAt: null,
    clientScanId:
      op.clientScanId ||
      (op.action === 'scan_add'
        ? `scan_${Date.now()}_${seqCounter}_${Math.random().toString(36).slice(2, 6)}`
        : undefined),
    createdAt: nowIso,
  };

  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const list = readFallbackJson<OfflineQueueOperation[]>(FALLBACK_QUEUE_KEY, []);
    list.push(entry);
    writeFallbackJson(FALLBACK_QUEUE_KEY, list);
  }

  return entry;
}

export async function enqueueBarcodeScan(
  params: EnqueueBarcodeScanParams
): Promise<OfflineQueueOperation> {
  const cleanBarcode = params.barcode.trim();
  const qty =
    typeof params.quantity === 'number' && Number.isFinite(params.quantity) && params.quantity > 0
      ? Math.round(params.quantity)
      : 1;

  return enqueueOfflineOperation({
    branchId: params.branchId,
    callerId: params.callerId,
    action: 'scan_add',
    barcode: cleanBarcode,
    productName: params.productName || cleanBarcode,
    cartId: params.cartId,
    quantity: qty,
    clientScanId: params.clientScanId,
  });
}

export async function updateOfflineQueueOperation(
  id: string,
  patch: Partial<OfflineQueueOperation>
): Promise<void> {
  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const current = getReq.result as OfflineQueueOperation | undefined;
        if (current) {
          store.put({ ...current, ...patch, id: current.id });
        }
      };
      getReq.onerror = () => reject(getReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const list = readFallbackJson<OfflineQueueOperation[]>(FALLBACK_QUEUE_KEY, []);
    const next = list.map((item) => (item.id === id ? { ...item, ...patch, id: item.id } : item));
    writeFallbackJson(FALLBACK_QUEUE_KEY, next);
  }
}

export async function getOfflineQueue(
  branchId: string,
  callerId: string
): Promise<OfflineQueueOperation[]> {
  try {
    const db = await openOfflineDB();
    const rows = await new Promise<OfflineQueueOperation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_QUEUE);

      if (store.indexNames.contains('by_branch_caller')) {
        const idx = store.index('by_branch_caller');
        const req = idx.getAll(IDBKeyRange.only([branchId, callerId]));
        req.onsuccess = () => resolve((req.result || []) as OfflineQueueOperation[]);
        req.onerror = () => reject(req.error);
        return;
      }

      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineQueueOperation[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .filter((item) => item.branchId === branchId && item.callerId === callerId)
      .sort((a, b) => a.seq - b.seq);
  } catch {
    const list = readFallbackJson<OfflineQueueOperation[]>(FALLBACK_QUEUE_KEY, []);
    return list
      .filter((item) => item.branchId === branchId && item.callerId === callerId)
      .sort((a, b) => a.seq - b.seq);
  }
}

export async function getAllPendingOfflineOperations(
  callerId?: string
): Promise<OfflineQueueOperation[]> {
  try {
    const db = await openOfflineDB();
    const rows = await new Promise<OfflineQueueOperation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_QUEUE);
      if (callerId && store.indexNames.contains('by_caller')) {
        const req = store.index('by_caller').getAll(IDBKeyRange.only(callerId));
        req.onsuccess = () => resolve((req.result || []) as OfflineQueueOperation[]);
        req.onerror = () => reject(req.error);
        return;
      }
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineQueueOperation[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .filter((item) => (!callerId ? true : item.callerId === callerId))
      .sort((a, b) => a.seq - b.seq);
  } catch {
    const list = readFallbackJson<OfflineQueueOperation[]>(FALLBACK_QUEUE_KEY, []);
    return list
      .filter((item) => (!callerId ? true : item.callerId === callerId))
      .sort((a, b) => a.seq - b.seq);
  }
}

export async function getPendingQueueCount(branchId: string, callerId: string): Promise<number> {
  const rows = await getOfflineQueue(branchId, callerId);
  return rows.length;
}

export async function removeOfflineQueueItem(id: string): Promise<void> {
  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const list = readFallbackJson<OfflineQueueOperation[]>(FALLBACK_QUEUE_KEY, []);
    writeFallbackJson(
      FALLBACK_QUEUE_KEY,
      list.filter((item) => item.id !== id)
    );
  }
}

export async function clearOfflineQueueForBranch(
  branchId: string,
  callerId: string
): Promise<void> {
  const existing = await getOfflineQueue(branchId, callerId);
  await Promise.all(existing.map((op) => removeOfflineQueueItem(op.id)));
}

export async function syncOfflineQueue(
  options: OfflineQueueSyncOptions
): Promise<OfflineQueueSyncResult> {
  const lockKey = `${options.callerId}::${options.branchId}`;
  const inFlight = activeSyncLocks.get(lockKey);
  if (inFlight) {
    return inFlight;
  }

  const run = (async (): Promise<OfflineQueueSyncResult> => {
    const fetchFn = options.fetchImpl || fetch;
    const timeoutMs = options.timeoutMs ?? 8000;
    const initialQueue = await getOfflineQueue(options.branchId, options.callerId);
    options.onQueueChanged?.(initialQueue);

    let workingCart: Cart | null =
      options.initialCart && !options.initialCart.id.startsWith('offline-cart-')
        ? options.initialCart
        : null;
    let finishedCartSummary: GoodbyeSummaryData | undefined;
    let syncedAnyListOp = false;
    let syncedCount = 0;
    let failedCount = 0;
    let connectivityLost = !isBrowserNavigatorOnline();
    let lastError: string | undefined;

    if (initialQueue.length === 0 || connectivityLost) {
      return {
        syncedCount,
        failedCount,
        remaining: initialQueue,
        workingCart,
        syncedAnyListOp,
        connectivityLost,
      };
    }

    const offlineListIdMap = new Map<string, string>();
    const headers = options.getHeaders();

    const ensureServerCart = async (preferredCartId?: string): Promise<Cart | null> => {
      if (workingCart && !workingCart.id.startsWith('offline-cart-') && (!preferredCartId || workingCart.id === preferredCartId)) {
        return workingCart;
      }
      const cartQuery = preferredCartId
        ? `branchId=${encodeURIComponent(options.branchId)}&cartId=${encodeURIComponent(preferredCartId)}`
        : `branchId=${encodeURIComponent(options.branchId)}`;
      const res = await fetchWithTimeout(
        `/api/shopper/cart?${cartQuery}`,
        { headers },
        timeoutMs,
        fetchFn
      );
      if (!res.ok) {
        if (isRetryableHttpStatus(res.status)) {
          throw new Error(`Transient HTTP ${res.status} fetching cart`);
        }
        return null;
      }
      const serverCart: Cart = await res.json();
      workingCart = serverCart;
      return serverCart;
    };

    options.onProgress?.({ completed: 0, total: initialQueue.length });

    let idx = 0;
    while (idx < initialQueue.length) {
      const op = initialQueue[idx];

      if (!isBrowserNavigatorOnline()) {
        connectivityLost = true;
        break;
      }

      let currentBatchOps: OfflineQueueOperation[] = [op];
      let assignedBatchId: string | undefined;

      try {
        let res: Response | null = null;
        let isListMutation = false;

        if (op.action === 'scan_add' && op.barcode) {
          const existingBatchId = op.batchId;
          const batchOps: OfflineQueueOperation[] = [op];
          let lookahead = idx + 1;
          while (lookahead < initialQueue.length) {
            const candidate = initialQueue[lookahead];
            if (candidate.action !== 'scan_add' || !candidate.barcode) {
              break;
            }
            if (existingBatchId) {
              if (candidate.batchId !== existingBatchId) break;
            } else if (candidate.batchId) {
              break;
            }
            batchOps.push(candidate);
            lookahead += 1;
          }

          assignedBatchId = existingBatchId || generateSyncBatchId();
          for (const batchItem of batchOps) {
            if (batchItem.batchId !== assignedBatchId) {
              batchItem.batchId = assignedBatchId;
              await updateOfflineQueueOperation(batchItem.id, { batchId: assignedBatchId });
            }
          }
          currentBatchOps = batchOps;

          const activeServerCart =
            workingCart && !workingCart.id.startsWith('offline-cart-') ? workingCart : null;
          const preferredCartId =
            batchOps.find((b) => b.cartId && !b.cartId.startsWith('offline-cart-'))?.cartId ||
            activeServerCart?.id;

          res = await fetchWithTimeout(
            '/api/shopper/cart/sync',
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                branchId: options.branchId,
                ...(preferredCartId ? { cartId: preferredCartId } : {}),
                syncMode: 'append',
                batchId: assignedBatchId,
                items: batchOps.map((b) => ({
                  barcode: b.barcode,
                  quantity: b.quantity ?? 1,
                  scannedAt: b.createdAt,
                })),
              }),
            },
            timeoutMs,
            fetchFn
          );
        } else if (op.action === 'update_qty') {
          const serverCart = await ensureServerCart(op.cartId);
          if (serverCart) {
            const matchedItem = serverCart.items.find(
              (it) => it.id === op.itemId || (op.barcode && it.barcode === op.barcode)
            );
            if (matchedItem) {
              res = await fetchWithTimeout(
                '/api/shopper/cart/quantity',
                {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({
                    cartId: serverCart.id,
                    itemId: matchedItem.id,
                    quantity: op.quantity ?? 0,
                  }),
                },
                timeoutMs,
                fetchFn
              );
            } else {
              await removeOfflineQueueItem(op.id);
            }
          }
        } else if (op.action === 'set_budget') {
          const serverCart = await ensureServerCart();
          if (serverCart) {
            res = await fetchWithTimeout(
              '/api/shopper/cart/budget',
              {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  cartId: serverCart.id,
                  budgetLimit: op.budgetLimit ?? null,
                }),
              },
              timeoutMs,
              fetchFn
            );
          }
        } else if (op.action === 'clear_cart') {
          const serverCart = await ensureServerCart();
          if (serverCart) {
            res = await fetchWithTimeout(
              `/api/shopper/cart/${encodeURIComponent(serverCart.id)}`,
              {
                method: 'DELETE',
                headers,
              },
              timeoutMs,
              fetchFn
            );
          }
        } else if (op.action === 'lock_cart') {
          const serverCart = await ensureServerCart();
          if (serverCart) {
            res = await fetchWithTimeout(
              '/api/shopper/cart/lock',
              {
                method: 'POST',
                headers,
                body: JSON.stringify({ cartId: serverCart.id }),
              },
              timeoutMs,
              fetchFn
            );
          }
        } else if (op.action === 'finish_cart') {
          const serverCart = await ensureServerCart();
          if (serverCart) {
            res = await fetchWithTimeout(
              '/api/shopper/cart/finish',
              {
                method: 'POST',
                headers,
                body: JSON.stringify({ cartId: serverCart.id }),
              },
              timeoutMs,
              fetchFn
            );
          }
        } else if (op.action === 'list_create') {
          isListMutation = true;
          res = await fetchWithTimeout(
            '/api/shopper/shopping-lists',
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                title: op.listTitle || 'Shopping List',
                canEdit: op.listCanEdit ?? true,
                branchId: options.branchId,
                sourceType: 'blank',
                items: op.listItems || [],
              }),
            },
            timeoutMs,
            fetchFn
          );
        } else if (op.action === 'list_update') {
          isListMutation = true;
          const resolvedListId = (op.listId && offlineListIdMap.get(op.listId)) || op.listId;
          if (resolvedListId && !resolvedListId.startsWith('offline-list-')) {
            res = await fetchWithTimeout(
              `/api/shopper/shopping-lists/${encodeURIComponent(resolvedListId)}`,
              {
                method: 'PUT',
                headers,
                body: JSON.stringify({
                  items: op.listItems,
                  canEdit: op.listCanEdit,
                  title: op.listTitle,
                }),
              },
              timeoutMs,
              fetchFn
            );
          } else {
            await removeOfflineQueueItem(op.id);
          }
        } else {
          // Unknown/unusable entry -> remove so queue cannot wedge
          await removeOfflineQueueItem(op.id);
        }

        if (res) {
          if (res.ok) {
            const payload = await res.json();
            if (isListMutation) {
              syncedAnyListOp = true;
              if (op.action === 'list_create' && op.listId && payload?.id) {
                offlineListIdMap.set(op.listId, payload.id);
              }
              await removeOfflineQueueItem(op.id);
            } else {
              const updatedCart: Cart = payload?.cart ? payload.cart : payload;
              workingCart = updatedCart;
              await saveOfflineCartSnapshot(options.branchId, options.callerId, updatedCart);
              for (const batchItem of currentBatchOps) {
                await removeOfflineQueueItem(batchItem.id);
              }

              if (op.action === 'finish_cart') {
                const summary = payload?.summary
                  ? ({
                      ...payload.summary,
                      pendingOfflineFinish: false,
                      source: 'finish_button',
                    } as GoodbyeSummaryData)
                  : undefined;
                finishedCartSummary = summary;
                options.onCartFinished?.(updatedCart, summary);
              } else {
                options.onCartUpdated?.(updatedCart);
              }
            }
            syncedCount += currentBatchOps.length;
          } else if (!isRetryableHttpStatus(res.status)) {
            // Permanent 4xx (e.g., unknown barcode 404 or already closed 400): drop so subsequent valid scans proceed
            for (const batchItem of currentBatchOps) {
              await removeOfflineQueueItem(batchItem.id);
            }
          } else {
            // Transient server/gateway/rate-limit error: preserve FIFO items & batchId in IndexedDB and stop current pass
            const errMsg = `HTTP ${res.status}`;
            lastError = errMsg;
            failedCount += 1;
            const attemptAt = new Date().toISOString();
            for (const batchItem of currentBatchOps) {
              await updateOfflineQueueOperation(batchItem.id, {
                retryCount: (batchItem.retryCount || 0) + 1,
                lastAttemptAt: attemptAt,
                lastError: errMsg,
                ...(assignedBatchId ? { batchId: assignedBatchId } : {}),
              });
            }
            connectivityLost = !isBrowserNavigatorOnline();
            const remainingNow = await getOfflineQueue(options.branchId, options.callerId);
            options.onQueueChanged?.(remainingNow);
            break;
          }
        } else {
          syncedCount += currentBatchOps.length;
        }

        idx += currentBatchOps.length;
        options.onProgress?.({ completed: idx, total: initialQueue.length });
        const remainingStep = await getOfflineQueue(options.branchId, options.callerId);
        options.onQueueChanged?.(remainingStep);
      } catch (err: any) {
        const errMsg = err?.message || 'Network unavailable';
        lastError = errMsg;
        failedCount += 1;
        connectivityLost = !isBrowserNavigatorOnline() || isNetworkOfflineError(err);
        const attemptAt = new Date().toISOString();
        for (const batchItem of currentBatchOps) {
          await updateOfflineQueueOperation(batchItem.id, {
            retryCount: (batchItem.retryCount || 0) + 1,
            lastAttemptAt: attemptAt,
            lastError: errMsg,
            ...(assignedBatchId ? { batchId: assignedBatchId } : {}),
          });
        }
        const remainingNow = await getOfflineQueue(options.branchId, options.callerId);
        options.onQueueChanged?.(remainingNow);
        break;
      }
    }

    if (syncedAnyListOp) {
      options.onListMutationSynced?.();
    }

    const remaining = await getOfflineQueue(options.branchId, options.callerId);
    options.onQueueChanged?.(remaining);

    return {
      syncedCount,
      failedCount,
      remaining,
      workingCart,
      finishedCartSummary,
      syncedAnyListOp,
      connectivityLost,
      lastError,
    };
  })().finally(() => {
    activeSyncLocks.delete(lockKey);
  });

  activeSyncLocks.set(lockKey, run);
  return run;
}

export interface AutoSyncControllerOptions {
  branchId: string;
  callerId: string;
  onSyncNeeded: () => Promise<void> | void;
  onConnectivityChange?: (online: boolean) => void;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
}

export function registerOfflineAutoSync(options: AutoSyncControllerOptions): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let backoffMs = options.baseRetryDelayMs ?? 4000;
  const maxDelayMs = options.maxRetryDelayMs ?? 30000;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const triggerSyncIfPending = async () => {
    if (disposed || !isBrowserNavigatorOnline()) return;
    try {
      const pending = await getPendingQueueCount(options.branchId, options.callerId);
      if (pending === 0) {
        backoffMs = options.baseRetryDelayMs ?? 4000;
        clearRetryTimer();
        return;
      }
      const reachable = await checkServerConnectivity(3500);
      if (reachable) {
        options.onConnectivityChange?.(true);
        await options.onSyncNeeded();
        const remaining = await getPendingQueueCount(options.branchId, options.callerId);
        if (remaining > 0 && !disposed) {
          scheduleRetry();
        } else {
          backoffMs = options.baseRetryDelayMs ?? 4000;
          clearRetryTimer();
        }
      } else {
        scheduleRetry();
      }
    } catch {
      scheduleRetry();
    }
  };

  const scheduleRetry = () => {
    if (disposed || retryTimer !== null) return;
    const delay = backoffMs;
    backoffMs = Math.min(maxDelayMs, Math.round(backoffMs * 1.6));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void triggerSyncIfPending();
    }, delay);
  };

  const handleOnline = () => {
    backoffMs = options.baseRetryDelayMs ?? 4000;
    clearRetryTimer();
    options.onConnectivityChange?.(true);
    void triggerSyncIfPending();
  };

  const handleOffline = () => {
    clearRetryTimer();
    options.onConnectivityChange?.(false);
  };

  const handleVisibilityOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    if (isBrowserNavigatorOnline()) {
      void triggerSyncIfPending();
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('focus', handleVisibilityOrFocus);
  window.addEventListener('pageshow', handleVisibilityOrFocus);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  }

  // Kick off an initial check if items are already waiting in IndexedDB
  void getPendingQueueCount(options.branchId, options.callerId).then((count) => {
    if (!disposed && count > 0) {
      if (isBrowserNavigatorOnline()) {
        void triggerSyncIfPending();
      }
      scheduleRetry();
    }
  });

  return () => {
    disposed = true;
    clearRetryTimer();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('focus', handleVisibilityOrFocus);
    window.removeEventListener('pageshow', handleVisibilityOrFocus);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    }
  };
}

export async function saveOfflineCartSnapshot(
  branchId: string,
  callerId: string,
  cart: Cart
): Promise<void> {
  const key = `${callerId}::${branchId}`;
  const record: CartSnapshotRecord = {
    key,
    branchId,
    callerId,
    cart,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`offline_cart_${branchId}`, JSON.stringify(cart));
    }
  } catch {
    // Ignore localStorage quota failures; IndexedDB is primary
  }

  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CARTS, 'readwrite');
      tx.objectStore(STORE_CARTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const map = readFallbackJson<Record<string, CartSnapshotRecord>>(FALLBACK_CARTS_KEY, {});
    map[key] = record;
    writeFallbackJson(FALLBACK_CARTS_KEY, map);
  }
}

export async function loadOfflineCartSnapshot(
  branchId: string,
  callerId: string
): Promise<Cart | null> {
  const key = `${callerId}::${branchId}`;
  try {
    const db = await openOfflineDB();
    const record = await new Promise<CartSnapshotRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_CARTS, 'readonly');
      const req = tx.objectStore(STORE_CARTS).get(key);
      req.onsuccess = () => resolve(req.result as CartSnapshotRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.cart) return record.cart;
  } catch {
    const map = readFallbackJson<Record<string, CartSnapshotRecord>>(FALLBACK_CARTS_KEY, {});
    if (map[key]?.cart) return map[key].cart;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const legacyRaw = localStorage.getItem(`offline_cart_${branchId}`);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as Cart;
        if (parsed && parsed.branchId === branchId) return parsed;
      }
    }
  } catch {
    // Ignore parse errors
  }

  return null;
}

export async function saveOfflineFinishedReceipts(
  callerId: string,
  receipts: TransactionReceipt[]
): Promise<void> {
  const capped = receipts.slice(0, 60);
  const record: FinishedReceiptsCacheRecord = {
    callerId,
    receipts: capped,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`offline_receipts_${callerId}`, JSON.stringify(capped));
    }
  } catch {
    // Ignore storage quota failures
  }

  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
      tx.objectStore(STORE_RECEIPTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const map = readFallbackJson<Record<string, FinishedReceiptsCacheRecord>>(FALLBACK_RECEIPTS_KEY, {});
    map[callerId] = record;
    writeFallbackJson(FALLBACK_RECEIPTS_KEY, map);
  }
}

export async function loadOfflineFinishedReceipts(
  callerId: string
): Promise<TransactionReceipt[] | null> {
  try {
    const db = await openOfflineDB();
    const record = await new Promise<FinishedReceiptsCacheRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_RECEIPTS, 'readonly');
      const req = tx.objectStore(STORE_RECEIPTS).get(callerId);
      req.onsuccess = () => resolve(req.result as FinishedReceiptsCacheRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.receipts) return record.receipts;
  } catch {
    const map = readFallbackJson<Record<string, FinishedReceiptsCacheRecord>>(FALLBACK_RECEIPTS_KEY, {});
    if (map[callerId]?.receipts) return map[callerId].receipts;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`offline_receipts_${callerId}`);
      if (raw) return JSON.parse(raw) as TransactionReceipt[];
    }
  } catch {
    // Ignore parse errors
  }

  return null;
}

export async function upsertOfflineFinishedReceipt(
  callerId: string,
  receipt: TransactionReceipt
): Promise<void> {
  const existing = (await loadOfflineFinishedReceipts(callerId)) || [];
  const next = [receipt, ...existing.filter((r) => r.id !== receipt.id)].slice(0, 60);
  await saveOfflineFinishedReceipts(callerId, next);
}


export async function saveOfflineBranchProducts(
  branchId: string,
  products: EnrichedProduct[],
  meta?: { catalogVersion?: string; catalogUpdatedAt?: string }
): Promise<void> {
  const record: ProductCacheRecord = {
    branchId,
    products,
    catalogVersion: meta?.catalogVersion,
    catalogUpdatedAt: meta?.catalogUpdatedAt,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`offline_products_${branchId}`, JSON.stringify(products));
      if (meta?.catalogVersion || meta?.catalogUpdatedAt) {
        localStorage.setItem(
          `offline_products_meta_${branchId}`,
          JSON.stringify({
            catalogVersion: meta.catalogVersion || null,
            catalogUpdatedAt: meta.catalogUpdatedAt || record.updatedAt,
            updatedAt: record.updatedAt,
          })
        );
      }
    }
  } catch {
    // Ignore localStorage quota failures; IndexedDB is primary
  }

  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PRODUCTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const map = readFallbackJson<Record<string, ProductCacheRecord>>(FALLBACK_PRODUCTS_KEY, {});
    map[branchId] = record;
    writeFallbackJson(FALLBACK_PRODUCTS_KEY, map);
  }
}

export async function loadOfflineBranchProductsWithMeta(
  branchId: string
): Promise<{ products: EnrichedProduct[]; catalogVersion?: string; catalogUpdatedAt?: string; updatedAt: string } | null> {
  try {
    const db = await openOfflineDB();
    const record = await new Promise<ProductCacheRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readonly');
      const req = tx.objectStore(STORE_PRODUCTS).get(branchId);
      req.onsuccess = () => resolve(req.result as ProductCacheRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.products) {
      return {
        products: record.products,
        catalogVersion: record.catalogVersion,
        catalogUpdatedAt: record.catalogUpdatedAt,
        updatedAt: record.updatedAt,
      };
    }
  } catch {
    const map = readFallbackJson<Record<string, ProductCacheRecord>>(FALLBACK_PRODUCTS_KEY, {});
    if (map[branchId]?.products) {
      return {
        products: map[branchId].products,
        catalogVersion: map[branchId].catalogVersion,
        catalogUpdatedAt: map[branchId].catalogUpdatedAt,
        updatedAt: map[branchId].updatedAt,
      };
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const legacyRaw = localStorage.getItem(`offline_products_${branchId}`);
      if (legacyRaw) {
        const products = JSON.parse(legacyRaw) as EnrichedProduct[];
        const metaRaw = localStorage.getItem(`offline_products_meta_${branchId}`);
        const meta = metaRaw ? JSON.parse(metaRaw) : null;
        return {
          products,
          catalogVersion: meta?.catalogVersion || undefined,
          catalogUpdatedAt: meta?.catalogUpdatedAt || undefined,
          updatedAt: meta?.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore parse errors
  }

  return null;
}

export async function loadOfflineBranchProducts(
  branchId: string
): Promise<EnrichedProduct[] | null> {
  const result = await loadOfflineBranchProductsWithMeta(branchId);
  return result?.products ?? null;
}

export async function saveOfflineShoppingLists(
  callerId: string,
  lists: ShoppingList[]
): Promise<void> {
  const record: ShoppingListsCacheRecord = {
    callerId,
    lists,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`offline_lists_${callerId}`, JSON.stringify(lists));
    }
  } catch {
    // Ignore storage quota failures
  }

  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LISTS, 'readwrite');
      tx.objectStore(STORE_LISTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const map = readFallbackJson<Record<string, ShoppingListsCacheRecord>>(FALLBACK_LISTS_KEY, {});
    map[callerId] = record;
    writeFallbackJson(FALLBACK_LISTS_KEY, map);
  }
}

export async function loadOfflineShoppingLists(
  callerId: string
): Promise<ShoppingList[] | null> {
  try {
    const db = await openOfflineDB();
    const record = await new Promise<ShoppingListsCacheRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_LISTS, 'readonly');
      const req = tx.objectStore(STORE_LISTS).get(callerId);
      req.onsuccess = () => resolve(req.result as ShoppingListsCacheRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.lists) return record.lists;
  } catch {
    const map = readFallbackJson<Record<string, ShoppingListsCacheRecord>>(FALLBACK_LISTS_KEY, {});
    if (map[callerId]?.lists) return map[callerId].lists;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const legacyRaw = localStorage.getItem(`offline_lists_${callerId}`);
      if (legacyRaw) return JSON.parse(legacyRaw) as ShoppingList[];
    }
  } catch {
    // Ignore parse errors
  }

  return null;
}
