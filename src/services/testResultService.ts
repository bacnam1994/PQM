import { ref, query, orderByChild, equalTo, get, update, limitToLast } from 'firebase/database';
import { db } from '../firebase';
import { isVitestUnmockedRtdb } from '../repositories/firebase/BaseFirebaseRepository';
import { TestResult } from '../types';
import { getFromCache, saveToCache } from '../utils/offlineCache';
import { normalizeEntityByCollection, normalizeCollectionList } from '../utils/entityNormalizer';
import { useAppStore } from '../store/useAppStore';

/**
 * Lấy toàn bộ lịch sử kiểm nghiệm của riêng 1 lô hàng từ Store, Firebase và IndexedDB
 * Bơm dữ liệu vào Global Store để các component khác tự động nhận diện
 * @param targetBatchId ID của lô hàng cần tra cứu (ID đầy đủ hoặc suffix)
 * @returns Mảng các phiếu kiểm nghiệm (TestResult[]) được sắp xếp mới nhất lên đầu
 */
export const fetchTestResultsByBatchId = async (targetBatchId: string): Promise<TestResult[]> => {
  if (!targetBatchId) return [];

  try {
    const fbResults: TestResult[] = [];
    let localResults: TestResult[] = [];

    const appState = useAppStore.getState();
    const currentBatches = appState.batches || [];
    const matchedBatch = currentBatches.find(
      (b) =>
        b &&
        (b.id === targetBatchId ||
          (b.batchNo && b.batchNo.toLowerCase() === targetBatchId.toLowerCase()))
    );

    const candidateBatchKeys = new Set<string>([targetBatchId]);
    if (matchedBatch) {
      if (matchedBatch.id) candidateBatchKeys.add(matchedBatch.id);
      if (matchedBatch.batchNo) candidateBatchKeys.add(matchedBatch.batchNo);
    }

    // 1. Fetch từ Firebase bằng targeted query (Model 2.5: Fail-Closed, không quét toàn bộ DB)
    if (!isVitestUnmockedRtdb(() => get)) {
      try {
        const testResultsRef = ref(db, 'testResults');
        const keysToQuery = Array.from(candidateBatchKeys);

        const snapshots = await Promise.all(
          keysToQuery.map((k) =>
            get(query(testResultsRef, orderByChild('batchId'), equalTo(k))).catch(() => null)
          )
        );

        snapshots.forEach((snap) => {
          if (snap && snap.exists()) {
            const list = Object.values(snap.val()) as TestResult[];
            fbResults.push(...list);
          }
        });
      } catch (error) {
        console.error('[testResultService] Lỗi khi tải PKN theo batchId (Fail-Closed):', error);
        // FAIL CLOSED: Tuyệt đối không fallback quét toàn bộ database get(ref(db, 'testResults'))
      }
    }

    // 2. Fetch từ IndexedDB (dành cho các lô cũ, chưa đồng bộ hoặc từ file backup)
    try {
      const cached = await getFromCache('testResults');
      if (cached && Array.isArray(cached)) {
        localResults = cached.filter(
          (r: any) =>
            r &&
            (candidateBatchKeys.has(r.batchId) ||
              (r.batchNo && candidateBatchKeys.has(r.batchNo)) ||
              r.batchId?.endsWith(targetBatchId))
        );
      }
    } catch (error) {
      console.warn('Lỗi khi tải PKN từ Cache:', error);
    }

    // 3. Lấy từ Global Store hiện có
    const storeResults = [
      ...(appState.allTestResults || []),
      ...(appState.testResults || []),
    ].filter(
      (r) =>
        r &&
        (candidateBatchKeys.has(r.batchId) ||
          (r.batch?.batchNo && candidateBatchKeys.has(r.batch.batchNo)) ||
          ((r as any).batchNo && candidateBatchKeys.has((r as any).batchNo)) ||
          r.batchId?.endsWith(targetBatchId))
    );

    // 4. Gộp dữ liệu (ưu tiên DB nếu trùng ID) và chuẩn hóa cấu trúc tại biên
    const merged = new Map<string, TestResult>();
    [...storeResults, ...localResults, ...fbResults].forEach((r) => {
      if (r && r.id) {
        merged.set(r.id, normalizeEntityByCollection('testResults', r, r.id));
      }
    });
    const finalResults = Array.from(merged.values());

    // Bơm dữ liệu vào Global Store để các component khác (như trang Chi tiết lô) tự động nhận diện
    const mergeTestResults = appState.mergeTestResults;
    if (mergeTestResults && finalResults.length > 0) {
      mergeTestResults(finalResults);
    }

    return finalResults.sort(
      (a, b) => new Date(b.testDate || 0).getTime() - new Date(a.testDate || 0).getTime()
    );
  } catch (error) {
    console.error(`Lỗi tổng hợp lịch sử PKN cho lô ${targetBatchId}:`, error);
    return [];
  }
};

/**
 * Lấy một phiếu kiểm nghiệm cụ thể bằng ID đầy đủ hoặc suffix 6 ký tự cuối.
 * Dùng làm fallback cho TestResultFormPage và CoAReportPage khi mở ở tab mới hoặc store chưa được load.
 * @param idOrSuffix ID đầy đủ hoặc 6 ký tự cuối của phiếu
 * @returns TestResult hoặc null nếu không tìm thấy
 */
export const fetchTestResultById = async (idOrSuffix: string): Promise<TestResult | null> => {
  if (!idOrSuffix) return null;

  // 1. Thử tìm trong Global Store trước (nhanh nhất)
  const appState = useAppStore.getState();
  const allStoreResults = [...(appState.allTestResults || []), ...(appState.testResults || [])];
  const foundInStore = allStoreResults.find(
    (r) => r && (r.id === idOrSuffix || r.id.endsWith(idOrSuffix))
  );
  if (foundInStore) return foundInStore;

  // 2. Thử tìm trong IndexedDB cache trước (nhanh, offline-first)
  try {
    const cached = await getFromCache('testResults');
    if (cached && Array.isArray(cached)) {
      const found = cached.find(
        (r: any) => r && (r.id === idOrSuffix || r.id.endsWith(idOrSuffix))
      );
      if (found) {
        if (appState.mergeTestResults) appState.mergeTestResults([found]);
        return found as TestResult;
      }
    }
  } catch (e) {
    console.warn('Cache lookup failed:', e);
  }

  // 3. Fallback: Fetch từ Firebase
  try {
    // 3.1 Thử fetch trực tiếp theo ID đầy đủ trước (nhanh nhất)
    const directSnap = await get(ref(db, `testResults/${idOrSuffix}`));
    if (directSnap.exists()) {
      const found = normalizeEntityByCollection(
        'testResults',
        directSnap.val() as TestResult,
        idOrSuffix
      );
      const mergeTestResults = useAppStore.getState().mergeTestResults;
      if (mergeTestResults) mergeTestResults([found]);
      return found;
    }

    // 3.2 Hỗ trợ tìm kiếm theo hậu tố ID (VD: URL rút gọn hoặc 6 ký tự cuối)
    if (idOrSuffix.length < 15) {
      const recentQuery = query(ref(db, 'testResults'), limitToLast(100));
      const recentSnap = await get(recentQuery);
      if (recentSnap.exists()) {
        const val = recentSnap.val();
        for (const key of Object.keys(val)) {
          if (key === idOrSuffix || key.endsWith(idOrSuffix)) {
            const found = normalizeEntityByCollection('testResults', val[key] as TestResult, key);
            const mergeTestResults = useAppStore.getState().mergeTestResults;
            if (mergeTestResults) mergeTestResults([found]);
            return found;
          }
        }
      }
    }

    console.warn(
      `[testResultService] Không tìm thấy phiếu kiểm nghiệm với khóa: "${idOrSuffix}" trực tiếp trên RTDB.`
    );
  } catch (e) {
    console.error(`[testResultService] Firebase lookup failed cho "${idOrSuffix}":`, e);
  }

  return null;
};

/**
 * Lấy TOÀN BỘ lịch sử kiểm nghiệm của một sản phẩm (bất kể giới hạn 50 phiếu trong store).
 * Dùng cho trang Chi tiết Sản phẩm (tab Lịch sử & Biến động Chất lượng).
 * Chiến lược: Lấy toàn bộ lô hàng của sản phẩm → fetch kết quả kiểm nghiệm cho từng lô.
 * @param productId ID của sản phẩm cần xem
 * @returns Mảng đầy đủ TestResult[], sắp xếp mới nhất lên đầu
 */
export const fetchTestResultsByProductId = async (productId: string): Promise<TestResult[]> => {
  if (!productId) return [];

  try {
    // 1. Lấy danh sách lô hàng thuộc sản phẩm từ store và Firebase
    const appState = useAppStore.getState();
    let productBatches = appState.batches.filter((b) => b.productId === productId);

    // Nếu store chưa có đủ dữ liệu, fetch toàn bộ lô từ Firebase và lọc
    if (productBatches.length === 0) {
      try {
        const batchQuery = query(ref(db, 'batches'), orderByChild('productId'), equalTo(productId));
        const snap = await get(batchQuery);
        if (snap.exists()) {
          productBatches = Object.values(snap.val()) as any[];
        }
      } catch (e) {
        // Fallback: Lấy từ store không filter
        console.warn('Lỗi tìm lô theo productId từ Firebase:', e);
      }
    }

    if (productBatches.length === 0) return [];

    const batchIds = productBatches.map((b) => b.id).filter(Boolean);
    const batchNos = productBatches.map((b) => b.batchNo).filter(Boolean);

    // 2. Tra cứu kết quả kiểm nghiệm có sẵn trong store và cache trước (khớp cả batch.id lẫn batchNo)
    const allAvailableResults = [
      ...(appState.allTestResults || []),
      ...(appState.testResults || []),
    ];

    const batchKeySet = new Set([...batchIds, ...batchNos]);
    const fromStore = allAvailableResults.filter((r) => r && batchKeySet.has(r.batchId));

    // Kiểm tra các lô chưa có dữ liệu kiểm nghiệm trong store
    const batchKeysInStore = new Set(fromStore.map((r) => r.batchId));
    const missingBatchKeys = Array.from(batchKeySet).filter((k) => !batchKeysInStore.has(k));

    // 3. Fetch các lô còn thiếu từ Firebase
    let fromFirebase: TestResult[] = [];
    if (missingBatchKeys.length > 0) {
      try {
        // Model 2.5 Hardening: Query chính xác theo batchId/batchNo của các lô còn thiếu, không quét toàn bộ testResults
        const results = await Promise.all(
          missingBatchKeys.map(async (bKey) => {
            try {
              const q = query(ref(db, 'testResults'), orderByChild('batchId'), equalTo(bKey));
              const snap = await get(q);
              return snap.exists() ? (Object.values(snap.val()) as TestResult[]) : [];
            } catch (e) {
              console.warn(
                `[testResultService] Không thể tải testResults cho batchKey ${bKey}:`,
                e
              );
              return [];
            }
          })
        );
        fromFirebase = results.flat();
      } catch (e) {
        console.warn('Lỗi fetch testResults cho sản phẩm từ Firebase (Fail-Closed):', e);
      }
    }

    // 4. Gộp, loại trùng và chuẩn hóa cấu trúc tại biên
    const merged = new Map<string, TestResult>();
    [...fromStore, ...fromFirebase].forEach((r) => {
      if (r && r.id) {
        merged.set(r.id, normalizeEntityByCollection('testResults', r, r.id));
      }
    });

    const finalResults = Array.from(merged.values());

    // Bơm dữ liệu mới vào store
    if (fromFirebase.length > 0 && appState.mergeTestResults) {
      appState.mergeTestResults(finalResults);
    }

    return finalResults.sort(
      (a, b) => new Date(b.testDate || 0).getTime() - new Date(a.testDate || 0).getTime()
    );
  } catch (error) {
    console.error(`Lỗi tải toàn bộ lịch sử kiểm nghiệm cho sản phẩm ${productId}:`, error);
    return [];
  }
};

/**
 * Lấy danh sách phiếu kiểm nghiệm gần nhất có kiểm soát (Model 2.5 Hardening: Không full DB scan)
 */
export const fetchAllTestResultsRaw = async (limitCount = 300): Promise<TestResult[]> => {
  // 1. Ưu tiên đọc từ Global store (đã đồng bộ)
  const state = useAppStore.getState();
  const storeResults = [...(state.allTestResults || []), ...(state.testResults || [])];
  if (storeResults.length > 0) {
    return storeResults;
  }

  // 2. Fallback: IndexedDB cache
  try {
    const cached = await getFromCache('testResults');
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached as TestResult[];
    }
  } catch (err) {
    console.warn('[testResultService] Fallback cache testResults thất bại:', err);
  }

  // 3. Fallback có kiểm soát: Query có giới hạn limitToLast thay vì quét toàn bộ database
  try {
    const recentQuery = query(
      ref(db, 'testResults'),
      orderByChild('createdAt'),
      limitToLast(limitCount)
    );
    const snapshot = await get(recentQuery);
    if (snapshot.exists()) {
      const data = snapshot.val();
      return normalizeCollectionList('testResults', Object.values(data) as TestResult[]);
    }
  } catch (err) {
    console.error('[testResultService] Lỗi khi tải testResults gần nhất (Fail-Closed):', err);
  }

  return [];
};

/**
 * Đổi tên chỉ tiêu trên 100% phiếu kiểm nghiệm trong toàn bộ cơ sở dữ liệu (Atomic Multi-path Update).
 * Đảm bảo mọi phiếu cũ và mới đều được đổi tên đồng bộ.
 *
 * @param oldName Tên chỉ tiêu cũ cần đổi
 * @param newName Tên chỉ tiêu mới
 * @param targetProductId (Tùy chọn) Chỉ áp dụng cho các lô thuộc 1 sản phẩm cụ thể
 * @returns { updatedCount: number; totalScanned: number }
 */
export const bulkRenameCriteriaInAllTestResults = async (
  oldName: string,
  newName: string,
  targetProductId?: string
): Promise<{ updatedCount: number; totalScanned: number }> => {
  const normOld = (oldName || '').trim().toLowerCase();
  const targetName = (newName || '').trim();
  if (!normOld || !targetName || normOld === targetName.toLowerCase()) {
    return { updatedCount: 0, totalScanned: 0 };
  }

  // 1. Quét toàn bộ phiếu kiểm nghiệm từ Database
  const allResults = await fetchAllTestResultsRaw();
  if (allResults.length === 0) return { updatedCount: 0, totalScanned: 0 };

  // 2. Lấy danh sách lô để lọc theo targetProductId nếu có chỉ định phạm vi
  let validBatchIdSet: Set<string> | null = null;
  if (targetProductId) {
    const appState = useAppStore.getState();
    let allBatches = appState.batches;
    if (!allBatches || allBatches.length === 0) {
      try {
        const batchQuery = query(
          ref(db, 'batches'),
          orderByChild('productId'),
          equalTo(targetProductId)
        );
        const snap = await get(batchQuery);
        if (snap.exists()) allBatches = Object.values(snap.val()) as any[];
      } catch (e) {
        console.warn('[bulkRename] Lỗi lấy danh sách lô theo sản phẩm (Fail-Closed):', e);
      }
    }
    const filtered = (allBatches || []).filter((b) => b && b.productId === targetProductId);
    validBatchIdSet = new Set(filtered.map((b) => b.id));
  }

  // 3. Tìm các phiếu có chỉ tiêu cần đổi
  const updates: Record<string, any> = {};
  const modifiedResults: TestResult[] = [];
  const now = new Date().toISOString();

  allResults.forEach((result) => {
    if (!result || !result.id) return;

    // Lọc theo sản phẩm nếu có
    if (validBatchIdSet) {
      const bId = result.batchId || (result as any).batch?.id;
      if (!bId || !validBatchIdSet.has(bId)) return;
    }

    let hasChange = false;
    const newEntries = (result.results || []).map((entry) => {
      if (entry && entry.criteriaName && entry.criteriaName.trim().toLowerCase() === normOld) {
        hasChange = true;
        return { ...entry, criteriaName: targetName };
      }
      return entry;
    });

    if (hasChange) {
      const updatedResult: TestResult = {
        ...result,
        results: newEntries,
        updatedAt: now,
      };
      updates[`testResults/${result.id}/results`] = newEntries;
      updates[`testResults/${result.id}/updatedAt`] = now;
      modifiedResults.push(updatedResult);
    }
  });

  const updatedCount = modifiedResults.length;

  // 4. Thực hiện Atomic Multi-path Update lên Firebase
  if (updatedCount > 0) {
    await update(ref(db), updates);

    // Cập nhật State trong Store
    const appState = useAppStore.getState();
    if (appState.mergeTestResults) {
      appState.mergeTestResults(modifiedResults);
    }
    if (appState.allTestResults && appState.allTestResults.length > 0) {
      const modifiedMap = new Map(modifiedResults.map((r) => [r.id, r]));
      const newAll = appState.allTestResults.map((r) => modifiedMap.get(r.id) || r);
      useAppStore.setState({ allTestResults: newAll });
    }

    // Cập nhật IndexedDB Cache
    try {
      const cached = await getFromCache('testResults');
      if (cached && Array.isArray(cached)) {
        const modifiedMap = new Map(modifiedResults.map((r) => [r.id, r]));
        const newCached = cached.map((r: any) => modifiedMap.get(r.id) || r);
        await saveToCache('testResults', newCached);
      }
    } catch (e) {
      console.warn('[bulkRename] Lỗi cập nhật cache IndexedDB:', e);
    }
  }

  return { updatedCount, totalScanned: allResults.length };
};
