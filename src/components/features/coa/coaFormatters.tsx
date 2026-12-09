import React from 'react';
import { parseNumberFromText, getActiveLocale } from '../../../utils';
import { detectLabOrganization } from '../../../services/ai/externalLabTemplates';
import { matchLaboratory } from '../../../services/laboratoryService';

export interface ExternalLabInfo {
  parentOrg: string;
  name: string;
  subName: string;
  address: string;
  reportTitle: string;
  reportSubTitle: string;
  location: string;
  signerTitle: string;
  signerSubTitle: string;
  defaultMethod: string;
}

// Đưa mảng hằng số ra ngoài component để tránh khởi tạo lại ở mỗi dòng render
export const ND_KEYWORDS = [
  'ND',
  'NOT DETECTED',
  'KHÔNG PHÁT HIỆN',
  'K.P.H',
  'KPH',
  'ÂM TÍNH',
  'NEGATIVE',
  'KHÔNG CÓ',
  'KHÔNG ĐƯỢC CÓ',
];

// Helper: Format số sang dạng mũ (VD: 1000 -> 10³)
export const formatScientific = (value: string | number, limitText?: string) => {
  if (value === null || value === undefined) return '';
  const stringValue = String(value).trim();

  // Tách các toán tử (<, >, ≤, ≥, ~) ra khỏi giá trị số để bảo toàn khi hiển thị
  const match = stringValue.match(/^([<≤>≥~=]+)?\s*(.+)$/);
  const prefix = match && match[1] ? match[1] + ' ' : '';
  const coreValue = match ? match[2] : stringValue;

  let num = Number(coreValue);
  const isSciFormat =
    /[eE][+-]?\d+/.test(coreValue) ||
    coreValue.includes('^') ||
    /\d+\s*[xX]\s*10/i.test(coreValue) ||
    /10\s+\d+/.test(coreValue);

  // Nếu không phải số hợp lệ (chuỗi chữ) thì parse, nếu vẫn lỗi thì trả về chuỗi gốc
  if (isNaN(num) || isSciFormat) {
    num = parseNumberFromText(coreValue);

    if (num === 0 && !/^0([.,]0+)?$/.test(coreValue)) return stringValue;
  }

  if (isNaN(num)) return stringValue;

  if (isSciFormat || Math.abs(num) >= 10000 || (Math.abs(num) > 0 && Math.abs(num) <= 0.00001)) {
    const exponent = Math.floor(Math.log10(Math.abs(num)));
    const mantissa = num / Math.pow(10, exponent);
    const roundedMantissa = Math.round((mantissa + Number.EPSILON) * 100000) / 100000;

    return (
      <span className="whitespace-nowrap">
        {prefix.trim()}
        {prefix ? ' ' : ''}
        {roundedMantissa !== 1 && <>{roundedMantissa} × </>}
        10<sup>{exponent}</sup>
      </span>
    );
  }

  // Đồng bộ số chữ số thập phân theo yêu cầu của TCCS
  let fractionDigits: number | undefined = undefined;
  if (limitText) {
    const decimalMatches = String(limitText).match(/\d+[.,]\d+/g);
    if (decimalMatches) {
      let maxDecimals = 0;
      decimalMatches.forEach((m) => {
        const decimals = m.split(/[.,]/)[1]?.length || 0;
        if (decimals > maxDecimals) maxDecimals = decimals;
      });
      fractionDigits = maxDecimals;
    }
  }

  const formatOptions: Intl.NumberFormatOptions = { maximumFractionDigits: 10 };
  if (fractionDigits !== undefined) {
    formatOptions.minimumFractionDigits = fractionDigits;
    formatOptions.maximumFractionDigits = fractionDigits;
  }

  const locale = getActiveLocale();
  return `${prefix.trim()}${prefix ? ' ' : ''}${num.toLocaleString(locale, formatOptions)}`;
};

export const resolveIsInternalLab = (labId?: string, labName?: string): boolean => {
  if (labId === 'lab_internal') return true;
  const lab = (labName || '').trim().toLowerCase();
  if (!lab) return true;
  if (
    lab.includes('nội bộ') ||
    lab.includes('v-biotech') ||
    lab.includes('nam việt') ||
    lab.includes('phòng qc') ||
    lab.includes('phòng qa') ||
    lab === 'qc' ||
    lab === 'qa/qc' ||
    lab === 'pqm'
  ) {
    return true;
  }
  const matched = matchLaboratory(labName || '');
  if (matched && matched.lab.type === 'INTERNAL') return true;
  if (matched && matched.lab.type === 'EXTERNAL') return false;
  return false;
};

export const resolveExternalLabInfo = (labName?: string): ExternalLabInfo => {
  const labKey = detectLabOrganization(labName || '');
  const rawName = (labName || '').trim();

  switch (labKey) {
    case 'QUATEST3':
      return {
        parentOrg: 'BỘ KHOA HỌC VÀ CÔNG NGHỆ - TỔNG CỤC TIÊU CHUẨN ĐO LƯỜNG CHẤT LƯỢNG',
        name: 'TRUNG TÂM KỸ THUẬT TIÊU CHUẨN ĐO LƯỜNG CHẤT LƯỢNG 3',
        subName: 'QUALITY ASSURANCE AND TESTING CENTER 3 (QUATEST 3)',
        address: '49 Pasteur, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh | ĐT: (028) 3829 4274',
        reportTitle: 'PHIẾU KẾT QUẢ THỬ NGHIỆM',
        reportSubTitle: 'TEST REPORT',
        location: 'TP. Hồ Chí Minh',
        signerTitle: 'TRƯỞNG PHÒNG THỬ NGHIỆM',
        signerSubTitle: 'HEAD OF TESTING LABORATORY',
        defaultMethod: 'TCVN / AOAC / SMEWW',
      };
    case 'CASE':
      return {
        parentOrg: 'SỞ KHOA HỌC VÀ CÔNG NGHỆ THÀNH PHỐ HỒ CHÍ MINH',
        name: 'TRUNG TÂM DỊCH VỤ PHÂN TÍCH THÍ NGHIỆM TP.HCM',
        subName: 'CENTER OF ANALYTICAL SERVICES AND EXPERIMENTATION (CASE)',
        address: '02 Nguyễn Văn Thủ, Phường Đa Kao, Quận 1, TP. Hồ Chí Minh | ĐT: (028) 3911 7211',
        reportTitle: 'PHIẾU KẾT QUẢ PHÂN TÍCH',
        reportSubTitle: 'TEST REPORT',
        location: 'TP. Hồ Chí Minh',
        signerTitle: 'GIÁM ĐỐC / TRƯỞNG PHÒNG PHÂN TÍCH',
        signerSubTitle: 'DIRECTOR / HEAD OF LABORATORY',
        defaultMethod: 'CASE-SOP / AOAC / TCVN',
      };
    case 'PASTEUR':
      return {
        parentOrg: 'BỘ Y TẾ',
        name: 'VIỆN PASTEUR THÀNH PHỐ HỒ CHÍ MINH',
        subName: 'PASTEUR INSTITUTE IN HO CHI MINH CITY',
        address: '167 Pasteur, Phường Võ Thị Sáu, Quận 3, TP. Hồ Chí Minh | ĐT: (028) 3823 0352',
        reportTitle: 'PHIẾU KẾT QUẢ XÉT NGHIỆM',
        reportSubTitle: 'TEST REPORT',
        location: 'TP. Hồ Chí Minh',
        signerTitle: 'TRƯỞNG KHOA XÉT NGHIỆM',
        signerSubTitle: 'HEAD OF LABORATORY',
        defaultMethod: 'ISO / DĐVN / TCVN',
      };
    case 'NIFC':
      return {
        parentOrg: 'BỘ Y TẾ',
        name: 'VIỆN KIỂM NGHIỆM AN TOÀN VỆ SINH THỰC PHẨM QUỐC GIA',
        subName: 'NATIONAL INSTITUTE FOR FOOD CONTROL (NIFC)',
        address: '65 Phạm Thận Duật, Phường Mai Dịch, Quận Cầu Giấy, Hà Nội | ĐT: (024) 3933 5735',
        reportTitle: 'PHIẾU KẾT QUẢ KIỂM NGHIỆM',
        reportSubTitle: 'TEST REPORT',
        location: 'Hà Nội',
        signerTitle: 'VIỆN TRƯỞNG / TRƯỞNG PHÒNG THỬ NGHIỆM',
        signerSubTitle: 'DIRECTOR / HEAD OF TESTING LAB',
        defaultMethod: 'ISO / TCVN / AOAC',
      };
    case 'EUROFINS':
      return {
        parentOrg: 'EUROFINS SCIENTIFIC',
        name: 'CÔNG TY TNHH EUROFINS SẮC KÝ HẢI ĐĂNG',
        subName: 'EUROFINS SAC KY HAI DANG CO., LTD',
        address: 'Lô E2b-3, Đường D6, Khu Công nghệ cao, TP. Thủ Đức, TP. Hồ Chí Minh',
        reportTitle: 'PHIẾU KẾT QUẢ THỬ NGHIỆM',
        reportSubTitle: 'CERTIFICATE OF ANALYSIS',
        location: 'TP. Hồ Chí Minh',
        signerTitle: 'TRƯỞNG PHÒNG THÍ NGHIỆM',
        signerSubTitle: 'LABORATORY MANAGER',
        defaultMethod: 'AOAC / ISO / CEN',
      };
    default:
      return {
        parentOrg: 'ĐƠN VỊ THỬ NGHIỆM NGOẠI KIỂM',
        name: rawName || 'TRUNG TÂM KIỂM NGHIỆM ĐỘC LẬP',
        subName: 'ACCREDITED TESTING LABORATORY',
        address: 'Phòng thử nghiệm được công nhận / Hợp đồng dịch vụ phân tích',
        reportTitle: 'PHIẾU KẾT QUẢ THỬ NGHIỆM',
        reportSubTitle: 'TEST REPORT',
        location: 'Việt Nam',
        signerTitle: 'TRƯỞNG PHÒNG THÍ NGHIỆM',
        signerSubTitle: 'HEAD OF LABORATORY',
        defaultMethod: 'TCVN / AOAC / DĐVN',
      };
  }
};

export const COA_PRINT_STYLES = `
        @media print {
          /* Thiết lập khổ giấy A4 với lề chuẩn */
          @page { 
            size: A4 portrait; 
            margin: 15mm 15mm 20mm 15mm; 
          }
          body { 
            -webkit-print-color-adjust: exact; 
            print-color-adjust: exact; 
          }
          
          /* Container in: KHÔNG dùng position relative/absolute — để trang tự chảy */
          #coa-report-container { 
            position: static !important;
            width: 100% !important; 
            max-width: none !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }

          /* Khống chế ngắt trang tốt hơn */
          table { 
            page-break-inside: auto; 
            width: 100% !important;
          }
          tr { 
            page-break-inside: avoid; 
            break-inside: avoid; 
            page-break-after: auto; 
          }
          thead { 
            display: table-header-group; 
          }
          tfoot {
            display: table-footer-group;
          }
          
          .break-inside-avoid { 
            page-break-inside: avoid; 
            break-inside: avoid; 
          }

          /* Ẩn các outer wrappers của CoAReportPage khi in */
          .coa-page-toolbar {
            display: none !important;
          }
        }
      `;
