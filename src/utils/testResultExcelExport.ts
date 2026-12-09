/**
 * testResultExcelExport.ts
 * ========================
 * Xuất báo cáo Excel 2 sheet chuẩn QC từ danh sách Phiếu Kiểm Nghiệm đang lọc:
 * - Sheet 1 (Tong_hop_PKN): 1 dòng/phiếu (Số phiếu, Sản phẩm, Số Lô, Đơn vị KN, Ngày kiểm, Kết luận, Tỷ lệ đạt, Chỉ tiêu không đạt, Ghi chú).
 * - Sheet 2 (Chi_tiet_Chi_tieu): 1 dòng/chỉ tiêu (Số phiếu, Sản phẩm, Số Lô, Đơn vị KN, Ngày kiểm, Tên chỉ tiêu, Kết quả, Đơn vị, Mức chuẩn, Đánh giá).
 * Nạp động `xlsx` qua `getXLSX()` nên không tăng dung lượng initial bundle.
 */

import { getXLSX } from './excelExporter';
import { ensureArray, formatDateStandard } from './index';
import { HydratedTestResult } from '../hooks/useDataGraph';

export interface ExportRowsPreview {
  summaryRows: Record<string, string | number>[];
  detailRows: Record<string, string | number>[];
}

export const buildTestResultExportRows = (results: HydratedTestResult[]): ExportRowsPreview => {
  const summaryRows: Record<string, string | number>[] = [];
  const detailRows: Record<string, string | number>[] = [];

  ensureArray(results).forEach((res, idx) => {
    const entries =
      ensureArray(res.results).length > 0 ? ensureArray(res.results) : ensureArray(res.criteria);
    const passCount = entries.filter(
      (e) => e?.isPass === true || e?.isExempted || e?.alternateState === 'EXEMPTED'
    ).length;
    const failedNames = entries
      .filter((e) => e?.isPass === false && !e?.isExempted && e?.alternateState !== 'EXEMPTED')
      .map((e) => e.criteriaName)
      .filter(Boolean);

    const reportNo = res.reportNo || res.id;
    const productName = res.product?.name || '';
    const batchNo = res.batch?.batchNo || res.batchNo || res.batchId || '';
    const labName = res.labName || 'Nội bộ';
    const testDate = res.testDate ? formatDateStandard(res.testDate) : '';
    const statusLabel =
      res.overallStatus === 'PASS'
        ? 'ĐẠT'
        : res.overallStatus === 'FAIL'
          ? 'KHÔNG ĐẠT'
          : res.overallStatus === 'PENDING'
            ? 'CHỜ KẾT QUẢ'
            : 'CHƯA RÕ';

    summaryRows.push({
      STT: idx + 1,
      'Số phiếu': reportNo,
      'Sản phẩm': productName,
      'Số Lô': batchNo,
      'Đơn vị kiểm nghiệm': labName,
      'Ngày kiểm nghiệm': testDate,
      'Kết luận': statusLabel,
      'Chỉ tiêu Đạt / Tổng': `${passCount}/${entries.length}`,
      'Chỉ tiêu Không đạt': failedNames.join('; '),
      'Ghi chú': res.notes || '',
    });

    entries.forEach((entry) => {
      if (!entry || !entry.criteriaName) return;
      const evalText =
        entry.isExempted || entry.alternateState === 'EXEMPTED'
          ? 'MIỄN KIỂM'
          : entry.isPass === true
            ? 'ĐẠT'
            : entry.isPass === false
              ? 'KHÔNG ĐẠT'
              : 'CHƯA ĐÁNH GIÁ';

      detailRows.push({
        'Số phiếu': reportNo,
        'Sản phẩm': productName,
        'Số Lô': batchNo,
        'Đơn vị kiểm nghiệm': labName,
        'Ngày kiểm nghiệm': testDate,
        'Chỉ tiêu': entry.criteriaName,
        'Kết quả': entry.value ?? '',
        'Đơn vị': entry.unit || '',
        'Mức tiêu chuẩn': entry.limit || '',
        'Đánh giá': evalText,
      });
    });
  });

  return { summaryRows, detailRows };
};

export const exportTestResultsToExcel = async (
  results: HydratedTestResult[],
  filePrefix: string = 'Bao_cao_Kiem_nghiem'
): Promise<number> => {
  const { summaryRows, detailRows } = buildTestResultExportRows(results);
  const XLSX = await getXLSX();

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length > 0 ? summaryRows : [{ 'Thông báo': 'Không có dữ liệu' }]
  );
  wsSummary['!cols'] = [
    { wch: 6 },
    { wch: 18 },
    { wch: 30 },
    { wch: 16 },
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 32 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Tong_hop_PKN');

  const wsDetail = XLSX.utils.json_to_sheet(
    detailRows.length > 0 ? detailRows : [{ 'Thông báo': 'Không có chi tiết chỉ tiêu' }]
  );
  wsDetail['!cols'] = [
    { wch: 18 },
    { wch: 28 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 },
    { wch: 30 },
    { wch: 16 },
    { wch: 12 },
    { wch: 20 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi_tiet_Chi_tieu');

  const today = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `${filePrefix}_${today}.xlsx`);
  return summaryRows.length;
};
