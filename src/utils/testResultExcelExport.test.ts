import { describe, it, expect } from 'vitest';
import { buildTestResultExportRows } from './testResultExcelExport';
import { HydratedTestResult } from '../hooks/useDataGraph';

describe('testResultExcelExport — Báo cáo Excel kiểm nghiệm 2 sheet (Nhóm 4)', () => {
  it('tạo đúng dữ liệu 2 sheet (Tong_hop_PKN & Chi_tiet_Chi_tieu) từ danh sách PKN đang lọc', () => {
    const sample: HydratedTestResult[] = [
      {
        id: 'tr_01',
        reportNo: 'PKN-2026-001',
        batchId: 'b_01',
        labName: 'QUATEST 3',
        testDate: '2026-12-01',
        overallStatus: 'FAIL',
        notes: 'Kiểm định kỳ',
        createdAt: '2026-12-01T00:00:00Z',
        product: { id: 'p_01', name: 'Viên nang Vitamin C', code: 'SP01' } as any,
        batch: { id: 'b_01', batchNo: 'L261201', productId: 'p_01' } as any,
        results: [
          {
            criteriaName: 'Định lượng Vitamin C',
            value: 502,
            unit: 'mg/viên',
            limit: '450 - 550',
            isPass: true,
          },
          {
            criteriaName: 'Chì (Pb)',
            value: 4.2,
            unit: 'mg/kg',
            limit: '≤ 3',
            isPass: false,
          },
          {
            criteriaName: 'Arsen vô cơ',
            value: 'Miễn kiểm',
            unit: 'mg/kg',
            isPass: true,
            isExempted: true,
          },
        ],
      },
    ];

    const { summaryRows, detailRows } = buildTestResultExportRows(sample);

    expect(summaryRows).toHaveLength(1);
    expect(summaryRows[0]['Số phiếu']).toBe('PKN-2026-001');
    expect(summaryRows[0]['Sản phẩm']).toBe('Viên nang Vitamin C');
    expect(summaryRows[0]['Số Lô']).toBe('L261201');
    expect(summaryRows[0]['Kết luận']).toBe('KHÔNG ĐẠT');
    expect(summaryRows[0]['Chỉ tiêu Đạt / Tổng']).toBe('2/3');
    expect(summaryRows[0]['Chỉ tiêu Không đạt']).toBe('Chì (Pb)');

    expect(detailRows).toHaveLength(3);
    expect(detailRows[0]['Đánh giá']).toBe('ĐẠT');
    expect(detailRows[1]['Đánh giá']).toBe('KHÔNG ĐẠT');
    expect(detailRows[2]['Đánh giá']).toBe('MIỄN KIỂM');
  });
});
