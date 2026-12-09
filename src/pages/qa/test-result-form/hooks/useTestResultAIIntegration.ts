import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { geminiService, formatGeminiError } from '../../../../services/ai/geminiService';
import { isCriteriaMatch } from '../../../../utils/aiMapping';
import { recordHighConfidenceOCRMappings } from '../../../../services/ai/autoLearningService';
import { buildExtractionPrompt } from '../../../../services/ai/prompts';
import { BatchFileStatus } from '../components/BatchScanProgressModal';
import { GDFile } from '../components/GDFileSelectorModal';
import { AIScanInfo } from '../components/TestResultHeader';
import {
  AIExtractedItem,
  ConfirmedMapping,
  DocumentSummary,
} from '../../../../components/features/MappingConfirmModal';
import { useUIStore } from '../../../../store/useUIStore';
import { useAppStore } from '../../../../store/useAppStore';
import { HydratedBatch } from '../../../../hooks/useDataGraph';
import { Criterion, TCCS, Product, AILearnedMapping } from '../../../../types';
import { normalizeAIData } from '../../../../services/ai/aiDraftManager';
import { generateId, BATCH_STATUS } from '../../../../utils';
import { resolveCanonicalLab } from '../../../../services/laboratoryService';
import { extractDataFromExcel } from '../../../../services/import/excelIngestionService';

import {
  applyConfidenceGuard,
  parseFlexibleOcrDate,
  cleanExtractedBatchNo,
  findMatchingBatchFromOcr,
} from './ocrIntegrationHelpers';
import { useTestResultVoiceAndDrive } from './useTestResultVoiceAndDrive';

export { parseFlexibleOcrDate, cleanExtractedBatchNo, findMatchingBatchFromOcr };

interface UseTestResultAIIntegrationProps {
  allActiveTccsNames: string[];
  allCriteria: Criterion[];
  aiLearnedMappings: AILearnedMapping[];
  hydratedBatches: HydratedBatch[];
  tccsList: TCCS[];
  products: Product[];
  formValues: {
    batchId: string;
    reportNo?: string;
    labId?: string;
    labName: string;
    testDate: string;
    testResultsMap: Record<string, string | number>;
    extraCriteria: any[];
    attachments: any[];
  };
  setFieldValue: (field: string, value: any) => void;
  setMapValue: (field: string, key: string, value: any) => void;
  addToArray: (field: string, item: any) => void;
  handleBatchSelect: (batchId: string, preserveResults?: boolean) => void;
  setBatchSearch: (val: string) => void;
  aiFilledFields: Set<string>;
  setAiFilledFields: React.Dispatch<React.SetStateAction<Set<string>>>;
  addBatch: (data: any) => Promise<any>;
  setFormValues?: React.Dispatch<React.SetStateAction<any>>;
}

export function useTestResultAIIntegration({
  allActiveTccsNames,
  allCriteria,
  aiLearnedMappings,
  hydratedBatches,
  formValues,
  setFieldValue,
  setMapValue,
  addToArray,
  handleBatchSelect,
  setBatchSearch,
  aiFilledFields,
  setAiFilledFields,
  addBatch,
  setFormValues,
}: UseTestResultAIIntegrationProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [aiScanInfo, setAiScanInfo] = useState<AIScanInfo | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const addAiLearnedMapping = useAppStore((state) => state.addAiLearnedMapping);
  const tccsList = useAppStore((state) => state.tccsList);
  const products = useAppStore((state) => state.products);
  const testingLaboratories = useAppStore((state) => state.testingLaboratories);

  // Mapping modal states
  const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);
  const [pendingAiRawData, setPendingAiRawData] = useState<any>(null);
  const [pendingDocumentSummary, setPendingDocumentSummary] = useState<any>(null);
  const [pendingHighItems, setPendingHighItems] = useState<AIExtractedItem[]>([]);
  const [pendingLowItems, setPendingLowItems] = useState<AIExtractedItem[]>([]);

  // Batch scan states
  const [isBatchProgressOpen, setIsBatchProgressOpen] = useState(false);
  const [batchScanFiles, setBatchScanFiles] = useState<BatchFileStatus[]>([]);

  // Auto create batch states
  const [isAutoCreateModalOpen, setIsAutoCreateModalOpen] = useState(false);
  const [pendingAutoCreateData, setPendingAutoCreateData] = useState<any>(null);

  // Google Drive Modal states
  const { googleDriveFolderUrl, googleDriveFolderId, googleDriveClientId } = useUIStore();
  const [isGDModalOpen, setIsGDModalOpen] = useState(false);
  const [gdFiles, setGDFiles] = useState<GDFile[]>([]);
  const [isLoadingGDFiles, setIsLoadingGDFiles] = useState(false);
  const [gdToken, setGdToken] = useState<string | null>(null);

  // Dev hook for E2E testing
  useEffect(() => {
    if (import.meta.env.DEV) {
      (window as any).__TEST_TRIGGER_AUTO_CREATE_BATCH__ = (mockData?: any) => {
        setPendingAutoCreateData(
          mockData || {
            batchNo: 'LÔ-AI-TEST-' + Date.now().toString().slice(-4),
            productCode: 'SP-TEST-01',
            productName: 'Sản phẩm Test AI',
            mfgDate: '01/01/2026',
            expDate: '01/01/2028',
          }
        );
        setIsAutoCreateModalOpen(true);
      };
    }
    return () => {
      if (import.meta.env.DEV) {
        delete (window as any).__TEST_TRIGGER_AUTO_CREATE_BATCH__;
      }
    };
  }, []);

  const handleDataExtracted = useCallback(
    (data: any, options?: { headerOnly?: boolean }) => {
      const normalized = normalizeAIData(data);
      if (!normalized) {
        toast.error('Dữ liệu AI không hợp lệ.');
        return;
      }

      if (normalized.batchNo) {
        normalized.batchNo = cleanExtractedBatchNo(normalized.batchNo);
      }

      const isoDate = parseFlexibleOcrDate(normalized.testDate);
      const matchedBatch = findMatchingBatchFromOcr(normalized, hydratedBatches);

      // Resolve criteria to match against
      let criteriaToMatch: any[] = allCriteria;
      if (criteriaToMatch.length === 0 && matchedBatch) {
        const batchTccs =
          (matchedBatch as any).tccsSnapshot ||
          (matchedBatch.tccsId ? tccsList.find((t: any) => t.id === matchedBatch.tccsId) : null) ||
          (matchedBatch.mfgDate
            ? tccsList
                .filter((t: any) => t.productId === matchedBatch.productId)
                .sort(
                  (a: any, b: any) =>
                    new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime()
                )
                .find(
                  (t: any) =>
                    new Date(t.issueDate).getTime() <= new Date(matchedBatch.mfgDate!).getTime()
                )
            : null) ||
          tccsList.find((t: any) => t.productId === matchedBatch.productId && t.isActive) ||
          tccsList.find((t: any) => t.productId === matchedBatch.productId);

        if (batchTccs) {
          criteriaToMatch = [
            ...(batchTccs.mainQualityCriteria || []),
            ...(batchTccs.safetyCriteria || []),
          ];
        }
      }

      if (criteriaToMatch.length === 0) {
        let targetProduct = null;
        if (normalized.productCode) {
          const normCode = normalized.productCode.trim().toLowerCase();
          targetProduct = products.find(
            (p: any) =>
              p.code?.trim().toLowerCase() === normCode ||
              p.code?.trim().toLowerCase().includes(normCode)
          );
        }
        if (!targetProduct && normalized.productName) {
          const normName = normalized.productName.trim().toLowerCase();
          targetProduct =
            products.find((p: any) => p.name?.trim().toLowerCase() === normName) ||
            products.find(
              (p: any) =>
                p.name &&
                (normName.includes(p.name.trim().toLowerCase()) ||
                  p.name.trim().toLowerCase().includes(normName))
            );
        }
        if (targetProduct) {
          const prodTccs =
            tccsList.find((t: any) => t.productId === targetProduct.id && t.isActive) ||
            tccsList.find((t: any) => t.productId === targetProduct.id);
          if (prodTccs) {
            criteriaToMatch = [
              ...(prodTccs.mainQualityCriteria || []),
              ...(prodTccs.safetyCriteria || []),
            ];
          }
        }
      }

      if (criteriaToMatch.length === 0) {
        const activeCriteriaMap = new Map<string, any>();
        tccsList.forEach((tccs: any) => {
          (tccs.mainQualityCriteria || []).forEach((c: any) => {
            if (c?.name && !activeCriteriaMap.has(c.name.trim().toLowerCase())) {
              activeCriteriaMap.set(c.name.trim().toLowerCase(), c);
            }
          });
          (tccs.safetyCriteria || []).forEach((c: any) => {
            if (c?.name && !activeCriteriaMap.has(c.name.trim().toLowerCase())) {
              activeCriteriaMap.set(c.name.trim().toLowerCase(), c);
            }
          });
        });
        criteriaToMatch = Array.from(activeCriteriaMap.values());
      }

      const nextTestResultsMap: Record<string, string | number> = {};
      const nextExtraCriteria: any[] = [];
      const newAiFilled = new Set(aiFilledFields);
      let matchCount = 0;
      let extraCount = 0;

      if (!options?.headerOnly && normalized.testResults && Array.isArray(normalized.testResults)) {
        normalized.testResults.forEach((r: any, index: number) => {
          // Ưu tiên khớp theo mappedName (nếu AI đã map chuẩn), sau đó là criteriaName
          const searchName = r.mappedName || r.criteriaName;
          const matchCrit =
            criteriaToMatch.find((c) => isCriteriaMatch(searchName, c.name, aiLearnedMappings)) ||
            (r.criteriaName !== searchName
              ? criteriaToMatch.find((c) =>
                  isCriteriaMatch(r.criteriaName, c.name, aiLearnedMappings)
                )
              : undefined);

          if (matchCrit) {
            nextTestResultsMap[matchCrit.name] = r.value;
            newAiFilled.add(matchCrit.name);
            matchCount++;
          } else {
            nextExtraCriteria.push({
              id:
                typeof crypto !== 'undefined' && 'randomUUID' in crypto
                  ? `extra_${crypto.randomUUID()}`
                  : `extra_${Date.now()}_${index}`,
              name: r.criteriaName,
              value: r.value,
              unit: r.unit || '',
              limit: r.limit || '',
              category: r.category,
              analysisMethod: r.analysisMethod,
            });
            extraCount++;
          }
        });
      }

      // Phân giải chuẩn hóa Đơn vị Kiểm nghiệm (labId và canonicalName)
      const labInfo = normalized.labName
        ? resolveCanonicalLab(normalized.labName, testingLaboratories)
        : null;

      if (normalized.reportNo) {
        newAiFilled.add('reportNo');
      }

      // Tổng hợp ghi chú từ phiếu (ngày nhận mẫu, đánh giá chung, notes)
      const notesToAppend = normalized.notes || '';
      const sampleInfo = normalized.sampleDate ? `Ngày nhận mẫu: ${normalized.sampleDate}` : '';
      const overallInfo = normalized.overallStatus
        ? `Đánh giá phiếu: ${normalized.overallStatus}`
        : '';
      const combinedNotes = [sampleInfo, overallInfo, notesToAppend].filter(Boolean).join(' | ');

      // Atomic form values update
      if (setFormValues) {
        setFormValues((prev: any) => {
          const prevNotes = String(prev?.notes || '').trim();
          const nextNotes =
            combinedNotes && !prevNotes.includes(combinedNotes)
              ? prevNotes
                ? `${prevNotes}\n${combinedNotes}`
                : combinedNotes
              : prevNotes;

          const existingExtras = Array.isArray(prev?.extraCriteria) ? prev.extraCriteria : [];
          const existingExtraKeys = new Set(
            existingExtras.map(
              (e: any) =>
                `${String(e?.name || '')
                  .trim()
                  .toLowerCase()}|${String(e?.value || '').trim()}`
            )
          );
          const deduplicatedNewExtras = nextExtraCriteria.filter(
            (e) =>
              !existingExtraKeys.has(
                `${String(e?.name || '')
                  .trim()
                  .toLowerCase()}|${String(e?.value || '').trim()}`
              )
          );

          return {
            ...prev,
            ...(normalized.reportNo ? { reportNo: normalized.reportNo } : {}),
            ...(labInfo?.labName
              ? { labName: labInfo.labName }
              : normalized.labName
                ? { labName: normalized.labName }
                : {}),
            ...(labInfo?.labId ? { labId: labInfo.labId } : {}),
            ...(isoDate ? { testDate: isoDate } : {}),
            ...(matchedBatch ? { batchId: matchedBatch.id } : {}),
            ...(nextNotes ? { notes: nextNotes } : {}),
            testResultsMap: {
              ...(prev?.testResultsMap || {}),
              ...nextTestResultsMap,
            },
            extraCriteria: [...existingExtras, ...deduplicatedNewExtras],
          };
        });
      } else {
        if (normalized.reportNo) setFieldValue('reportNo', normalized.reportNo);
        if (labInfo?.labName) setFieldValue('labName', labInfo.labName);
        else if (normalized.labName) setFieldValue('labName', normalized.labName);
        if (labInfo?.labId) setFieldValue('labId', labInfo.labId);
        if (isoDate) setFieldValue('testDate', isoDate);
        if (matchedBatch) setFieldValue('batchId', matchedBatch.id);
        if (combinedNotes) setFieldValue('notes', combinedNotes);
        Object.entries(nextTestResultsMap).forEach(([k, v]) => {
          setMapValue('testResultsMap', k, v);
        });
        nextExtraCriteria.forEach((item) => {
          addToArray('extraCriteria', item);
        });
      }

      // Handle batch side effects safely
      if (matchedBatch) {
        handleBatchSelect(matchedBatch.id, true);
        setBatchSearch(
          matchedBatch.product?.name
            ? `${matchedBatch.batchNo} - ${matchedBatch.product.name}`
            : matchedBatch.batchNo
        );
        if (!options?.headerOnly) {
          toast.success(`Đã tự động chọn lô hàng: ${matchedBatch.batchNo}`);
        }
      } else if (!options?.headerOnly && normalized.batchNo) {
        setPendingAutoCreateData({
          batchNo: normalized.batchNo,
          productName: normalized.productName,
          productCode: normalized.productCode,
          mfgDate: parseFlexibleOcrDate(normalized.mfgDate) || normalized.mfgDate,
          expDate: parseFlexibleOcrDate(normalized.expDate) || normalized.expDate,
        });
        setIsAutoCreateModalOpen(true);
      }

      setAiFilledFields(newAiFilled);
      if (!options?.headerOnly && (matchCount > 0 || extraCount > 0)) {
        toast.success(
          `AI: Đã điền ${matchCount} chỉ tiêu theo TCCS` +
            (extraCount > 0 ? `, ${extraCount} chỉ tiêu bổ sung.` : '.')
        );
      }
    },
    [
      hydratedBatches,
      allCriteria,
      aiLearnedMappings,
      aiFilledFields,
      setFormValues,
      setFieldValue,
      setMapValue,
      addToArray,
      handleBatchSelect,
      setBatchSearch,
      setAiFilledFields,
      tccsList,
      products,
      testingLaboratories,
    ]
  );

  const handleAutoCreateBatchConfirm = useCallback(
    async (newBatchData: {
      batchNo: string;
      productId: string;
      tccsId?: string;
      mfgDate?: string;
      expDate?: string;
      initialQuantity?: number;
      notes?: string;
    }) => {
      try {
        const newBatchId = generateId('batch');
        const activeTccs = newBatchData.tccsId
          ? tccsList.find((t: any) => t.id === newBatchData.tccsId)
          : tccsList.find((t: any) => t.productId === newBatchData.productId && t.isActive) ||
            tccsList.find((t: any) => t.productId === newBatchData.productId);

        const batchToCreate: any = {
          id: newBatchId,
          batchNo: newBatchData.batchNo.trim(),
          productId: newBatchData.productId,
          tccsId: activeTccs?.id || '',
          mfgDate: newBatchData.mfgDate || '',
          expDate: newBatchData.expDate || '',
          status: BATCH_STATUS.PENDING,
          theoreticalYield: 0,
          actualYield: 0,
          yieldUnit: 'kg',
          createdAt: new Date().toISOString(),
        };

        await addBatch(batchToCreate);
        if (!mountedRef.current) return;
        toast.success(`Đã tạo lô mới ${newBatchData.batchNo} thành công!`);
        setIsAutoCreateModalOpen(false);
        setPendingAutoCreateData(null);

        // Select newly created batch
        handleBatchSelect(newBatchId, true);
        const prod = products.find((p: any) => p.id === newBatchData.productId);
        setBatchSearch(`${newBatchData.batchNo}${prod ? ' - ' + prod.name : ''}`);

        // Migrate extra criteria that match the newly assigned TCCS
        if (activeTccs) {
          const batchCriteria = [
            ...(activeTccs.mainQualityCriteria || []),
            ...(activeTccs.safetyCriteria || []),
          ];
          if (batchCriteria.length > 0 && setFormValues) {
            setFormValues((prev: any) => {
              const currentExtras = prev?.extraCriteria || [];
              const remainingExtras: any[] = [];
              const additionalMap: Record<string, any> = {};

              currentExtras.forEach((extra: any) => {
                const matched = batchCriteria.find((c: any) =>
                  isCriteriaMatch(extra.name, c.name, aiLearnedMappings)
                );
                if (matched) {
                  additionalMap[matched.name] = extra.value;
                } else {
                  remainingExtras.push(extra);
                }
              });

              return {
                ...prev,
                batchId: newBatchId,
                testResultsMap: {
                  ...(prev?.testResultsMap || {}),
                  ...additionalMap,
                },
                extraCriteria: remainingExtras,
              };
            });
          }
        }
      } catch (err: any) {
        if (!mountedRef.current) return;
        console.error(err);
        toast.error('Lỗi khi tạo lô mới: ' + (err.message || 'Thất bại'));
      }
    },
    [
      addBatch,
      handleBatchSelect,
      products,
      tccsList,
      setBatchSearch,
      setFormValues,
      aiLearnedMappings,
    ]
  );

  const finalizeAiMapping = useCallback(
    (result: any, highItems: AIExtractedItem[], confirmedLowItems: ConfirmedMapping[]) => {
      const autoMappings = highItems
        .filter((i) => i.mappedName && i.criteriaName !== i.mappedName)
        .map((i) => ({ originalName: i.criteriaName, systemName: i.mappedName }));
      if (autoMappings.length > 0) recordHighConfidenceOCRMappings(autoMappings);

      const mergedResults = [
        ...highItems.map((i) => ({
          criteriaName: i.mappedName || i.criteriaName,
          aiOriginalName: i.criteriaName,
          value: i.value,
          unit: i.unit,
          limit: i.limit,
          category: i.category,
          status: i.status,
          analysisMethod: i.analysisMethod,
          confidence: i.confidence,
          confidenceScore: i.confidenceScore,
          mappedName: i.mappedName,
        })),
        ...confirmedLowItems.map((m) => ({
          criteriaName: m.systemName || m.originalName,
          aiOriginalName: m.originalName,
          value: m.value,
          unit: m.unit,
          limit: m.limit,
          category: m.category,
          status: m.status,
          analysisMethod: m.analysisMethod,
        })),
      ];

      handleDataExtracted({ ...result, testResults: mergedResults });
    },
    [handleDataExtracted]
  );

  const handleMappingConfirmed = useCallback(
    (
      confirmedMappings: ConfirmedMapping[],
      rememberMappings: boolean,
      updatedSummary?: DocumentSummary
    ) => {
      setIsMappingModalOpen(false);
      if (!pendingAiRawData) return;

      if (rememberMappings) {
        confirmedMappings.forEach((m) => {
          if (!m.isKeepOriginal && m.systemName && m.originalName !== m.systemName) {
            addAiLearnedMapping(m.originalName, m.systemName);
          }
        });
      }

      const mergedRawData = updatedSummary
        ? {
            ...pendingAiRawData,
            ...(updatedSummary.reportNo !== undefined ? { reportNo: updatedSummary.reportNo } : {}),
            ...(updatedSummary.labName !== undefined ? { labName: updatedSummary.labName } : {}),
            ...(updatedSummary.batchNo !== undefined ? { batchNo: updatedSummary.batchNo } : {}),
            ...(updatedSummary.productName !== undefined
              ? { productName: updatedSummary.productName }
              : {}),
            ...(updatedSummary.testDate !== undefined ? { testDate: updatedSummary.testDate } : {}),
          }
        : pendingAiRawData;

      finalizeAiMapping(mergedRawData, pendingHighItems, confirmedMappings);
    },
    [pendingAiRawData, pendingHighItems, addAiLearnedMapping, finalizeAiMapping]
  );

  const handleAiFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      if (files.length === 1) {
        const file = files[0];
        setIsAiProcessing(true);
        try {
          const isExcel =
            file.name.endsWith('.xlsx') ||
            file.name.endsWith('.xls') ||
            file.name.endsWith('.csv') ||
            file.type.includes('spreadsheet') ||
            file.type.includes('excel');

          let result: any;
          if (isExcel) {
            result = await extractDataFromExcel(file);
            setAiScanInfo({
              documentType: 'Bảng tính Excel',
              pageCount: result.sheetCount,
              notes: result.notes,
              fileCount: 1,
              reportNo: result.reportNo,
              labName: result.labName,
              batchNo: cleanExtractedBatchNo(result.batchNo),
              productName: result.productName,
              testDate: result.testDate,
              criteriaCount: Array.isArray(result.testResults) ? result.testResults.length : 0,
            });
          } else {
            const prompt = buildExtractionPrompt(
              allActiveTccsNames,
              undefined,
              testingLaboratories
            );
            result = await geminiService.extractDataFromDocument(file, prompt);
            setAiScanInfo({
              documentType: result.documentType,
              pageCount: result.pageCount,
              notes: result.notes,
              fileCount: 1,
              reportNo: result.reportNo,
              labName: result.labName,
              batchNo: cleanExtractedBatchNo(result.batchNo),
              productName: result.productName,
              testDate: result.testDate,
              criteriaCount: Array.isArray(result.testResults) ? result.testResults.length : 0,
            });
          }

          // Điền ngay thông tin hành chính của phiếu (Số phiếu, Phòng Lab, Ngày phiếu, Lô hàng, Ghi chú) vào Form
          handleDataExtracted(result, { headerOnly: true });

          setPendingDocumentSummary({
            reportNo: result.reportNo,
            labName: result.labName,
            batchNo: cleanExtractedBatchNo(result.batchNo) || result.batchNo,
            productName: result.productName,
            productCode: result.productCode,
            testDate: result.testDate,
            sampleDate: result.sampleDate,
            sampleType: result.sampleType,
            overallStatus: result.overallStatus,
            notes: result.notes,
          });

          const rawItems: AIExtractedItem[] = (result.testResults || []).map((r: any) => ({
            criteriaName: r.criteriaName || '',
            mappedName: r.mappedName || '',
            confidence: r.confidence || 'low',
            confidenceScore: r.confidenceScore,
            category: r.category,
            status: r.status,
            analysisMethod: r.analysisMethod,
            value: r.value || '',
            unit: r.unit || '',
            limit: r.limit || '',
            sourcePageNumber: r.sourcePageNumber,
          }));

          const enrichedItems = rawItems.map((item) => {
            if (item.confidence === 'high' && item.mappedName) return item;
            const learnedMatch = aiLearnedMappings.find((m) =>
              isCriteriaMatch(item.criteriaName, m.systemName, aiLearnedMappings)
            );
            if (learnedMatch)
              return { ...item, mappedName: learnedMatch.systemName, confidence: 'high' as const };
            const fuzzyMatch = allActiveTccsNames.find((tccsName) =>
              isCriteriaMatch(item.criteriaName, tccsName, aiLearnedMappings)
            );
            if (fuzzyMatch) return { ...item, mappedName: fuzzyMatch, confidence: 'high' as const };
            return item;
          });

          // OCR-09: Chạy Confidence Guard (Rule 11 & Rule 12)
          const { highItems, lowItems, hasCriticalSuspicion } = applyConfidenceGuard(enrichedItems);
          if (hasCriticalSuspicion) {
            toast(
              '⚠️ Phát hiện giá trị nghi ngờ OCR — vui lòng kiểm tra kỹ các chỉ tiêu được đánh dấu.',
              {
                duration: 5000,
                icon: '🔍',
              }
            );
          }

          setPendingAiRawData(result);
          setPendingHighItems(highItems);
          setPendingLowItems(lowItems);

          if (lowItems.length > 0) {
            setIsMappingModalOpen(true);
          } else {
            finalizeAiMapping(result, highItems, []);
          }
        } catch (error: any) {
          toast.error(formatGeminiError(error), { duration: 6000 });
        } finally {
          setIsAiProcessing(false);
          e.target.value = '';
        }
      } else {
        // Batch multi-file scan
        const initialStatuses: BatchFileStatus[] = files.map((f) => ({
          fileName: f.name,
          status: 'waiting',
        }));
        setBatchScanFiles(initialStatuses);
        setIsBatchProgressOpen(true);
        setIsAiProcessing(true);

        const prompt = buildExtractionPrompt(allActiveTccsNames, undefined, testingLaboratories);
        const results: any[] = [];
        const failedFiles: string[] = [];

        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          setBatchScanFiles((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    status: 'processing',
                    progressStep: 'Đang trích xuất OCR...',
                    progressPercent: 30,
                  }
                : item
            )
          );

          try {
            const isExcel =
              f.name.endsWith('.xlsx') ||
              f.name.endsWith('.xls') ||
              f.name.endsWith('.csv') ||
              f.type.includes('spreadsheet') ||
              f.type.includes('excel');

            let res: any;
            if (isExcel) {
              res = await extractDataFromExcel(f);
            } else {
              res = await geminiService.extractDataFromDocument(
                f,
                prompt,
                (step: string, percent: number) => {
                  setBatchScanFiles((prev) =>
                    prev.map((item, idx) =>
                      idx === i ? { ...item, progressStep: step, progressPercent: percent } : item
                    )
                  );
                }
              );
            }
            results.push(res);
            setBatchScanFiles((prev) =>
              prev.map((item, idx) =>
                idx === i
                  ? {
                      ...item,
                      status: 'done',
                      criteriaCount: res.testResults?.length || 0,
                      progressPercent: 100,
                    }
                  : item
              )
            );
          } catch (err: any) {
            console.error(`Batch OCR lỗi file ${f.name}:`, err);
            failedFiles.push(f.name);
            setBatchScanFiles((prev) =>
              prev.map((item, idx) =>
                idx === i ? { ...item, status: 'error', error: formatGeminiError(err) } : item
              )
            );
          }
        }

        if (results.length === 0) {
          toast.error('Không thể trích xuất dữ liệu từ bất kỳ file nào.', { duration: 5000 });
          setIsAiProcessing(false);
          e.target.value = '';
          return;
        }

        try {
          const mergedData: any = {
            reportNo: results.find((r) => r.reportNo)?.reportNo || '',
            batchNo: cleanExtractedBatchNo(results.find((r) => r.batchNo)?.batchNo || ''),
            labName: results.find((r) => r.labName)?.labName || '',
            productName: results.find((r) => r.productName)?.productName || '',
            productCode: results.find((r) => r.productCode)?.productCode || '',
            mfgDate: results.find((r) => r.mfgDate)?.mfgDate || '',
            expDate: results.find((r) => r.expDate)?.expDate || '',
            testDate: results.find((r) => r.testDate)?.testDate || '',
            sampleDate: results.find((r) => r.sampleDate)?.sampleDate || '',
            sampleType: results.find((r) => r.sampleType)?.sampleType || '',
            overallStatus: results.find((r) => r.overallStatus)?.overallStatus || '',
            notes: results
              .map((r) => r.notes)
              .filter(Boolean)
              .join('; '),
            testResults: [],
          };

          const seenNames = new Set<string>();
          const extraFromDuplicates: any[] = [];

          results.forEach((r) => {
            (r.testResults || []).forEach((item: any) => {
              const key = (item.criteriaName || '').trim().toLowerCase();
              if (!seenNames.has(key)) {
                seenNames.add(key);
                mergedData.testResults.push(item);
              } else {
                extraFromDuplicates.push(item);
              }
            });
          });

          const totalPages = results.reduce((acc, r) => acc + (r.pageCount || 1), 0);
          setAiScanInfo({
            documentType: results[0]?.documentType,
            pageCount: totalPages,
            notes: mergedData.notes,
            fileCount: results.length,
            reportNo: mergedData.reportNo,
            labName: mergedData.labName,
            batchNo: mergedData.batchNo,
            productName: mergedData.productName,
            testDate: mergedData.testDate,
            criteriaCount: mergedData.testResults.length,
          });

          // Điền ngay thông tin hành chính của phiếu vào Form
          handleDataExtracted(mergedData, { headerOnly: true });

          setPendingDocumentSummary({
            reportNo: mergedData.reportNo || results[0]?.reportNo,
            labName: mergedData.labName || results[0]?.labName,
            batchNo: mergedData.batchNo || results[0]?.batchNo,
            productName: mergedData.productName || results[0]?.productName,
            productCode: mergedData.productCode || results[0]?.productCode,
            testDate: mergedData.testDate || results[0]?.testDate,
            sampleDate: mergedData.sampleDate || results[0]?.sampleDate,
            sampleType: mergedData.sampleType || results[0]?.sampleType,
            overallStatus: mergedData.overallStatus || results[0]?.overallStatus,
            notes: mergedData.notes || results[0]?.notes,
          });

          const rawItems: AIExtractedItem[] = mergedData.testResults.map((r: any) => ({
            criteriaName: r.criteriaName || '',
            mappedName: r.mappedName || '',
            confidence: r.confidence || 'low',
            confidenceScore: r.confidenceScore,
            category: r.category,
            status: r.status,
            analysisMethod: r.analysisMethod,
            value: r.value || '',
            unit: r.unit || '',
            limit: r.limit || '',
          }));

          const enrichedItems = rawItems.map((item) => {
            if (item.confidence === 'high' && item.mappedName) return item;
            const learnedMatch = aiLearnedMappings.find((m) =>
              isCriteriaMatch(item.criteriaName, m.systemName, aiLearnedMappings)
            );
            if (learnedMatch)
              return { ...item, mappedName: learnedMatch.systemName, confidence: 'high' as const };
            const fuzzyMatch = allActiveTccsNames.find((tccsName) =>
              isCriteriaMatch(item.criteriaName, tccsName, aiLearnedMappings)
            );
            if (fuzzyMatch) return { ...item, mappedName: fuzzyMatch, confidence: 'high' as const };
            return item;
          });

          // OCR-09: Chạy Confidence Guard (Rule 11 & Rule 12)
          const { highItems, lowItems, hasCriticalSuspicion } = applyConfidenceGuard(enrichedItems);
          if (hasCriticalSuspicion) {
            toast(
              '⚠️ Phát hiện giá trị nghi ngờ OCR — vui lòng kiểm tra kỹ các chỉ tiêu được đánh dấu.',
              {
                duration: 5000,
                icon: '🔍',
              }
            );
          }

          if (extraFromDuplicates.length > 0) {
            mergedData._extraDuplicates = extraFromDuplicates;
          }

          setPendingAiRawData(mergedData);
          setPendingHighItems(highItems);
          setPendingLowItems(lowItems);

          if (lowItems.length > 0) {
            setIsMappingModalOpen(true);
          } else {
            finalizeAiMapping(mergedData, highItems, []);
          }

          if (extraFromDuplicates.length > 0) {
            extraFromDuplicates.forEach((r: any, idx: number) => {
              addToArray('extraCriteria', {
                id:
                  typeof crypto !== 'undefined' && 'randomUUID' in crypto
                    ? `extra_dup_${crypto.randomUUID()}`
                    : `extra_dup_${Date.now()}_${idx}`,
                name: r.criteriaName,
                value: r.value,
                unit: r.unit || '',
                limit: r.limit || '',
              });
            });
            toast(
              `${extraFromDuplicates.length} chỉ tiêu trùng tên từ các file khác đã được thêm vào Chỉ tiêu bổ sung.`,
              {
                icon: 'ℹ️',
              }
            );
          }
        } catch (error: any) {
          if (!mountedRef.current) return;
          toast.error(formatGeminiError(error), { duration: 6000 });
        } finally {
          if (mountedRef.current) {
            setIsAiProcessing(false);
            e.target.value = '';
          }
        }
      }
    },
    [allActiveTccsNames, aiLearnedMappings, finalizeAiMapping, addToArray]
  );

  const { handleApplyVoiceCriteria, handleGDScanClick, handleSelectGoogleDriveFile } =
    useTestResultVoiceAndDrive({
      allCriteria,
      allActiveTccsNames,
      aiLearnedMappings,
      aiFilledFields,
      setAiFilledFields,
      setMapValue,
      addToArray,
      setFieldValue,
      formValues,
      googleDriveClientId,
      googleDriveFolderId,
      gdToken,
      setGdToken,
      setIsGDModalOpen,
      setGDFiles,
      setIsLoadingGDFiles,
      setIsAiProcessing,
      setPendingAiRawData,
      setPendingHighItems,
      setPendingLowItems,
      setIsMappingModalOpen,
      setAiScanInfo,
      setPendingDocumentSummary,
      testingLaboratories,
      handleDataExtracted,
      finalizeAiMapping,
      mountedRef,
    });

  return useMemo(
    () => ({
      fileInputRef,
      isAiProcessing,
      aiScanInfo,
      setAiScanInfo,
      isMappingModalOpen,
      setIsMappingModalOpen,
      pendingHighItems,
      pendingLowItems,
      pendingDocumentSummary,
      isBatchProgressOpen,
      setIsBatchProgressOpen,
      batchScanFiles,
      isAutoCreateModalOpen,
      setIsAutoCreateModalOpen,
      pendingAutoCreateData,
      setPendingAutoCreateData,
      isGDModalOpen,
      setIsGDModalOpen,
      gdFiles,
      isLoadingGDFiles,
      googleDriveFolderUrl,
      handleDataExtracted,
      handleAutoCreateBatchConfirm,
      handleMappingConfirmed,
      handleAiFileSelect,
      handleApplyVoiceCriteria,
      handleGDScanClick,
      handleSelectGoogleDriveFile,
    }),
    [
      fileInputRef,
      isAiProcessing,
      aiScanInfo,
      isMappingModalOpen,
      pendingHighItems,
      pendingLowItems,
      pendingDocumentSummary,
      isBatchProgressOpen,
      batchScanFiles,
      isAutoCreateModalOpen,
      pendingAutoCreateData,
      isGDModalOpen,
      gdFiles,
      isLoadingGDFiles,
      googleDriveFolderUrl,
      handleDataExtracted,
      handleAutoCreateBatchConfirm,
      handleMappingConfirmed,
      handleAiFileSelect,
      handleApplyVoiceCriteria,
      handleGDScanClick,
      handleSelectGoogleDriveFile,
    ]
  );
}
