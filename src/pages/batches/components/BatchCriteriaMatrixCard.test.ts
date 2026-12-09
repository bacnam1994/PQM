import { describe, it, expect } from 'vitest';
import { buildBatchCriteriaMatrix } from './BatchCriteriaMatrixCard';
import { CriterionType, TCCS, TestResult } from '../../../types';

describe('buildBatchCriteriaMatrix — Ma trận đa phiếu & Retest (Nhóm 2)', () => {
  const mockTccs: TCCS = {
    id: 'tccs_1',
    productId: 'prod_1',
    code: 'TCCS 01:2026',
    issueDate: '2026-01-01',
    isActive: true,
    mainQualityCriteria: [
      { name: 'Định lượng Vitamin C', unit: 'mg', min: 90, max: 110, type: CriterionType.NUMBER },
      { name: 'Độ ẩm', unit: '%', max: 5, type: CriterionType.NUMBER },
    ],
    safetyCriteria: [{ name: 'Chì (Pb)', unit: 'mg/kg', max: 3, type: CriterionType.NUMBER }],
    createdAt: '2026-01-01T00:00:00Z',
  };

  it('gộp đa phiếu (Nội bộ + Lab ngoài), nhận diện Retest mới nhất và chỉ tiêu còn thiếu', () => {
    const results: TestResult[] = [
      {
        id: 'tr_old_fail',
        batchId: 'b_1',
        labName: 'Phòng QC Nội bộ',
        testDate: '2026-03-01',
        overallStatus: 'FAIL',
        createdAt: '2026-03-01T08:00:00Z',
        results: [
          { criteriaName: 'Định lượng Vitamin C', value: 85, unit: 'mg', isPass: false },
          { criteriaName: 'Độ ẩm', value: 4.8, unit: '%', isPass: true },
        ],
      },
      {
        id: 'tr_retest_pass',
        batchId: 'b_1',
        labName: 'QUATEST 3',
        testDate: '2026-03-05',
        overallStatus: 'PASS',
        createdAt: '2026-03-05T08:00:00Z',
        results: [{ criteriaName: 'Định lượng Vitamin C', value: 101, unit: 'mg', isPass: true }],
      },
    ];

    const matrix = buildBatchCriteriaMatrix(mockTccs, results);
    expect(matrix).toHaveLength(3);

    // 1. Vitamin C: kiểm 2 lần -> lần mới nhất (QUATEST 3, 101) có hiệu lực PASS + cờ isRetested
    const vitC = matrix.find((r) => r.criterionName === 'Định lượng Vitamin C')!;
    expect(vitC.status).toBe('PASS');
    expect(vitC.isRetested).toBe(true);
    expect(vitC.attempts).toHaveLength(2);
    expect(vitC.latestAttempt?.labName).toBe('QUATEST 3');
    expect(vitC.latestAttempt?.value).toBe(101);

    // 2. Độ ẩm: 4.8 / max 5 (96%) -> PASS nhưng có cảnh báo sát biên Borderline
    const moisture = matrix.find((r) => r.criterionName === 'Độ ẩm')!;
    expect(moisture.status).toBe('PASS');
    expect(moisture.isRetested).toBe(false);
    expect(moisture.borderlineMessage).toContain('96%');

    // 3. Chì (Pb): chưa có phiếu nào chấm -> MISSING
    const lead = matrix.find((r) => r.criterionName === 'Chì (Pb)')!;
    expect(lead.status).toBe('MISSING');
    expect(lead.attempts).toHaveLength(0);
  });
});
