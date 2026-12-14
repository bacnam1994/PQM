/**
 * unitConverter.ts
 * ================
 * Bộ quy đổi đơn vị chuẩn hóa (100% deterministic, pure functions) phục vụ:
 * 1. Đối chiếu tự động kết quả Phiếu Kiểm Nghiệm (PKN) với giới hạn Tiêu chuẩn cơ sở (TCCS)
 *    khi đơn vị trả về khác nhau (VD: µg/kg ↔ mg/kg ↔ ppm ↔ ppb; mg ↔ g ↔ µg; mg/viên ↔ µg/viên).
 * 2. Cảnh báo kết quả sát biên giới hạn (Borderline / Near-OOS warning trong vùng 10% biên độ)
 *    mà KHÔNG làm thay đổi kết luận tất định PASS/FAIL.
 */

export interface UnitConversionResult {
  convertedValue: number;
  factor: number;
  converted: boolean;
  fromUnit: string;
  toUnit: string;
  note?: string;
}

export interface BorderlineWarningResult {
  isBorderline: boolean;
  side?: 'MIN' | 'MAX';
  proximityPercent?: number;
  message?: string;
}

type UnitFamily = 'MASS' | 'VOLUME' | 'CONCENTRATION' | 'PER_DOSE';

interface ParsedUnitSpec {
  family: UnitFamily;
  /** Hệ số quy đổi về đơn vị chuẩn của họ (MASS: mg, VOLUME: ml, CONCENTRATION: mg/kg = ppm, PER_DOSE: mg/<denominator>) */
  toBaseFactor: number;
  denominator?: string;
  canonicalLabel: string;
}

const MASS_FACTORS_TO_MG: Record<string, number> = {
  kg: 1_000_000,
  g: 1_000,
  gr: 1_000,
  gam: 1_000,
  mg: 1,
  ug: 0.001,
  mcg: 0.001,
  ng: 0.000001,
};

const VOLUME_FACTORS_TO_ML: Record<string, number> = {
  l: 1_000,
  lit: 1_000,
  ml: 1,
  ul: 0.001,
  mcl: 0.001,
};

/**
 * Đơn vị nồng độ chuẩn hóa về `mg/kg` (= `ppm`):
 * - 1% (w/w) = 10 g/kg = 10,000 mg/kg = 10,000 ppm
 * - 1 mg/g = 1,000 mg/kg = 1,000 ppm
 * - 1 mg/kg = 1 ppm = 1,000 µg/kg = 1,000 ppb
 * - 1 µg/g = 1 mg/kg = 1 ppm
 */
const CONCENTRATION_FACTORS_TO_PPM: Record<string, number> = {
  '%': 10_000,
  '%w/w': 10_000,
  '%kl/kl': 10_000,
  'g/kg': 1_000,
  'mg/g': 1_000,
  'mg/kg': 1,
  'ug/g': 1,
  'mcg/g': 1,
  ppm: 1,
  'ug/kg': 0.001,
  'mcg/kg': 0.001,
  ppb: 0.001,
  'ng/g': 0.001,
  'mg/l': 1,
  'ug/l': 0.001,
  'mcg/l': 0.001,
  'mg/ml': 1_000,
  'ug/ml': 1,
  'mcg/ml': 1,
};

const DENOMINATOR_ALIASES: Record<string, string> = {
  vien: 'vien',
  tablet: 'vien',
  tab: 'vien',
  cap: 'nang',
  capsule: 'nang',
  nang: 'nang',
  goi: 'goi',
  sachet: 'goi',
  ong: 'ong',
  ampoule: 'ong',
  lo: 'lo',
  chai: 'chai',
  ml: 'ml',
  '100ml': '100ml',
  '10ml': '10ml',
  '5ml': '5ml',
  g: 'g',
  '100g': '100g',
};

/**
 * Chuẩn hóa chuỗi đơn vị (bỏ dấu tiếng Việt, đổi µ/μ -> u, bỏ khoảng trắng thừa)
 */
export const normalizeUnitToken = (rawUnit?: string): string => {
  if (!rawUnit) return '';
  return rawUnit
    .trim()
    .replace(/[µμ]/g, 'u')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, '');
};

const parseUnitSpec = (rawUnit?: string): ParsedUnitSpec | null => {
  const token = normalizeUnitToken(rawUnit);
  if (!token) return null;

  // 1. Kiểm tra nồng độ chuẩn trước (vì mg/kg, mg/g, ug/ml nằm trong CONCENTRATION)
  if (token in CONCENTRATION_FACTORS_TO_PPM) {
    return {
      family: 'CONCENTRATION',
      toBaseFactor: CONCENTRATION_FACTORS_TO_PPM[token],
      canonicalLabel: token,
    };
  }

  // 2. Đơn vị khối lượng thuần
  if (token in MASS_FACTORS_TO_MG) {
    return {
      family: 'MASS',
      toBaseFactor: MASS_FACTORS_TO_MG[token],
      canonicalLabel: token,
    };
  }

  // 3. Đơn vị thể tích thuần
  if (token in VOLUME_FACTORS_TO_ML) {
    return {
      family: 'VOLUME',
      toBaseFactor: VOLUME_FACTORS_TO_ML[token],
      canonicalLabel: token,
    };
  }

  // 4. Đơn vị theo liều: `<mass>/<denominator>` (VD: mg/viên, µg/viên, g/gói, mg/5ml)
  const slashIdx = token.indexOf('/');
  if (slashIdx > 0) {
    const num = token.slice(0, slashIdx);
    const denRaw = token.slice(slashIdx + 1);
    const den = DENOMINATOR_ALIASES[denRaw] || denRaw;
    if (num in MASS_FACTORS_TO_MG && den) {
      return {
        family: 'PER_DOSE',
        toBaseFactor: MASS_FACTORS_TO_MG[num],
        denominator: den,
        canonicalLabel: `${num}/${den}`,
      };
    }
  }

  return null;
};

/**
 * Tách đơn vị đi kèm ở cuối chuỗi giá trị kiểm nghiệm (VD: "500 µg/kg" -> "µg/kg", "< 250 ppb" -> "ppb").
 * Chỉ trả về đơn vị nếu nó nằm trong các họ đo lường đã được định nghĩa (tránh nhận nhầm chữ thường).
 */
export const extractTrailingUnit = (rawValue: unknown): string | undefined => {
  if (typeof rawValue !== 'string') return undefined;
  const trimmed = rawValue.trim();
  if (!trimmed) return undefined;
  // Khớp phần số ở đầu (có thể kèm toán tử <, <=, >, >=, ~) và phần đơn vị phía sau
  const match = trimmed.match(
    /^[<≤>≥~=]?\s*-?\d+(?:[.,]\d+)?(?:\s*[eE][+-]?\d+)?\s+([a-zA-Zµμ%/\u00C0-\u1EF9][a-zA-Z0-9µμ%/\u00C0-\u1EF9\s]*)$/
  );
  if (!match) return undefined;
  const candidate = match[1].trim();
  return parseUnitSpec(candidate) ? candidate : undefined;
};

/**
 * Kiểm tra xem 2 đơn vị có tương đương về mặt ngữ nghĩa hay không (VD: `mg/kg` === `ppm`, `µg` === `mcg`)
 */
export const areUnitsEquivalent = (unitA?: string, unitB?: string): boolean => {
  const normA = normalizeUnitToken(unitA);
  const normB = normalizeUnitToken(unitB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const specA = parseUnitSpec(unitA);
  const specB = parseUnitSpec(unitB);
  if (!specA || !specB) return false;

  return (
    specA.family === specB.family &&
    specA.denominator === specB.denominator &&
    Math.abs(specA.toBaseFactor - specB.toBaseFactor) < 1e-12
  );
};

/**
 * Quy đổi một giá trị số từ `fromUnit` sang `toUnit`.
 * - Nếu 2 đơn vị không cùng họ hoặc không nhận diện được → trả về `null` (fail-safe, không đoán bừa).
 * - Nếu 2 đơn vị tương đương (factor === 1) → trả về `{ convertedValue: value, factor: 1, converted: false }`.
 */
export const convertValueBetweenUnits = (
  value: number,
  fromUnit?: string,
  toUnit?: string
): UnitConversionResult | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (!fromUnit || !toUnit) return null;

  const specFrom = parseUnitSpec(fromUnit);
  const specTo = parseUnitSpec(toUnit);
  if (!specFrom || !specTo) return null;
  if (specFrom.family !== specTo.family) return null;
  if (specFrom.denominator !== specTo.denominator) return null;

  const factor = specFrom.toBaseFactor / specTo.toBaseFactor;
  if (!Number.isFinite(factor) || factor <= 0) return null;

  const isSameScale = Math.abs(factor - 1) < 1e-12;
  const convertedValue = isSameScale ? value : parseFloat((value * factor).toPrecision(12));

  return {
    convertedValue,
    factor,
    converted: !isSameScale,
    fromUnit: fromUnit.trim(),
    toUnit: toUnit.trim(),
    note: isSameScale
      ? undefined
      : `Quy đổi tự động: ${value} ${fromUnit.trim()} = ${convertedValue} ${toUnit.trim()}`,
  };
};

/**
 * Phát hiện kết quả ĐẠT nhưng nằm sát biên giới hạn (vùng 10% cuối trước khi vượt ngưỡng Min/Max).
 * Chỉ dùng để hiển thị cảnh báo sớm OOT (Out of Trend), KHÔNG thay đổi trạng thái PASS/FAIL.
 */
export const detectBorderlineWarning = (
  value: number,
  min?: number,
  max?: number,
  marginRatio: number = 0.1
): BorderlineWarningResult => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { isBorderline: false };
  }

  const hasMin = typeof min === 'number' && Number.isFinite(min);
  const hasMax = typeof max === 'number' && Number.isFinite(max);

  // Trường hợp dải khoảng [min, max]
  if (hasMin && hasMax && max > min) {
    if (value < min || value > max) return { isBorderline: false };
    const span = max - min;
    const threshold = span * marginRatio;

    if (value - min <= threshold) {
      const pct = Math.round(((value - min) / span) * 100);
      return {
        isBorderline: true,
        side: 'MIN',
        proximityPercent: pct,
        message: `Sát cận dưới (cách Min ${pct}% biên độ cho phép)`,
      };
    }
    if (max - value <= threshold) {
      const pct = Math.round(((max - value) / span) * 100);
      return {
        isBorderline: true,
        side: 'MAX',
        proximityPercent: pct,
        message: `Sát cận trên (cách Max ${pct}% biên độ cho phép)`,
      };
    }
    return { isBorderline: false };
  }

  // Trường hợp chỉ có giới hạn trên (<= max, VD kim loại nặng, vi sinh)
  if (!hasMin && hasMax && max > 0) {
    if (value > max || value < 0) return { isBorderline: false };
    const ratio = value / max;
    if (ratio >= 1 - marginRatio) {
      const pct = Math.round(ratio * 100);
      return {
        isBorderline: true,
        side: 'MAX',
        proximityPercent: pct,
        message: `Sát giới hạn tối đa (đạt ${pct}% mức trần cho phép)`,
      };
    }
    return { isBorderline: false };
  }

  // Trường hợp chỉ có giới hạn dưới (>= min)
  if (hasMin && !hasMax && min > 0) {
    if (value < min) return { isBorderline: false };
    const upperWatch = min * (1 + marginRatio);
    if (value <= upperWatch) {
      const pct = Math.round(((value - min) / min) * 100);
      return {
        isBorderline: true,
        side: 'MIN',
        proximityPercent: pct,
        message: `Sát giới hạn tối thiểu (chỉ cao hơn Min ${pct}%)`,
      };
    }
  }

  return { isBorderline: false };
};
