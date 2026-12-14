/**
 * aiGovernance.test.ts
 * =======================================================
 * Kiểm thử kiến trúc Quản trị AI (P11 - AI Governance Architecture Test)
 * Đảm bảo:
 * 1. AI chỉ đóng vai trò: OCR, Mapping, Suggestion, Explanation, Summary, Prediction, Investigation.
 * 2. AI KHÔNG BAO GIỜ tự ý đưa ra quyết định PASS/FAIL có tính thẩm quyền (Authoritative Decision).
 * 3. Mọi đánh giá PASS/FAIL bắt buộc phải qua Deterministic Evaluation Engine (QualityEvaluationEngine).
 * 4. Các luồng nghiệp vụ rủi ro cao (Clearance, Release, OOS) bắt buộc Human-in-the-Loop.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { QualityEvaluationEngine } from '../../src/domain/evaluation/QualityEvaluationEngine';
import { CriterionEvaluator } from '../../src/domain/evaluation/CriterionEvaluator';
import { Criterion } from '../../src/types';

describe('P11 — AI Governance & Deterministic Evaluation Authority', () => {
  describe('Nguyên tắc 1: Quyền quyết định ĐẠT / KHÔNG ĐẠT thuộc về Deterministic Engine', () => {
    it('QualityEvaluationEngine & CriterionEvaluator đánh giá hoàn toàn tất định (deterministic), không phụ thuộc AI', () => {
      const criterion: Criterion = {
        name: 'Định lượng Paracetamol',
        type: 'NUMBER',
        min: 95.0,
        max: 105.0,
      } as any;

      // TH1: 100.0% -> PASS
      const passResult = CriterionEvaluator.evaluateCriterion(criterion, '100.0');
      expect(passResult.isPass).toBe(true);
      expect(QualityEvaluationEngine.evaluateCriterionSmart(criterion, '100.0')).toBe(true);

      // TH2: 90.0% -> FAIL
      const failResult = CriterionEvaluator.evaluateCriterion(criterion, '90.0');
      expect(failResult.isPass).toBe(false);
      expect(QualityEvaluationEngine.evaluateCriterionSmart(criterion, '90.0')).toBe(false);

      // Cùng input luôn ra cùng output (100% deterministic)
      const repeatResult = CriterionEvaluator.evaluateCriterion(criterion, '90.0');
      expect(repeatResult.isPass).toBe(failResult.isPass);
    });
  });

  describe('Nguyên tắc 3: Kiểm tra tĩnh mã nguồn — Không có AI service nào tự ý cập nhật Firebase trực tiếp', () => {
    it('toàn bộ file trong src/services/ai không được gọi trực tiếp Firebase mutation API (set, remove, update)', () => {
      const aiDir = path.resolve(__dirname, '../../src/services/ai');
      const files = fs
        .readdirSync(aiDir)
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

      const directMutationPatterns = [
        /\bset\s*\(\s*ref\s*\(/,
        /\bremove\s*\(\s*ref\s*\(/,
        /\bupdate\s*\(\s*ref\s*\(/,
      ];

      const violations: string[] = [];

      for (const file of files) {
        const filePath = path.join(aiDir, file);
        const content = fs.readFileSync(filePath, 'utf-8');

        for (const pattern of directMutationPatterns) {
          if (pattern.test(content)) {
            violations.push(`${file} vi phạm: tự ý gọi direct Firebase mutation: ${pattern}`);
          }
        }
      }

      expect(violations).toEqual([]);
    });
  });
});
