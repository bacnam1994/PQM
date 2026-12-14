/**
 * laboratoryService.ts
 * =====================
 * Dịch vụ Quản lý & Chuẩn hóa Đơn vị Kiểm nghiệm (Testing Laboratory Normalization).
 * Cung cấp:
 * 1. Danh mục Master Data mặc định (DEFAULT_TESTING_LABORATORIES).
 * 2. Thuật toán so khớp thông minh (Exact, Alias, Substring, Fuzzy).
 * 3. Phân giải chuẩn hóa labId và canonicalName cho phiếu kiểm nghiệm và đồ thị SPC.
 */

import { TestingLaboratory } from '../types/laboratory';
import { DEFAULT_TESTING_LABORATORIES } from '../constants/defaultLaboratories';
import { calculateStringSimilarity } from './ai/materialHarmonizerService';
import { normalizeName } from './criteriaAliasService';

export { DEFAULT_TESTING_LABORATORIES };

export interface LabMatchResult {
  lab: TestingLaboratory;
  confidence: 'EXACT' | 'ALIAS' | 'SUBSTRING' | 'FUZZY';
  similarity: number;
}

/**
 * Chuẩn hóa chuỗi văn bản tên Lab để tăng độ chính xác khi tìm kiếm
 */
export const normalizeLabQuery = (str: string): string => {
  if (!str) return '';
  return normalizeName(str)
    .replace(/[()[\]{},;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * So khớp một chuỗi tên Lab đầu vào với danh sách TestingLaboratory
 * Áp dụng đa tầng:
 * 1. Khớp chính xác ID hoặc Mã Code
 * 2. Khớp chính xác Canonical Name (không phân biệt hoa thường)
 * 3. Khớp chính xác một trong các Aliases
 * 4. Khớp chứa chuỗi (Substring containment)
 * 5. So khớp mờ độ tương đồng văn bản (Fuzzy similarity >= 0.72)
 */
export const matchLaboratory = (
  rawQuery: string,
  laboratories: TestingLaboratory[] = DEFAULT_TESTING_LABORATORIES
): LabMatchResult | null => {
  if (!rawQuery || typeof rawQuery !== 'string') return null;

  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const activeLabs = laboratories.filter((l) => l.isActive !== false);
  const normalizedQuery = normalizeLabQuery(trimmed);

  // 1. Khớp ID hoặc Code
  const directCodeMatch = activeLabs.find(
    (l) =>
      l.id.toLowerCase() === trimmed.toLowerCase() || l.code.toLowerCase() === trimmed.toLowerCase()
  );
  if (directCodeMatch) {
    return { lab: directCodeMatch, confidence: 'EXACT', similarity: 1.0 };
  }

  // 2. Khớp chính xác Canonical Name
  const exactCanonical = activeLabs.find(
    (l) =>
      l.canonicalName.toLowerCase() === trimmed.toLowerCase() ||
      normalizeLabQuery(l.canonicalName) === normalizedQuery
  );
  if (exactCanonical) {
    return { lab: exactCanonical, confidence: 'EXACT', similarity: 1.0 };
  }

  // 3. Khớp chính xác Aliases
  for (const lab of activeLabs) {
    if (Array.isArray(lab.aliases)) {
      for (const alias of lab.aliases) {
        if (
          alias.toLowerCase() === trimmed.toLowerCase() ||
          normalizeLabQuery(alias) === normalizedQuery
        ) {
          return { lab, confidence: 'ALIAS', similarity: 1.0 };
        }
      }
    }
  }

  // 4. Khớp Substring (VD: "Phiếu kiểm nghiệm Quatest 3 mẫu 01" chứa "Quatest 3")
  for (const lab of activeLabs) {
    const canonicalNorm = normalizeLabQuery(lab.canonicalName);
    if (
      normalizedQuery.length >= 4 &&
      (canonicalNorm.includes(normalizedQuery) || normalizedQuery.includes(canonicalNorm))
    ) {
      return { lab, confidence: 'SUBSTRING', similarity: 0.95 };
    }

    if (Array.isArray(lab.aliases)) {
      for (const alias of lab.aliases) {
        const aliasNorm = normalizeLabQuery(alias);
        if (
          aliasNorm.length >= 2 &&
          (normalizedQuery === aliasNorm ||
            normalizedQuery.startsWith(aliasNorm + ' ') ||
            normalizedQuery.endsWith(' ' + aliasNorm) ||
            normalizedQuery.includes(' ' + aliasNorm + ' ') ||
            (aliasNorm.length >= 4 &&
              (normalizedQuery.includes(aliasNorm) || aliasNorm.includes(normalizedQuery))))
        ) {
          return { lab, confidence: 'SUBSTRING', similarity: 0.92 };
        }
      }
    }
  }

  // 5. So khớp mờ (Fuzzy Semantic Matching)
  let bestMatch: LabMatchResult | null = null;
  let maxScore = 0;

  for (const lab of activeLabs) {
    // So sánh với canonicalName
    const canonScore = calculateStringSimilarity(trimmed, lab.canonicalName);
    if (canonScore > maxScore) {
      maxScore = canonScore;
      bestMatch = { lab, confidence: 'FUZZY', similarity: canonScore };
    }

    // So sánh với từng alias
    if (Array.isArray(lab.aliases)) {
      for (const alias of lab.aliases) {
        const aliasScore = calculateStringSimilarity(trimmed, alias);
        if (aliasScore > maxScore) {
          maxScore = aliasScore;
          bestMatch = { lab, confidence: 'FUZZY', similarity: aliasScore };
        }
      }
    }
  }

  if (bestMatch && maxScore >= 0.72) {
    return bestMatch;
  }

  return null;
};

/**
 * Phân giải thông tin Lab chuẩn hóa từ ID hoặc chuỗi tên tự do
 */
export const resolveCanonicalLab = (
  labNameOrId?: string,
  laboratories: TestingLaboratory[] = DEFAULT_TESTING_LABORATORIES
): { labId: string; labName: string; lab?: TestingLaboratory } => {
  if (!labNameOrId || !labNameOrId.trim()) {
    return { labId: '', labName: '' };
  }

  const trimmed = labNameOrId.trim();

  // Kiểm tra nếu là labId
  const byId = laboratories.find((l) => l.id === trimmed);
  if (byId) {
    return { labId: byId.id, labName: byId.canonicalName, lab: byId };
  }

  // So khớp qua matchLaboratory
  const matched = matchLaboratory(trimmed, laboratories);
  if (matched) {
    return {
      labId: matched.lab.id,
      labName: matched.lab.canonicalName,
      lab: matched.lab,
    };
  }

  // Fallback: Giữ nguyên tên tự do nếu chưa nhận diện được
  return { labId: '', labName: trimmed };
};

export interface UnmappedLabDetectionResult {
  testResultId: string;
  rawLabName: string;
  batchId?: string;
  batchNo?: string;
  productName?: string;
  testDate?: string;
  overallStatus?: 'PASS' | 'FAIL' | 'PENDING' | 'UNKNOWN';
  matchedLab?: TestingLaboratory;
  confidence: 'EXACT' | 'ALIAS' | 'SUBSTRING' | 'FUZZY' | 'NONE';
  similarity: number;
}

/**
 * Rà soát danh sách phiếu kiểm nghiệm để tìm các phiếu có tên lab tự do hoặc chưa gán labId chuẩn
 */
export const detectUnmappedTestResults = (
  testResults: Array<{
    id: string;
    batchId?: string;
    labId?: string;
    labName?: string;
    testDate?: string;
    overallStatus?: 'PASS' | 'FAIL' | 'PENDING' | 'UNKNOWN';
    batch?: any;
  }>,
  laboratories: TestingLaboratory[] = DEFAULT_TESTING_LABORATORIES,
  batches: Array<{
    id: string;
    batchNo?: string;
    product?: { name?: string };
    productName?: string;
  }> = []
): UnmappedLabDetectionResult[] => {
  if (!Array.isArray(testResults)) return [];

  const labMap = new Map<string, TestingLaboratory>();
  laboratories.forEach((lab) => {
    if (lab?.id) labMap.set(lab.id, lab);
  });

  const batchMap = new Map<string, { batchNo?: string; productName?: string }>();
  batches.forEach((b) => {
    if (b?.id) {
      batchMap.set(b.id, {
        batchNo: b.batchNo,
        productName: b.product?.name || b.productName,
      });
    }
  });

  const unmapped: UnmappedLabDetectionResult[] = [];

  for (const tr of testResults) {
    if (!tr || !tr.id) continue;

    const hasValidLabId = tr.labId && labMap.has(tr.labId);
    // Nếu đã có labId hợp lệ khớp trong danh mục, bỏ qua
    if (hasValidLabId) continue;

    const rawName = (tr.labName || '').trim();
    if (!rawName) continue;

    const batchInfo = tr.batchId ? batchMap.get(tr.batchId) : undefined;
    const batchNo = tr.batch?.batchNo || batchInfo?.batchNo || '---';
    const productName = tr.batch?.product?.name || batchInfo?.productName || '---';

    const match = matchLaboratory(rawName, laboratories);

    unmapped.push({
      testResultId: tr.id,
      rawLabName: rawName,
      batchId: tr.batchId,
      batchNo,
      productName,
      testDate: tr.testDate,
      overallStatus: tr.overallStatus,
      matchedLab: match ? match.lab : undefined,
      confidence: match ? match.confidence : 'NONE',
      similarity: match ? match.similarity : 0,
    });
  }

  // Sắp xếp: các mục có độ tương đồng cao lên trước để dễ duyệt
  return unmapped.sort((a, b) => b.similarity - a.similarity);
};
