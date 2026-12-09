import { Criterion, CriterionType, AlternateRule } from '../../../types';
import {
  ensureArray,
  parseFlexibleValue,
  normalizeNumericString,
  parseNumberFromText,
  removeUndefined,
} from '../../../utils';
import { tccsFormSchema } from '../../../schemas';

export const COMMON_CRITERIA_UNITS = [
  'mg/viên',
  'g/gói',
  'mg/gói',
  'mg/ml',
  'mcg/ml',
  'µg/ml',
  'mg',
  'g',
  'kg',
  'mcg',
  'µg',
  'ml',
  'l',
  '%',
  '% w/w',
  '% w/v',
  'CFU/g',
  'CFU/ml',
  'CFU/10g',
  'CFU/25g',
  'ppm',
  'ppb',
  'mg/kg',
  'µg/kg',
  'viên',
  'nang',
  'ống',
  'gói',
  'lọ',
  'chai',
  'độ',
];

export interface TccsFormState {
  productId: string;
  code: string;
  issueDate: string;
  packaging: string;
  storage: string;
  shelfLife: string;
  standardRefs: string[];
  mainCriteria: (Criterion & { notes?: string })[];
  microbiologicalCriteria: (Criterion & { notes?: string })[];
  heavyMetalCriteria: (Criterion & { notes?: string })[];
  mycotoxinCriteria: (Criterion & { notes?: string })[];
  alternateRules: AlternateRule[];
}

export const initialTccsFormState: TccsFormState = {
  productId: '',
  code: '',
  issueDate: new Date().toISOString().split('T')[0],
  packaging: '',
  storage: '',
  shelfLife: '',
  standardRefs: [],
  mainCriteria: [
    { name: '', unit: '', min: undefined, max: undefined, type: CriterionType.NUMBER, notes: '' },
  ],
  microbiologicalCriteria: [
    { name: '', unit: '', max: undefined, type: CriterionType.NUMBER, notes: '' },
  ],
  heavyMetalCriteria: [
    { name: '', unit: '', max: undefined, type: CriterionType.NUMBER, notes: '' },
  ],
  mycotoxinCriteria: [],
  alternateRules: [],
};

export const calculateRangePreview = (text: string): string | null => {
  const fmt = (n: number): string => {
    if (isNaN(n)) return '...';
    const num = parseFloat(n.toPrecision(12));
    if (num === 0) return '0';
    if (Math.abs(num) >= 1000 || (Math.abs(num) > 0 && Math.abs(num) <= 0.001)) {
      const exponent = Math.floor(Math.log10(Math.abs(num)));
      const mantissa = num / Math.pow(10, exponent);
      const roundedMantissa = Math.round(mantissa * 1000) / 1000;
      if (roundedMantissa === 1) return `10^${exponent}`;
      return `${roundedMantissa} × 10^${exponent}`;
    }
    return num.toLocaleString('vi-VN');
  };
  const lower = normalizeNumericString(text.toLowerCase());
  if (['không được có', 'không có', 'âm tính', 'negative', 'kđc'].some((k) => lower.includes(k)))
    return 'Yêu cầu: Không phát hiện / Âm tính';
  const pmSymbol = text.includes('±') ? '±' : text.includes('+/-') ? '+/-' : null;
  if (pmSymbol) {
    const parts = text.split(pmSymbol);
    const base = parseFlexibleValue(parts[0]);
    const tolerancePart = parts[1] || '';
    let tolerance = parseFlexibleValue(tolerancePart);
    if (base !== null && tolerance !== null) {
      if (tolerancePart.includes('%')) tolerance = base * (tolerance / 100);
      return `Khoảng chấp nhận: ${fmt(base - tolerance)} ~ ${fmt(base + tolerance)}`;
    }
  }
  const numbers = (lower.match(/-?\d+(\.\d+)?(e[+-]?\d+)?/g) || []).map(Number);
  const isRange =
    lower.includes('đến') ||
    lower.includes('~') ||
    (lower.includes('-') && !lower.startsWith('-') && numbers.length > 1);
  if (isRange && numbers.length >= 2)
    return `Khoảng chấp nhận: ${fmt(numbers[0])} ~ ${fmt(numbers[1])}`;
  const isGreater = /lớn hơn|>/g.test(lower);
  const isLess = /nhỏ hơn|bé hơn|</g.test(lower);
  if (numbers.length > 0) {
    if (isGreater && isLess && numbers.length >= 2) {
      const sorted = numbers.sort((a, b) => a - b);
      return `Khoảng chấp nhận: ${fmt(sorted[0])} ~ ${fmt(sorted[1])}`;
    }
    if (isGreater)
      return `Yêu cầu: ${lower.includes('≥') || lower.includes('bằng') ? '≥' : '>'} ${fmt(numbers[0])}`;
    if (isLess)
      return `Yêu cầu: ${lower.includes('≤') || lower.includes('bằng') ? '≤' : '<'} ${fmt(numbers[0])}`;
  }
  return null;
};

export const validateTCCS = (values: TccsFormState) => {
  const errors: Record<string, string> = {};

  const nonEmptyMain = ensureArray(values.mainCriteria).filter(
    (c) => c && c.name && c.name.trim() !== ''
  );
  const nonEmptySafety = [
    ...ensureArray(values.microbiologicalCriteria),
    ...ensureArray(values.heavyMetalCriteria),
    ...ensureArray(values.mycotoxinCriteria),
  ].filter((c) => c && c.name && c.name.trim() !== '');

  const zodResult = tccsFormSchema.safeParse({
    productId: values.productId,
    code: values.code,
    issueDate: values.issueDate,
    packaging: values.packaging || '',
    storage: values.storage || '',
    shelfLife: values.shelfLife || '',
    mainQualityCriteria: nonEmptyMain,
    safetyCriteria: nonEmptySafety,
  });

  if (!zodResult.success) {
    for (const issue of zodResult.error.issues) {
      const field = issue.path[0] as string;
      if (field && !errors[field]) {
        errors[field] = issue.message;
      }
    }
  }

  if (nonEmptyMain.length === 0 && nonEmptySafety.length === 0) {
    errors.mainQualityCriteria =
      'Vui lòng nhập ít nhất 1 chỉ tiêu chất lượng hoặc chỉ tiêu an toàn';
  }

  const checkMinMax = (list: Criterion[], sectionName: string, label: string) => {
    ensureArray(list).forEach((c, idx) => {
      if (
        c &&
        c.name &&
        c.name.trim() !== '' &&
        c.type === CriterionType.NUMBER &&
        c.min !== undefined &&
        c.max !== undefined &&
        c.min !== null &&
        c.max !== null &&
        String(c.min).trim() !== '' &&
        String(c.max).trim() !== ''
      ) {
        const minNum = parseNumberFromText(String(c.min));
        const maxNum = parseNumberFromText(String(c.max));
        if (!isNaN(minNum) && !isNaN(maxNum) && minNum > maxNum) {
          errors[`minMax_${sectionName}_${idx}`] =
            `Mục ${label} - Chỉ tiêu "${c.name || `#${idx + 1}`}": Min (${c.min}) không được lớn hơn Max (${c.max})`;
        }
      }
    });
  };

  checkMinMax(values.mainCriteria, 'main', 'Chất lượng chính');
  checkMinMax(values.microbiologicalCriteria, 'micro', 'Vi sinh');
  checkMinMax(values.heavyMetalCriteria, 'metal', 'Kim loại nặng');
  checkMinMax(values.mycotoxinCriteria, 'mycotoxin', 'Độc tố vi nấm & Khác');

  return errors;
};

export const sanitizeTccsCriterion = (c: Criterion & { notes?: string }, category?: string) => {
  const cleaned: Record<string, unknown> = {
    ...c,
    name: String(c.name || '').trim(),
    unit: String(c.unit || '').trim(),
    type:
      c.type === CriterionType.TEXT || String(c.type) === 'TEXT'
        ? CriterionType.TEXT
        : CriterionType.NUMBER,
  };
  if (category) cleaned.category = category;
  if (cleaned.type === CriterionType.NUMBER) {
    if (c.min !== undefined && c.min !== null && String(c.min).trim() !== '') {
      const parsedMin = parseNumberFromText(String(c.min));
      cleaned.min = !isNaN(parsedMin) ? parsedMin : c.min;
    } else {
      delete cleaned.min;
    }
    if (c.max !== undefined && c.max !== null && String(c.max).trim() !== '') {
      const parsedMax = parseNumberFromText(String(c.max));
      cleaned.max = !isNaN(parsedMax) ? parsedMax : c.max;
    } else {
      delete cleaned.max;
    }
  } else {
    delete cleaned.min;
    delete cleaned.max;
  }
  return removeUndefined(cleaned) as Criterion;
};
