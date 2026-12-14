import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import CoAReport from '../../components/features/CoAReport';
import { useDataGraph, HydratedTestResult, HydratedBatch } from '../../hooks/useDataGraph';
import { useAppStore } from '../../store/useAppStore';
import {
  ArrowLeftIcon,
  PrinterIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  ShieldExclamationIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { fetchTestResultsByBatchId, fetchTestResultById } from '../../services/testResultService';
import { ensureArray } from '../../utils';
import { resolveCurrentIdentity } from '../../store/utils/storeHelpers';
import { TestResult, TestResultEntry, TCCS } from '../../types';
import {
  verifyEvaluationSnapshotIntegrity,
  validateEvaluationSnapshot,
} from '../../domain/evaluation/EvaluationSnapshotBuilder';
import { QualityEvaluationEngine } from '../../domain/evaluation/QualityEvaluationEngine';
import { coaService } from '../../domains/coa/application/service';
import { AnatomyVerificationRig } from '../../components/system/AnatomyVerificationRig';
import { EvaluationSnapshotModal } from '../../components/features/EvaluationSnapshotModal';
import { ConfirmationModal } from '../../components/ui/CommonUI';

const CoAReportPage = () => {
  const { batchId, id } = useParams();
  const navigate = useNavigate();
  const { batches, testResults: hydratedResults, allTestResultsHydrated } = useDataGraph();
  const productFormulas = useAppStore((state) => (state as any).productFormulas || []);
  const tccsList = useAppStore((state) => state.tccsList);

  const [result, setResult] = useState<HydratedTestResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [failClosedReason, setFailClosedReason] = useState<string | null>(null);
  const [formula, setFormula] = useState<any>(null);
  const [showRig, setShowRig] = useState(false);
  const [showSnapshotModal, setShowSnapshotModal] = useState(false);
  const [isResealConfirmOpen, setIsResealConfirmOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const handleResealSnapshot = () => {
    setIsResealConfirmOpen(true);
  };

  const executeResealSnapshot = async () => {
    setIsResealConfirmOpen(false);
    try {
      setLoading(true);
      const appState = useAppStore.getState();
      const currentUser = appState.user;
      if (id) {
        const rawResult = await fetchTestResultById(id);
        if (rawResult) {
          const matchedBatch = appState.batches.find(
            (b) => b.id === rawResult.batchId || (b.batchNo && b.batchNo === rawResult.batchId)
          );
          const matchedTccs =
            (rawResult.tccsId ? appState.tccsList.find((t) => t.id === rawResult.tccsId) : null) ||
            (matchedBatch as any)?.tccs ||
            (matchedBatch?.productId
              ? appState.tccsList.find((t) => t.productId === matchedBatch.productId && t.isActive)
              : null);

          const freshSnapshot = QualityEvaluationEngine.evaluate(
            rawResult,
            matchedTccs,
            currentUser
          );
          const updated = {
            ...rawResult,
            evaluationSnapshot: freshSnapshot,
            evaluationHash: freshSnapshot.evaluationHash,
          };
          await appState.updateTestResult(updated);
          setFailClosedReason(null);
          appState.notify({
            type: 'SUCCESS',
            title: 'Đã tái niêm phong',
            message: 'Đã cập nhật chữ ký băm toàn vẹn ALCOA+ SHA-256 cho phiếu kiểm nghiệm.',
          });
          setReloadTick((t) => t + 1);
        }
      } else if (batchId) {
        const matchedBatch = appState.batches.find(
          (b) => b.id === batchId || b.id.endsWith(batchId)
        );
        const fetchedResults = await fetchTestResultsByBatchId(batchId);
        const latestRes = fetchedResults[fetchedResults.length - 1];
        if (latestRes) {
          const matchedTccs =
            (matchedBatch?.tccsId
              ? appState.tccsList.find((t) => t.id === matchedBatch.tccsId)
              : null) ||
            (matchedBatch?.productId
              ? appState.tccsList.find((t) => t.productId === matchedBatch.productId && t.isActive)
              : null);
          const freshSnapshot = QualityEvaluationEngine.evaluate(
            latestRes,
            matchedTccs,
            currentUser
          );
          await appState.updateTestResult({
            ...latestRes,
            evaluationSnapshot: freshSnapshot,
            evaluationHash: freshSnapshot.evaluationHash,
          });
          setFailClosedReason(null);
          appState.notify({
            type: 'SUCCESS',
            title: 'Đã tái niêm phong',
            message: 'Đã cập nhật chữ ký băm toàn vẹn ALCOA+ SHA-256 cho CoA tổng hợp của lô.',
          });
          setReloadTick((t) => t + 1);
        }
      }
    } catch (err: any) {
      useAppStore.getState().notify({
        type: 'ERROR',
        title: 'Lỗi tái niêm phong',
        message: 'Không thể tái niêm phong: ' + (err.message || String(err)),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      setLoading(true);
      setNotFound(false);
      setFailClosedReason(null);
      try {
        const appState = useAppStore.getState();
        const storeBatches = appState.batches || [];
        const storeProducts = appState.products || [];
        const storeTccsList = appState.tccsList || [];
        const storeFormulas = (appState as any).productFormulas || [];

        if (id) {
          // 1. In Phiếu riêng lẻ
          // Bước 1: Tìm trong Store hoặc Cache hoặc Firebase
          let rawResult: TestResult | null = null;

          const sourceData =
            allTestResultsHydrated.length > 0 ? allTestResultsHydrated : hydratedResults;
          const resFromStore = sourceData.find((r) => r && (r.id === id || r.id.endsWith(id)));

          if (resFromStore) {
            rawResult = resFromStore;
          } else {
            rawResult = await fetchTestResultById(id);
          }

          if (!isMounted) return;

          if (!rawResult) {
            setNotFound(true);
            return;
          }

          // Bước 2: Hydrate Batch, Product, TCCS đầy đủ trước khi thẩm tra niêm phong
          let hydratedBatch: HydratedBatch | undefined = undefined;
          let batchProduct = undefined;
          let batchTccs: TCCS | undefined = undefined;

          // Tìm Batch
          if (rawResult.batchId) {
            hydratedBatch = batches.find(
              (b) => b.id === rawResult!.batchId || b.id.endsWith(rawResult!.batchId)
            );
            if (!hydratedBatch) {
              const localBatch = storeBatches.find(
                (b) => b.id === rawResult!.batchId || b.id.endsWith(rawResult!.batchId)
              );
              if (localBatch) {
                hydratedBatch = { ...localBatch };
              } else {
                try {
                  const b = await coaService.fetchBatchFallback(rawResult.batchId);
                  if (b) {
                    hydratedBatch = b as HydratedBatch;
                  }
                } catch (e) {
                  console.warn('Batch fetch failed:', e);
                }
              }
            }
          }

          // Tìm Product
          if (hydratedBatch) {
            batchProduct = hydratedBatch.product;
            if (!batchProduct && hydratedBatch.productId) {
              batchProduct = storeProducts.find((p) => p.id === hydratedBatch!.productId);
              if (!batchProduct) {
                try {
                  const p = await coaService.fetchProductFallback(hydratedBatch.productId);
                  if (p) {
                    batchProduct = p;
                  }
                } catch (e) {
                  console.warn('Product fetch failed:', e);
                }
              }
            }

            // Tìm TCCS
            batchTccs = hydratedBatch.tccs;
            if (!batchTccs) {
              if (hydratedBatch.tccsId) {
                batchTccs = storeTccsList.find((t) => t.id === hydratedBatch!.tccsId);
                if (!batchTccs) {
                  try {
                    const t = await coaService.fetchTccsFallback(hydratedBatch.tccsId);
                    if (t) {
                      batchTccs = t;
                    }
                  } catch (e) {
                    console.warn('TCCS fetch failed:', e);
                  }
                }
              }

              // Nếu vẫn chưa có TCCS, tìm theo productId và ngày sản xuất
              if (!batchTccs && hydratedBatch.productId) {
                const productTccs = storeTccsList
                  .filter((t) => t.productId === hydratedBatch!.productId)
                  .sort(
                    (a, b) => new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime()
                  );
                if (productTccs.length > 0) {
                  if (hydratedBatch.mfgDate) {
                    const mfgTime = new Date(hydratedBatch.mfgDate).getTime();
                    const match = productTccs.find(
                      (t) => new Date(t.issueDate).getTime() <= mfgTime
                    );
                    batchTccs = match || productTccs[productTccs.length - 1];
                  } else {
                    batchTccs = productTccs[0];
                  }
                }
              }
            }

            hydratedBatch.product = batchProduct;
            hydratedBatch.tccs = batchTccs;
          }

          // [ALCOA+ TAMPER DETECTION & GxP INTEGRITY GATE]
          // Nếu phiếu đã có Bản chụp thẩm định niêm phong (EvaluationSnapshot):
          if (rawResult.evaluationSnapshot) {
            const isSnapValid = verifyEvaluationSnapshotIntegrity(
              rawResult.evaluationSnapshot,
              rawResult.id,
              rawResult.batchId
            );

            const isOfficiallySealed =
              rawResult.workflowStatus === 'APPROVED' || rawResult.workflowStatus === 'RELEASED';

            if (!isSnapValid) {
              if (isOfficiallySealed) {
                if (isMounted) {
                  setFailClosedReason(
                    'CẢNH BÁO BẢO MẬT ALCOA+: Chữ ký băm toàn vẹn (SHA-256 Hash) của Evaluation Snapshot không khớp. Dữ liệu đã bị can thiệp trái phép!'
                  );
                }
                return;
              } else {
                // Phiếu đang soạn thảo hoặc chưa niêm phong chính thức -> Tự động tái tính toán snapshot nội bộ
                const updatedSnapshot = QualityEvaluationEngine.evaluate(rawResult, batchTccs, {
                  email:
                    (rawResult as any).testedBy ||
                    (rawResult as any).approvedBy ||
                    'qa@vbiotech.vn',
                });
                rawResult.evaluationSnapshot = updatedSnapshot;
                rawResult.overallStatus = updatedSnapshot.overallStatus;
              }
            } else {
              // Khi thông tin Phiếu kiểm nghiệm có thay đổi, tự động tái thẩm định và cập nhật snapshot nếu chưa niêm phong chính thức
              const validation = validateEvaluationSnapshot(
                rawResult.evaluationSnapshot,
                rawResult,
                batchTccs
              );
              if (!validation.isValid && !isOfficiallySealed) {
                const updatedSnapshot = QualityEvaluationEngine.evaluate(rawResult, batchTccs, {
                  email:
                    (rawResult as any).testedBy ||
                    (rawResult as any).approvedBy ||
                    'qa@vbiotech.vn',
                });
                rawResult.evaluationSnapshot = updatedSnapshot;
                rawResult.overallStatus = updatedSnapshot.overallStatus;
              }
            }
          }

          const finalResult: HydratedTestResult = {
            ...rawResult,
            batch: hydratedBatch,
            product: batchProduct || (rawResult as any).product,
          };

          if (isMounted) {
            setResult(finalResult);
          }

          // Tải công thức sản phẩm liên quan
          const prodId = hydratedBatch?.productId;
          if (prodId) {
            let fetchedFormula = storeFormulas.find((f: any) => f.productId === prodId);
            if (!fetchedFormula) {
              fetchedFormula = await coaService.fetchFormulaByProductIdFallback(prodId);
            }
            if (isMounted) {
              setFormula(fetchedFormula || null);
            }
          }
        } else if (batchId) {
          // 2. In CoA Tổng hợp
          let batch = batches.find((b) => b.id === batchId || b.id.endsWith(batchId));
          if (!batch) {
            const localBatch = storeBatches.find((b) => b.id === batchId || b.id.endsWith(batchId));
            if (localBatch) {
              batch = { ...localBatch };
            } else {
              try {
                const b = await coaService.fetchBatchFallback(batchId);
                if (b) {
                  batch = b as HydratedBatch;
                }
              } catch (e) {
                console.warn('Batch fetch failed:', e);
              }
            }
          }

          if (!batch) {
            if (isMounted) setNotFound(true);
            return;
          }

          // Tải thông tin sản phẩm nếu thiếu
          let batchProduct = batch.product;
          if (!batchProduct && batch.productId) {
            batchProduct = storeProducts.find((p) => p.id === batch!.productId);
            if (!batchProduct) {
              try {
                const p = await coaService.fetchProductFallback(batch.productId);
                if (p) {
                  batchProduct = p;
                }
              } catch (e) {
                console.warn('Product fetch failed:', e);
              }
            }
          }

          // Tải TCCS nếu thiếu
          let batchTccs = batch.tccs;
          if (!batchTccs) {
            if (batch.tccsId) {
              batchTccs = storeTccsList.find((t) => t.id === batch!.tccsId);
              if (!batchTccs) {
                try {
                  const t = await coaService.fetchTccsFallback(batch.tccsId);
                  if (t) {
                    batchTccs = t;
                  }
                } catch (e) {
                  console.warn('TCCS fetch failed:', e);
                }
              }
            }

            if (!batchTccs && batch.productId) {
              const productTccs = storeTccsList
                .filter((t) => t.productId === batch!.productId)
                .sort((a, b) => new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime());
              if (productTccs.length > 0) {
                if (batch.mfgDate) {
                  const mfgTime = new Date(batch.mfgDate).getTime();
                  const match = productTccs.find((t) => new Date(t.issueDate).getTime() <= mfgTime);
                  batchTccs = match || productTccs[productTccs.length - 1];
                } else {
                  batchTccs = productTccs[0];
                }
              }
            }
          }

          batch.product = batchProduct;
          batch.tccs = batchTccs;

          // Lấy toàn bộ kết quả kiểm nghiệm của Lô (kết hợp server và store cho cả batch.id & batch.batchNo)
          const fetchedResults = await fetchTestResultsByBatchId(batchId);
          if (!isMounted) return;

          const sourceStoreResults =
            allTestResultsHydrated.length > 0 ? allTestResultsHydrated : hydratedResults;
          const storeMatched = sourceStoreResults.filter(
            (r) =>
              r &&
              (r.batchId === batch!.id ||
                r.batchId === batchId ||
                (batch!.batchNo && r.batchId === batch!.batchNo))
          );

          const mergedById = new Map<string, TestResult>();
          storeMatched.forEach((r) => mergedById.set(r.id, r));
          fetchedResults.forEach((r) => mergedById.set(r.id, r));

          const allBatchResults = Array.from(mergedById.values());
          if (allBatchResults.length === 0) {
            setNotFound(true);
            return;
          }

          // Sắp xếp theo thời gian kiểm nghiệm tăng dần để phiếu mới nhất ghi đè phiếu cũ
          const resultsForBatch = [...allBatchResults].sort((a, b) =>
            String(a.testDate || a.createdAt || '').localeCompare(
              String(b.testDate || b.createdAt || '')
            )
          );
          const consolidatedResultsMap = new Map<string, TestResultEntry>();
          resultsForBatch.forEach((res: TestResult) => {
            ensureArray(res.results).forEach((entry) => {
              if (entry && entry.criteriaName) {
                const key = entry.criteriaName.trim().toLowerCase();
                consolidatedResultsMap.set(key, entry);
              }
            });
          });

          const finalResults = Array.from(consolidatedResultsMap.values());
          const latestResult = resultsForBatch[resultsForBatch.length - 1];

          const tccsForEvaluation = batch.tccs || null;
          const batchSnapshot = batch.evaluationSnapshot || latestResult?.evaluationSnapshot;

          // Nếu có snapshot niêm phong, kiểm tra tính toàn vẹn chữ ký SHA-256
          if (batchSnapshot) {
            const isBatchSnapValid = verifyEvaluationSnapshotIntegrity(
              batchSnapshot,
              batchSnapshot.testResultId || latestResult?.id || batchId,
              batchId
            );

            const isBatchReleased = batch.status === 'RELEASED';
            if (!isBatchSnapValid) {
              if (isBatchReleased) {
                if (isMounted) {
                  setFailClosedReason(
                    'CẢNH BÁO BẢO MẬT ALCOA+: Chữ ký băm toàn vẹn (SHA-256 Hash) của Evaluation Snapshot trên Lô không khớp. Dữ liệu Lô đã bị can thiệp trái phép!'
                  );
                }
                return;
              }
            }

            // [PHASE 8 & 12] Toàn diện Validation cho EvaluationSnapshot trên Lô
            const targetTestResultForBatch =
              latestResult ||
              ({
                id: batchSnapshot.testResultId || `tr-${batchId}`,
                batchId,
                results: finalResults,
                overallStatus: batchSnapshot.overallStatus,
              } as TestResult);

            let effectiveBatchSnapshot = batchSnapshot;
            const batchSnapValidation = validateEvaluationSnapshot(
              batchSnapshot,
              targetTestResultForBatch,
              tccsForEvaluation
            );

            if (!batchSnapValidation.isValid || !isBatchSnapValid) {
              // Khi dữ liệu Phiếu kiểm nghiệm của Lô có thay đổi hoặc chưa niêm phong chính thức, cập nhật snapshot theo PKN mới nhất
              effectiveBatchSnapshot = QualityEvaluationEngine.evaluate(
                targetTestResultForBatch,
                tccsForEvaluation,
                { email: batch.releasedBy || 'qa@vbiotech.vn' }
              );
            }

            if (isMounted) {
              setResult({
                id: latestResult?.id || `coa-${batchId}`,
                batchId: batchId,
                labName: latestResult?.labName || 'Phòng Kiểm Nghiệm',
                testDate: latestResult?.testDate || new Date().toISOString(),
                results: finalResults,
                evaluationSnapshot: effectiveBatchSnapshot,
                overallStatus: effectiveBatchSnapshot.overallStatus === 'PASS' ? 'PASS' : 'FAIL',
                notes: `CoA phát hành từ kết quả kiểm nghiệm của Lô.`,
                createdAt: effectiveBatchSnapshot.timestamp || new Date().toISOString(),
                batch: {
                  ...batch,
                  tccs: tccsForEvaluation,
                  evaluationSnapshot: effectiveBatchSnapshot,
                },
                product: batch.product,
              } as HydratedTestResult);
            }
          } else {
            // [SC-14 CONTRACT]: Chưa có bản chụp niêm phong chính thức -> Hiển thị bản nháp nội bộ (DRAFT)
            if (isMounted) {
              setResult({
                id: `coa-draft-${batchId}`,
                batchId: batchId,
                labName: 'Phòng Kiểm Nghiệm',
                testDate: latestResult?.testDate || new Date().toISOString(),
                results: finalResults,
                overallStatus: latestResult?.overallStatus || 'UNKNOWN',
                notes: `Bản nháp CoA nội bộ từ ${resultsForBatch.length} kết quả kiểm nghiệm (chưa có niêm phong chính thức).`,
                createdAt: new Date().toISOString(),
                batch: { ...batch, tccs: tccsForEvaluation },
                product: batch.product,
              } as HydratedTestResult);
            }
          }

          // Tải công thức sản phẩm liên quan
          let fetchedFormula = storeFormulas.find((f: any) => f.productId === batch!.productId);
          if (!fetchedFormula && batch.productId) {
            fetchedFormula = await coaService.fetchFormulaByProductIdFallback(batch.productId);
          }
          if (isMounted) {
            setFormula(fetchedFormula || null);
          }
        }
      } catch (err) {
        console.error('Lỗi nạp dữ liệu CoA:', err);
        if (isMounted) setNotFound(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadData();
    return () => {
      isMounted = false;
    };
  }, [id, batchId, reloadTick]);

  if (notFound) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="bg-surface p-8 rounded-2xl shadow-sm border border-border flex flex-col items-center gap-3 text-center">
          <ExclamationTriangleIcon className="w-10 h-10 text-amber-500" />
          <p className="font-black text-ink text-lg">Không tìm thấy phiếu</p>
          <p className="text-sm text-ink-muted">Phiếu kết quả này không tồn tại hoặc đã bị xóa.</p>
          <button
            onClick={() => navigate('/test-results')}
            className="mt-2 px-5 py-2 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-all shadow-sm"
          >
            Quay lại danh sách
          </button>
        </div>
      </div>
    );
  }

  if (failClosedReason) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center p-4">
        <div className="bg-surface max-w-3xl w-full p-6 sm:p-8 rounded-2xl shadow-lg border-2 border-red-500/30 flex flex-col items-center gap-4 text-center">
          <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-600 flex items-center justify-center">
            <ShieldExclamationIcon className="w-8 h-8" />
          </div>
          <div>
            <h3 className="font-black text-ink text-xl">RÀO CHẮN AN TOÀN GMP (FAIL CLOSED)</h3>
            <p className="text-xs font-semibold text-red-600 dark:text-red-400 mt-1 uppercase tracking-wider">
              ALCOA+ Evaluation Snapshot Integrity Gate
            </p>
          </div>
          <p className="text-sm text-ink-muted leading-relaxed">{failClosedReason}</p>

          {/* Mô hình Trạm Cơ Khí Isometric Khóa An Toàn (Anatomy Standard) */}
          <div className="w-full text-left">
            <AnatomyVerificationRig
              batchNo={batchId || result?.batchId || 'ALERT-GXP'}
              initialState="HASH_TAMPERED"
            />
          </div>

          <div className="p-3 bg-surface-2 rounded-xl text-xs text-ink-soft text-left w-full border border-border">
            <strong>Bất biến quy chuẩn:</strong> Theo Section 15 Master Workflow, CoA tuyệt đối
            không tự tính toán lại hoặc fallback khi thiếu Evaluation Snapshot hoặc khi tính toàn
            vẹn bị vi phạm.
          </div>
          <div className="flex items-center gap-3 mt-2">
            <button
              onClick={() => {
                if (window.history.state && window.history.state.idx > 0) {
                  navigate(-1);
                } else {
                  navigate('/test-results');
                }
              }}
              className="px-5 py-2.5 bg-slate-800 dark:bg-slate-700 text-white rounded-xl font-bold text-sm hover:bg-slate-900 transition-all shadow-sm cursor-pointer"
            >
              Quay lại an toàn
            </button>
            {(() => {
              const appState = useAppStore.getState();
              const identity = resolveCurrentIdentity(appState);
              const role = (identity?.role || appState.role || (identity as any)?.user?.role || '')
                .trim()
                .toUpperCase();
              return (
                Boolean(appState.isAdmin || identity?.isAdmin) ||
                ['QA', 'QC', 'ADMIN'].includes(role)
              );
            })() && (
              <>
                <button
                  onClick={() => {
                    setFailClosedReason(null);
                    setLoading(true);
                    setReloadTick((t) => t + 1);
                  }}
                  className="px-4 py-2.5 bg-slate-700 text-white rounded-xl font-bold text-sm hover:bg-slate-800 transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowPathIcon className="w-4 h-4" />
                  Kiểm tra lại
                </button>
                <button
                  onClick={handleResealSnapshot}
                  className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
                >
                  <ShieldCheckIcon className="w-4 h-4" />
                  Tái niêm phong ALCOA+
                </button>
              </>
            )}
          </div>

          <ConfirmationModal
            isOpen={isResealConfirmOpen}
            onClose={() => setIsResealConfirmOpen(false)}
            onConfirm={executeResealSnapshot}
            title="Xác nhận Tái Niêm Phong ALCOA+ SHA-256"
            message="Hành động này sẽ tính toán lại mã băm toàn vẹn SHA-256 cho Evaluation Snapshot dựa trên TCCS và kết quả kiểm nghiệm hiện tại của lô. Bạn có chắc chắn muốn tiếp tục?"
            confirmText="Tái niêm phong ngay"
            cancelText="Hủy bỏ"
            confirmButtonColor="bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white"
            icon={ShieldCheckIcon}
          />
        </div>
      </div>
    );
  }

  if (loading || !result) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="bg-surface p-8 rounded-2xl shadow-sm text-ink-muted font-bold border border-border flex items-center gap-3">
          <ArrowPathIcon className="w-5 h-5 animate-spin text-emerald-600" /> Đang thiết lập bản in
          CoA...
        </div>
      </div>
    );
  }

  const handleBack = () => {
    // Nếu được mở bằng window.open('_blank'), history.state.idx sẽ undefined hoặc bằng 0
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      // Đóng tab hiện tại nếu mở ở tab mới
      window.close();
      // Fallback nếu trình duyệt chặn close()
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen bg-surface-3 py-8 transition-colors duration-300 print:bg-white print:py-0">
      {/* Thanh công cụ (Sẽ tự động ẩn đi khi nhấn In) */}
      <div className="coa-page-toolbar max-w-[21cm] mx-auto mb-4 flex flex-wrap justify-between items-center gap-3 print:hidden bg-surface p-4 rounded-xl shadow-sm border border-border">
        <button
          onClick={handleBack}
          className="flex items-center gap-2 text-ink-soft hover:text-emerald-600 dark:hover:text-emerald-400 font-bold transition-all text-sm cursor-pointer"
        >
          <ArrowLeftIcon className="w-4 h-4" /> Đóng / Quay lại
        </button>
        <div className="flex items-center gap-2.5">
          {result.evaluationSnapshot && (
            <button
              type="button"
              onClick={() => setShowSnapshotModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs transition-all border cursor-pointer bg-surface-2 text-ink hover:bg-surface-3 border-border"
            >
              <ShieldCheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Bằng chứng ALCOA+
            </button>
          )}
          <button
            onClick={() => setShowRig(!showRig)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold text-xs transition-all border cursor-pointer ${
              showRig
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                : 'bg-surface-2 text-ink-muted hover:text-ink border-border'
            }`}
          >
            <ShieldCheckIcon className="w-4 h-4" />
            {showRig ? 'Ẩn Trạm Đo Kiểm' : 'Trạm Kiểm Định (Anatomy)'}
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 px-6 py-2.5 bg-emerald-600 text-white rounded-xl font-bold shadow-sm hover:bg-emerald-700 transition-all text-sm cursor-pointer"
          >
            <PrinterIcon className="w-4 h-4" /> In CoA
          </button>
        </div>
      </div>

      {/* Trạm Cơ Khí Isometric Kiểm Định & Niêm Phong 7 Cửa ALCOA+ (Anatomy Standard) */}
      {showRig && (
        <div className="max-w-[21cm] mx-auto mb-6 print:hidden">
          <AnatomyVerificationRig
            batchNo={result.batch?.batchNo || result.batchId}
            initialState={result.overallStatus === 'PASS' ? 'VERIFIED_RELEASE' : 'OOS_BLOCKED'}
          />
        </div>
      )}

      {/* Khung hiển thị CoA — trên màn hình: shadow + viền trắng; khi in: bỏ hết */}
      <div className="shadow-2xl mx-auto w-fit print:shadow-none print:m-0 print:w-full">
        <CoAReport
          res={result}
          batch={result.batch}
          product={result.product}
          tccs={result.batch?.tccs}
          formula={formula}
        />
      </div>

      <EvaluationSnapshotModal
        isOpen={showSnapshotModal}
        onClose={() => setShowSnapshotModal(false)}
        testResult={result}
        currentTccs={result.batch?.tccs}
      />
    </div>
  );
};

export default CoAReportPage;
