import { describe, it, expect } from 'vitest';
import { CriterionEvaluator } from '../domain/evaluation/CriterionEvaluator';
import { CriterionType } from '../types';
import {
  normalizeUnitToken,
  areUnitsEquivalent,
  convertValueBetweenUnits,
  detectBorderlineWarning,
} from './unitConverter';

describe('unitConverter — Quy đổi đơn vị & Cảnh báo sát biên (Nhóm 1)', () => {
  it('chuẩn hóa đơn vị tiếng Việt và ký hiệu Hy Lạp µ/μ', () => {
    expect(normalizeUnitToken('µg/viên')).toBe('ug/vien');
    expect(normalizeUnitToken('mg / kg')).toBe('mg/kg');
    expect(normalizeUnitToken(' % w/w ')).toBe('%w/w');
  });

  it('nhận diện các cặp đơn vị tương đương ngữ nghĩa', () => {
    expect(areUnitsEquivalent('mg/kg', 'ppm')).toBe(true);
    expect(areUnitsEquivalent('µg/kg', 'ppb')).toBe(true);
    expect(areUnitsEquivalent('µg', 'mcg')).toBe(true);
    expect(areUnitsEquivalent('mg/viên', 'mg/tablet')).toBe(true);
    expect(areUnitsEquivalent('mg', 'ml')).toBe(false);
  });

  it('quy đổi chính xác khối lượng (kg ↔ g ↔ mg ↔ µg)', () => {
    const r1 = convertValueBetweenUnits(500, 'µg', 'mg');
    expect(r1?.converted).toBe(true);
    expect(r1?.convertedValue).toBe(0.5);

    const r2 = convertValueBetweenUnits(1.2, 'g', 'mg');
    expect(r2?.convertedValue).toBe(1200);
  });

  it('quy đổi chính xác nồng độ (mg/kg ↔ ppm ↔ µg/kg ↔ ppb ↔ %)', () => {
    // 500 µg/kg = 0.5 mg/kg
    const r1 = convertValueBetweenUnits(500, 'µg/kg', 'mg/kg');
    expect(r1?.converted).toBe(true);
    expect(r1?.convertedValue).toBe(0.5);

    // 250 ppb = 0.25 ppm
    const r2 = convertValueBetweenUnits(250, 'ppb', 'ppm');
    expect(r2?.convertedValue).toBe(0.25);

    // 0.05 % = 500 mg/kg
    const r3 = convertValueBetweenUnits(0.05, '%', 'mg/kg');
    expect(r3?.convertedValue).toBe(500);

    // mg/kg <-> ppm không cần scale
    const r4 = convertValueBetweenUnits(1.5, 'ppm', 'mg/kg');
    expect(r4?.converted).toBe(false);
    expect(r4?.convertedValue).toBe(1.5);
  });

  it('quy đổi chính xác đơn vị theo liều (mg/viên ↔ µg/viên)', () => {
    const r = convertValueBetweenUnits(400, 'µg/viên', 'mg/viên');
    expect(r?.converted).toBe(true);
    expect(r?.convertedValue).toBe(0.4);

    // Khác mẫu số liều (viên vs gói) -> trả null (fail-safe)
    expect(convertValueBetweenUnits(400, 'mg/viên', 'mg/gói')).toBeNull();
  });

  it('trả về null khi khác họ đơn vị (mg vs ml, CFU/g vs mg/kg)', () => {
    expect(convertValueBetweenUnits(10, 'mg', 'ml')).toBeNull();
    expect(convertValueBetweenUnits(100, 'CFU/g', 'mg/kg')).toBeNull();
  });

  it('phát hiện đúng cảnh báo sát biên (Borderline 10%) cho khoảng Min–Max và chỉ Max', () => {
    // Dải 90 - 110 (biên độ 20 -> vùng sát biên 10% là <= 92 hoặc >= 108)
    expect(detectBorderlineWarning(100, 90, 110).isBorderline).toBe(false);
    expect(detectBorderlineWarning(91, 90, 110)).toMatchObject({
      isBorderline: true,
      side: 'MIN',
    });
    expect(detectBorderlineWarning(109, 90, 110)).toMatchObject({
      isBorderline: true,
      side: 'MAX',
    });
    // Ngoài khoảng (FAIL) -> không báo borderline
    expect(detectBorderlineWarning(115, 90, 110).isBorderline).toBe(false);

    // Giới hạn tối đa (VD: Chì <= 10 mg/kg -> 9.2 đạt 92% trần)
    expect(detectBorderlineWarning(9.2, undefined, 10)).toMatchObject({
      isBorderline: true,
      side: 'MAX',
      proximityPercent: 92,
    });
    expect(detectBorderlineWarning(5, undefined, 10).isBorderline).toBe(false);
  });

  it('CriterionEvaluator tự động quy đổi đơn vị khi PKN và TCCS dùng đơn vị khác cùng họ', () => {
    const leadSpec = {
      name: 'Chì (Pb)',
      type: CriterionType.NUMBER,
      unit: 'mg/kg',
      max: 1,
    };

    // 500 µg/kg = 0.5 mg/kg <= 1 mg/kg -> PASS (giữ rawValue = 500)
    const passRes = CriterionEvaluator.evaluateCriterion(leadSpec, '500', 'µg/kg');
    expect(passRes.isPass).toBe(true);
    expect(passRes.rawValue).toBe('500');
    expect(passRes.alternateNote).toContain('0.5 mg/kg');

    // 1500 µg/kg = 1.5 mg/kg > 1 mg/kg -> FAIL
    const failRes = CriterionEvaluator.evaluateCriterion(leadSpec, '1500', 'µg/kg');
    expect(failRes.isPass).toBe(false);

    // Tự động tách đơn vị gõ trực tiếp trong chuỗi giá trị ("500 µg/kg" mà không cần truyền tham số thứ 3)
    const inlinePass = CriterionEvaluator.evaluateCriterion(leadSpec, '500 µg/kg');
    expect(inlinePass.isPass).toBe(true);
    expect(inlinePass.alternateNote).toContain('0.5 mg/kg');

    const inlineFail = CriterionEvaluator.evaluateCriterion(leadSpec, '1500 ppb');
    expect(inlineFail.isPass).toBe(false);
  });
});
