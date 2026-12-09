import { HydratedBatch } from '../../../../hooks/useDataGraph';
import { AIExtractedItem } from '../../../../components/features/MappingConfirmModal';
import { evaluateDocumentConfidenceGuard } from '../../../../services/ocr/confidenceGuard';

export function applyConfidenceGuard(enrichedItems: AIExtractedItem[]): {
  highItems: AIExtractedItem[];
  lowItems: AIExtractedItem[];
  hasCriticalSuspicion: boolean;
} {
  // Chuyển đổi AIExtractedItem → ExtractedCriterionItem tương thích với guard
  const guardInput = enrichedItems.map((item) => ({
    criteriaName: item.criteriaName,
    mappedName: item.mappedName,
    confidence: (item.confidence === 'high' ? 'high' : 'low') as 'high' | 'low',
    confidenceScore: item.confidenceScore,
    value: item.value ?? '',
    unit: item.unit,
    limit: item.limit,
    sourcePageNumber: item.sourcePageNumber ?? 1,
  }));

  const report = evaluateDocumentConfidenceGuard(guardInput);

  // Ánh xạ kết quả guard trở lại AIExtractedItem với assessment bổ sung
  const highItems: AIExtractedItem[] = [];
  const lowItems: AIExtractedItem[] = [];

  report.guardedItems.forEach((guarded, idx) => {
    const original = enrichedItems[idx];
    const enriched: AIExtractedItem = {
      ...original,
      confidenceScore: guarded.assessment.overallScore,
      warningMessages:
        guarded.assessment.warningMessages.length > 0
          ? guarded.assessment.warningMessages
          : original.warningMessages,
      isSuspicious: guarded.assessment.isLowConfidence,
    };

    // Rule 12: Nếu guard yêu cầu xác nhận thủ công → buộc vào lowItems
    if (guarded.assessment.requiresManualConfirmation) {
      lowItems.push(enriched);
    } else {
      // Chỉ điền tự động nếu cả AI VÀ guard đều tin tưởng
      if (original.confidence === 'high' && original.mappedName) {
        highItems.push(enriched);
      } else {
        lowItems.push(enriched);
      }
    }
  });

  return { highItems, lowItems, hasCriticalSuspicion: report.hasCriticalSuspicion };
}

/**
 * Chuẩn hóa chuỗi ngày tháng đa định dạng từ OCR (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY,
 * YYYY-MM-DD, "Ngày DD tháng MM năm YYYY", MM/YYYY) sang chuẩn ISO YYYY-MM-DD cho <DSDateInput>.
 */
export function parseFlexibleOcrDate(rawDate?: string): string {
  if (!rawDate || typeof rawDate !== 'string') return '';
  const cleaned = rawDate.trim();
  if (!cleaned) return '';

  // 1. Đã ở dạng chuẩn YYYY-MM-DD
  const isoMatch = cleaned.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // 2. Dạng văn bản tiếng Việt: "Ngày 05 tháng 11 năm 2026"
  const vnTextMatch = cleaned.match(
    /ng[àa]y\s*(\d{1,2})\s*th[áa]ng\s*(\d{1,2})\s*n[ăa]m\s*(\d{4})/i
  );
  if (vnTextMatch) {
    return `${vnTextMatch[3]}-${vnTextMatch[2].padStart(2, '0')}-${vnTextMatch[1].padStart(2, '0')}`;
  }

  // 3. Dạng DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (hoặc có chuỗi phụ phía trước/sau)
  const dmyMatch = cleaned.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = dmyMatch[3];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // 4. Dạng DD/MM/YY (năm 2 chữ số)
  const shortYearMatch = cleaned.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (shortYearMatch) {
    const d = parseInt(shortYearMatch[1], 10);
    const m = parseInt(shortYearMatch[2], 10);
    const y = `20${shortYearMatch[3]}`;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // 5. Dạng MM/YYYY (cho NSX/HD chỉ ghi tháng/năm)
  const myMatch = cleaned.match(/^(\d{1,2})[/\-.](\d{4})$/);
  if (myMatch) {
    const m = parseInt(myMatch[1], 10);
    if (m >= 1 && m <= 12) {
      return `${myMatch[2]}-${String(m).padStart(2, '0')}-01`;
    }
  }

  return '';
}

/**
 * Làm sạch chuỗi Số lô trích xuất từ OCR (bóc bỏ tiền tố "Số lô:", "Lô SX:", "Batch No:", v.v.)
 */
export function cleanExtractedBatchNo(rawBatchNo?: string): string {
  if (!rawBatchNo || typeof rawBatchNo !== 'string') return '';
  let cleaned = rawBatchNo
    .trim()
    .replace(
      /^(số\s*lô(\s*sx|\s*sản\s*xuất)?|lô\s*(sx|sản\s*xuất)|mã\s*lô|batch(\s*no\.?|\s*number)?|lot(\s*no\.?|\s*number)?|lô)\s*[:.\-#]?\s*/i,
      ''
    )
    .trim();
  // Nếu có ghi chú ngoặc đơn phía sau như "682605 (NSX: 01/2026)" thì tách phần mã lô chính
  const parenIdx = cleaned.indexOf('(');
  if (parenIdx > 1) {
    cleaned = cleaned.slice(0, parenIdx).trim();
  }
  return cleaned;
}

/**
 * Tìm Lô sản xuất trong hệ thống khớp với dữ liệu OCR (hỗ trợ khớp chính xác, khớp chữ-số và khớp chứa token)
 */
export function findMatchingBatchFromOcr(
  normalized: { batchId?: string; batchNo?: string },
  hydratedBatches: HydratedBatch[]
): HydratedBatch | undefined {
  if (normalized.batchId) {
    const byId = hydratedBatches.find((b) => b.id === normalized.batchId);
    if (byId) return byId;
  }
  const cleanedBatchNo = cleanExtractedBatchNo(normalized.batchNo);
  if (!cleanedBatchNo) return undefined;

  const upperClean = cleanedBatchNo.toUpperCase();
  // 1. Khớp chính xác
  let match = hydratedBatches.find((b) => b.batchNo?.trim().toUpperCase() === upperClean);
  if (match) return match;

  // 2. Khớp chuẩn hóa chữ-số
  const normClean = upperClean.replace(/[^A-Z0-9]/g, '');
  if (normClean.length >= 2) {
    match = hydratedBatches.find((b) => {
      const norm = (b.batchNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return norm && norm === normClean;
    });
    if (match) return match;
  }

  // 3. Khớp chứa (nếu mã lô trong hệ thống >= 3 ký tự và nằm trọn trong chuỗi OCR hoặc ngược lại)
  if (normClean.length >= 3) {
    match = hydratedBatches.find((b) => {
      const bNo = (b.batchNo || '').trim().toUpperCase();
      if (bNo.length < 3) return false;
      return upperClean.includes(bNo) || bNo.includes(upperClean);
    });
  }
  return match;
}
