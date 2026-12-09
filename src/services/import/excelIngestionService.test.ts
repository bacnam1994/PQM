import { describe, it, expect, vi, beforeEach } from 'vitest';
import { extractDataFromExcel } from './excelIngestionService';

const mockRead = vi.fn();
const mockSheetToJson = vi.fn();

vi.mock('../../utils/excelExporter', () => ({
  getXLSX: vi.fn(async () => ({
    read: (...args: unknown[]) => mockRead(...args),
    utils: {
      sheet_to_json: (...args: unknown[]) => mockSheetToJson(...args),
    },
  })),
}));

describe('excelIngestionService security hardening', () => {
  beforeEach(() => {
    mockRead.mockReset();
    mockSheetToJson.mockReset();
  });

  it('từ chối định dạng tệp không phải .xlsx / .xls / .csv', async () => {
    const fakeExe = new File([new Uint8Array([1, 2, 3])], 'malware.exe', {
      type: 'application/octet-stream',
    });
    await expect(extractDataFromExcel(fakeExe)).rejects.toThrow('Định dạng tệp không hợp lệ');
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('từ chối tệp vượt quá giới hạn an toàn 10MB', async () => {
    const oversized = new ArrayBuffer(10 * 1024 * 1024 + 1);
    await expect(extractDataFromExcel(oversized)).rejects.toThrow('vượt quá giới hạn an toàn 10MB');
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('truyền tùy chọn parser an toàn (tắt formula/HTML/styles, giới hạn 5000 dòng) và lọc sheet __proto__/constructor/prototype', async () => {
    mockRead.mockReturnValue({
      SheetNames: ['__proto__', 'constructor', 'prototype', 'Sheet1'],
      Sheets: {
        __proto__: { fake: true },
        constructor: { fake: true },
        prototype: { fake: true },
        Sheet1: { ok: true },
      },
    });
    mockSheetToJson.mockReturnValue([
      ['Số lô:', 'L261209'],
      ['Tên sản phẩm:', 'Viên nang Vitamin C'],
      ['Chỉ tiêu', 'Kết quả', 'Đơn vị', 'Mức tiêu chuẩn'],
      ['Định lượng Vitamin C', '502', 'mg/viên', '450 - 550'],
    ]);

    const res = await extractDataFromExcel(new ArrayBuffer(64));

    expect(mockRead).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      expect.objectContaining({
        type: 'array',
        raw: false,
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
        sheetRows: 5000,
      })
    );
    // Chỉ duyệt đúng 1 sheet hợp lệ (bỏ qua 3 sheet tên nguy hiểm)
    expect(mockSheetToJson).toHaveBeenCalledTimes(1);
    expect(res.batchNo).toBe('L261209');
    expect(res.productName).toBe('Viên nang Vitamin C');
    expect(res.testResults).toHaveLength(1);
    expect(res.testResults[0].criteriaName).toBe('Định lượng Vitamin C');
    expect(res.testResults[0].value).toBe('502');
  });

  it('giới hạn tối đa 20 sheet để chống file Excel phình to gây DoS', async () => {
    const manyNames = Array.from({ length: 30 }, (_, i) => `Sheet_${i + 1}`);
    const sheets: Record<string, object> = {};
    manyNames.forEach((n) => {
      sheets[n] = {};
    });
    mockRead.mockReturnValue({ SheetNames: manyNames, Sheets: sheets });
    mockSheetToJson.mockReturnValue([]);

    await extractDataFromExcel(new ArrayBuffer(32));
    expect(mockSheetToJson).toHaveBeenCalledTimes(20);
  });
});
