import { useCallback, MutableRefObject } from 'react';
import toast from 'react-hot-toast';
import { Criterion, AILearnedMapping, TestingLaboratory } from '../../../../types';
import { geminiService, formatGeminiError } from '../../../../services/ai/geminiService';
import { isCriteriaMatch } from '../../../../utils/aiMapping';
import { buildExtractionPrompt } from '../../../../services/ai/prompts';
import { ParsedVoiceCriteria } from '../../../../services/ai/voiceParserService';
import {
  AIExtractedItem,
  ConfirmedMapping,
  DocumentSummary,
} from '../../../../components/features/MappingConfirmModal';
import { GDFile } from '../components/GDFileSelectorModal';
import { AIScanInfo } from '../components/TestResultHeader';
import { applyConfidenceGuard, cleanExtractedBatchNo } from './ocrIntegrationHelpers';

export interface UseTestResultVoiceAndDriveParams {
  allCriteria: Criterion[];
  allActiveTccsNames: string[];
  aiLearnedMappings: AILearnedMapping[];
  aiFilledFields: Set<string>;
  setAiFilledFields: React.Dispatch<React.SetStateAction<Set<string>>>;
  setMapValue: (field: 'testResultsMap', key: string, value: string) => void;
  addToArray: (field: 'extraCriteria', item: any) => void;
  setFieldValue: (field: any, value: any) => void;
  formValues: { attachments?: any[] };
  googleDriveClientId?: string;
  googleDriveFolderId?: string;
  gdToken: string | null;
  setGdToken: React.Dispatch<React.SetStateAction<string | null>>;
  setIsGDModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGDFiles: React.Dispatch<React.SetStateAction<GDFile[]>>;
  setIsLoadingGDFiles: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiProcessing: React.Dispatch<React.SetStateAction<boolean>>;
  setPendingAiRawData: React.Dispatch<React.SetStateAction<any>>;
  setPendingHighItems: React.Dispatch<React.SetStateAction<AIExtractedItem[]>>;
  setPendingLowItems: React.Dispatch<React.SetStateAction<AIExtractedItem[]>>;
  setIsMappingModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAiScanInfo: React.Dispatch<React.SetStateAction<AIScanInfo | null>>;
  setPendingDocumentSummary: React.Dispatch<React.SetStateAction<DocumentSummary | null>>;
  testingLaboratories: TestingLaboratory[];
  handleDataExtracted: (data: any, extraInfo?: any) => void;
  finalizeAiMapping: (
    rawData: any,
    highItems: AIExtractedItem[],
    confirmedLowItems: ConfirmedMapping[]
  ) => void;
  mountedRef: MutableRefObject<boolean>;
}

export function useTestResultVoiceAndDrive({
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
}: UseTestResultVoiceAndDriveParams) {
  const handleApplyVoiceCriteria = useCallback(
    (entries: ParsedVoiceCriteria[]) => {
      if (!entries || entries.length === 0) return;
      const newAiFilled = new Set(aiFilledFields);
      let matchedCount = 0;
      let extraCount = 0;

      entries.forEach((entry, index) => {
        const matchCrit = allCriteria.find((c) =>
          isCriteriaMatch(entry.criteriaName, c.name, aiLearnedMappings)
        );

        if (matchCrit) {
          setMapValue('testResultsMap', matchCrit.name, entry.value);
          newAiFilled.add(matchCrit.name);
          matchedCount++;
        } else {
          addToArray('extraCriteria', {
            id:
              typeof crypto !== 'undefined' && 'randomUUID' in crypto
                ? `extra_voice_${crypto.randomUUID()}`
                : `extra_voice_${Date.now()}_${index}`,
            name: entry.criteriaName,
            value: entry.value,
            unit: '',
            limit: '',
          });
          extraCount++;
        }
      });

      setAiFilledFields(newAiFilled);
      toast.success(
        `Giọng nói: Đã điền ${matchedCount} chỉ tiêu TCCS` +
          (extraCount > 0 ? `, ${extraCount} chỉ tiêu bổ sung.` : '.')
      );
    },
    [allCriteria, aiLearnedMappings, aiFilledFields, setMapValue, addToArray, setAiFilledFields]
  );

  const fetchFilesFromGD = useCallback(
    async (token: string) => {
      setIsLoadingGDFiles(true);
      try {
        const q = `'${googleDriveFolderId}' in parents and trashed = false`;
        const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          q
        )}&fields=files(id,name,mimeType,createdTime,size)&orderBy=createdTime+desc`;
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error('Không thể tải danh sách file.');
        }

        const data = await response.json();
        if (!mountedRef.current) return;
        setGDFiles(data.files || []);
      } catch (err: any) {
        if (!mountedRef.current) return;
        console.error(err);
        toast.error('Lỗi khi tải file từ Google Drive: ' + err.message);
        setGdToken(null);
      } finally {
        if (mountedRef.current) {
          setIsLoadingGDFiles(false);
        }
      }
    },
    [googleDriveFolderId]
  );

  const handleGDScanClick = useCallback(() => {
    if (!googleDriveClientId || !googleDriveFolderId) {
      toast.error(
        'Vui lòng cấu hình Google Client ID và Đường dẫn thư mục Google Drive trong phần Cài đặt hệ thống!'
      );
      return;
    }

    setIsGDModalOpen(true);
    if (gdToken) {
      fetchFilesFromGD(gdToken);
    } else {
      setIsLoadingGDFiles(true);
      const gClient = (window as any).google?.accounts?.oauth2?.initTokenClient({
        client_id: googleDriveClientId,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        callback: (tokenResponse: any) => {
          if (!mountedRef.current) return;
          if (tokenResponse.error) {
            setIsGDModalOpen(false);
            setIsLoadingGDFiles(false);
            toast.error('Yêu cầu đăng nhập Google Drive thất bại: ' + tokenResponse.error);
            return;
          }
          const token = tokenResponse.access_token;
          setGdToken(token);
          fetchFilesFromGD(token);
        },
      });

      if (!gClient) {
        setIsGDModalOpen(false);
        setIsLoadingGDFiles(false);
        toast.error('Không thể khởi tạo Google API Client SDK. Vui lòng tải lại trang.');
      } else {
        gClient.requestAccessToken();
      }
    }
  }, [googleDriveClientId, googleDriveFolderId, gdToken, fetchFilesFromGD]);

  const handleSelectGoogleDriveFile = useCallback(
    async (file: GDFile) => {
      setIsGDModalOpen(false);
      setIsAiProcessing(true);
      try {
        if (!gdToken) throw new Error('Mất kết nối tài khoản Google. Vui lòng thử lại.');

        const url = `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`;
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${gdToken}`,
          },
        });

        if (!response.ok) {
          throw new Error('Lỗi khi tải nội dung file từ Drive');
        }

        const blob = await response.blob();
        const fileObject = new File([blob], file.name, { type: file.mimeType });

        const prompt = buildExtractionPrompt(allActiveTccsNames, undefined, testingLaboratories);
        const result = await geminiService.extractDataFromDocument(fileObject, prompt);

        if (!mountedRef.current) return;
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

        // Điền ngay thông tin hành chính của phiếu vào Form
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

        const newAttachment = {
          name: file.name,
          url: `https://drive.google.com/file/d/${file.id}/view?usp=drivesdk`,
          source: 'google_drive' as const,
          uploadedAt: new Date().toISOString(),
        };
        setFieldValue('attachments', [...(formValues.attachments || []), newAttachment]);
        toast.success(`Đã tự động đính kèm file quét từ Google Drive: ${file.name}`);
      } catch (error: any) {
        if (!mountedRef.current) return;
        toast.error(formatGeminiError(error), { duration: 6000 });
      } finally {
        if (mountedRef.current) {
          setIsAiProcessing(false);
        }
      }
    },
    [
      gdToken,
      allActiveTccsNames,
      aiLearnedMappings,
      finalizeAiMapping,
      setFieldValue,
      formValues.attachments,
    ]
  );

  return { handleApplyVoiceCriteria, handleGDScanClick, handleSelectGoogleDriveFile };
}
