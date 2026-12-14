import { batchAppService } from '../../domains/batch/application/service';
import { queryClient } from '../../lib/queryClient';
import { BATCH_QUERY_KEYS, TEST_RESULT_QUERY_KEYS } from '../../constants/queryKeys';
import { BatchSlice, StoreSlice } from './types';
import { Batch, ElectronicSignature, TestResult, TCCS } from '../../types';
import { resolveCurrentIdentity } from '../utils/storeHelpers';
import { testResultRepository } from '../../repositories/firebase/FirebaseTestResultRepository';

export const createBatchSlice: StoreSlice<BatchSlice> = (set, get) => ({
  // --- INITIAL BATCH STATE ---
  batches: [],

  // --- BATCH ACTIONS ---
  addBatch: async (b: Batch) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      await batchAppService.createBatch(b, currentUser, state.batches, {
        activeTCCS: state.tccsList.find((t: any) => t.id === b.tccsId),
        tccsList: state.tccsList,
        productFormula: state.productFormulas.find((f: any) => f.productId === b.productId),
        productFormulas: state.productFormulas,
      });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      if (b.productId) {
        queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.byProduct(b.productId) });
      }
      await get().syncQualityAlerts();
    } catch (error: any) {
      get().notify({ type: 'ERROR', title: 'Lỗi lưu lô sản xuất', message: error.message });
      throw error;
    }
  },

  updateBatch: async (b: Batch) => {
    try {
      const state = get();
      const oldBatch = state.batches.find((item: Batch) => item.id === b.id);
      const currentUser = resolveCurrentIdentity(state);
      await batchAppService.updateBatch(b, currentUser, oldBatch);
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(b.id) });
      if (b.productId) {
        queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.byProduct(b.productId) });
      }
      await get().syncQualityAlerts();
    } catch (error: any) {
      get().notify({ type: 'ERROR', title: 'Lỗi cập nhật lô sản xuất', message: error.message });
      throw error;
    }
  },

  deleteBatch: async (id: string) => {
    try {
      const state = get();
      const batch = state.batches.find((b: Batch) => b.id === id);
      const currentUser = resolveCurrentIdentity(state);
      await batchAppService.deleteBatch(id, currentUser, batch?.batchNo);
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      await get().syncQualityAlerts();
    } catch (error: any) {
      get().notify({ type: 'ERROR', title: 'Lỗi xóa lô sản xuất', message: error.message });
      throw error;
    }
  },

  updateBatchStatus: async (
    id: string,
    status: string,
    rejectReason?: string,
    signature?: ElectronicSignature
  ) => {
    try {
      const state = get();
      const currentBatch = state.batches.find((b: Batch) => b.id === id);

      // Lấy dữ liệu an toàn thông qua TanStack Query Cache (hoặc Repository)
      let batchTestResults = queryClient.getQueryData<TestResult[]>(
        TEST_RESULT_QUERY_KEYS.byBatch(id)
      );
      if (!batchTestResults || batchTestResults.length === 0) {
        // Fallback tải trực tiếp từ DB nếu cache chưa có
        batchTestResults = await testResultRepository.findByRelation('batchId', id);
      }
      if ((!batchTestResults || batchTestResults.length === 0) && state.testResults?.length) {
        batchTestResults = state.testResults.filter((r: any) => r.batchId === id);
      }

      const currentUser = resolveCurrentIdentity(state);
      await batchAppService.updateStatus(id, status as Batch['status'], currentUser, {
        reason: rejectReason,
        currentBatch,
        batchTestResults,
        signature,
      });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      await get().syncQualityAlerts();
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi trạng thái lô',
        message: error.message || 'Không thể cập nhật trạng thái lô',
      });
      throw error;
    }
  },

  approveBatchRelease: async (
    id: string,
    signature?: ElectronicSignature,
    options?: { reason?: string }
  ) => {
    try {
      const state = get();
      const currentBatch = state.batches.find((b: Batch) => b.id === id);

      let batchTestResults = queryClient.getQueryData<TestResult[]>(
        TEST_RESULT_QUERY_KEYS.byBatch(id)
      );
      if (!batchTestResults || batchTestResults.length === 0) {
        batchTestResults = await testResultRepository.findByRelation('batchId', id);
      }
      if ((!batchTestResults || batchTestResults.length === 0) && state.testResults?.length) {
        batchTestResults = state.testResults.filter((r: any) => r.batchId === id);
      }

      const currentUser = resolveCurrentIdentity(state);
      const releasedBatch = await batchAppService.approveRelease(id, currentUser, {
        signature,
        reason: options?.reason,
        batchTestResults,
      });

      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      await get().syncQualityAlerts();
      return releasedBatch;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi xuất xưởng lô',
        message: error.message || 'Không thể xuất xưởng lô',
      });
      throw error;
    }
  },

  submitBpr: async (id: string, comment?: string) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      const result = await batchAppService.submitBpr(id, currentUser, { comment });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      return result;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi nộp hồ sơ BPR',
        message: error.message || 'Không thể nộp hồ sơ BPR',
      });
      throw error;
    }
  },

  startBprReview: async (id: string, comment?: string) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      const result = await batchAppService.startBprReview(id, currentUser, { comment });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      return result;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi bắt đầu thẩm tra BPR',
        message: error.message || 'Không thể bắt đầu thẩm tra BPR',
      });
      throw error;
    }
  },

  approveBpr: async (id: string, comment?: string) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      const result = await batchAppService.approveBpr(id, currentUser, { comment });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      return result;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi phê duyệt BPR',
        message: error.message || 'Không thể phê duyệt BPR',
      });
      throw error;
    }
  },

  rejectBpr: async (id: string, reason: string) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      const result = await batchAppService.rejectBpr(id, reason, currentUser);
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      return result;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi từ chối BPR',
        message: error.message || 'Không thể từ chối BPR',
      });
      throw error;
    }
  },

  updateBatchProgress: async (id: string, progressPercent: number) => {
    try {
      await batchAppService.updateProgress(id, progressPercent, get().user);
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
    } catch (e: any) {
      console.error('Lỗi cập nhật tiến độ lô', e);
    }
  },

  evaluateInspection: async (
    id: string,
    status: 'PASS' | 'FAIL',
    reason?: string,
    testResultsOverride?: TestResult[],
    tccsOverride?: TCCS,
    calculationOverride?: any
  ) => {
    try {
      const state = get();
      const currentUser = resolveCurrentIdentity(state);
      const targetBatch = state.batches.find((b: Batch) => b.id === id);
      const activeTccs =
        tccsOverride ||
        (targetBatch as any)?.tccs ||
        (targetBatch as any)?.tccsSnapshot ||
        state.tccsList.find(
          (t: any) => t.id === targetBatch?.tccsId || t.id === (targetBatch as any)?.tccs?.id
        ) ||
        state.tccsList.find((t: any) => t.productId === targetBatch?.productId && t.isActive);

      let batchResults: TestResult[] = testResultsOverride || [];
      if (batchResults.length === 0) {
        try {
          const { fetchTestResultsByBatchId } = await import('../../services/testResultService');
          const serverResults = await fetchTestResultsByBatchId(id);
          if (serverResults && serverResults.length > 0) {
            batchResults = serverResults;
          }
        } catch (fetchErr) {
          console.warn('[BatchSlice] Lỗi nạp kết quả kiểm nghiệm từ server:', fetchErr);
        }
      }

      if (batchResults.length === 0) {
        const allResults =
          state.allTestResults && state.allTestResults.length > 0
            ? state.allTestResults
            : state.testResults;
        const normalizedBatchNo = (targetBatch?.batchNo || '').trim().toLowerCase();
        batchResults = allResults.filter((r: any) => {
          if (!r) return false;
          const trBatchId = (r.batchId || '').trim();
          const trBatchNo = (r.batchNo || (r.batch as any)?.batchNo || '').trim().toLowerCase();
          return (
            trBatchId === id ||
            (normalizedBatchNo && trBatchId.toLowerCase() === normalizedBatchNo) ||
            (normalizedBatchNo && trBatchNo === normalizedBatchNo)
          );
        });
      } else {
        // Nếu truyền danh sách tổng hợp (sourceResults), lọc chuẩn xác theo Lô hiện tại
        const normalizedBatchNo = (targetBatch?.batchNo || '').trim().toLowerCase();
        const filteredForBatch = batchResults.filter((r: any) => {
          if (!r) return false;
          const trBatchId = (r.batchId || '').trim();
          const trBatchNo = (r.batchNo || (r.batch as any)?.batchNo || '').trim().toLowerCase();
          return (
            trBatchId === id ||
            (normalizedBatchNo && trBatchId.toLowerCase() === normalizedBatchNo) ||
            (normalizedBatchNo && trBatchNo === normalizedBatchNo)
          );
        });
        if (filteredForBatch.length > 0) {
          batchResults = filteredForBatch;
        }
      }

      const result = await batchAppService.evaluateInspection({
        batchId: id,
        status,
        currentUser,
        reason,
        expectedVersion: targetBatch?.version,
        tccs: activeTccs,
        testResults: batchResults,
        calculation: calculationOverride,
      });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: BATCH_QUERY_KEYS.detail(id) });
      queryClient.invalidateQueries({ queryKey: TEST_RESULT_QUERY_KEYS.all });
      queryClient.invalidateQueries({ queryKey: TEST_RESULT_QUERY_KEYS.byBatch(id) });
      get().notify({
        type: 'SUCCESS',
        title: 'Đánh giá kiểm nghiệm thành công',
        message: `Đã xác nhận kết luận: ${status === 'PASS' ? 'ĐẠT (PASS)' : 'KHÔNG ĐẠT (FAIL)'}`,
      });
      return result;
    } catch (error: any) {
      get().notify({
        type: 'ERROR',
        title: 'Lỗi đánh giá kiểm nghiệm',
        message: error.message || 'Không thể ghi nhận đánh giá',
      });
      throw error;
    }
  },
});
