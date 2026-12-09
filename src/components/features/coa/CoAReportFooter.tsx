import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Batch, EvaluationSnapshot, Product, TestResult, TestResultEntry } from '../../../types';
import { formatDateStandard } from '../../../utils';
import { ExternalLabInfo } from './coaFormatters';

interface CoAReportFooterProps {
  res: TestResult;
  batch: Batch | undefined;
  product: Product | undefined;
  isInternalLab: boolean;
  externalLabInfo: ExternalLabInfo;
  deduplicatedResults: TestResultEntry[];
  isOfficialSnapshot: boolean;
  snapshot: EvaluationSnapshot | undefined;
  conclusionLabel: string;
  signDate: { day: string; month: string; year: string | number };
}

export const CoAReportFooter: React.FC<CoAReportFooterProps> = ({
  res,
  batch,
  product,
  isInternalLab,
  externalLabInfo,
  deduplicatedResults,
  isOfficialSnapshot,
  snapshot,
  conclusionLabel,
  signDate,
}) => {
  return (
    <>
      {/* Chú thích chân bảng */}
      {isInternalLab ? (
        (deduplicatedResults.some((r) => r.isExempted || r.alternateState === 'EXEMPTED') ||
          (res.evaluationSnapshot?.footnotes && res.evaluationSnapshot.footnotes.length > 0)) && (
          <div className="mt-2 text-[11px] text-slate-600 italic space-y-0.5 border-t border-slate-300 pt-1.5 print:mt-1">
            <p>
              (*) Miễn kiểm tra theo quy định của Tiêu chuẩn cơ sở khi chỉ tiêu chính tương ứng đã
              đạt yêu cầu.
            </p>
            {deduplicatedResults
              .filter((r) => r.alternateNote && String(r.alternateNote).trim() !== '')
              .map((r, idx) => (
                <p key={`alt-note-${idx}`}>
                  - {r.criteriaName}: {r.alternateNote}
                </p>
              ))}
            {res.evaluationSnapshot?.footnotes?.map((fn, idx) => (
              <p key={idx}>{fn}</p>
            ))}
          </div>
        )
      ) : (
        <div className="mt-2 text-[11px] text-slate-600 italic space-y-0.5 border-t border-slate-300 pt-1.5 print:mt-1">
          <p>
            1. Các kết quả thử nghiệm ghi trong phiếu này chỉ có giá trị đối với mẫu thử do khách
            hàng gửi đến phòng thí nghiệm.
          </p>
          <p>
            2. Không được trích sao một phần phiếu kết quả thử nghiệm này nếu không có sự đồng ý
            bằng văn bản của phòng kiểm nghiệm.
          </p>
          <p>
            3. KPH (ND): Không phát hiện / Not Detected (dưới ngưỡng định lượng LOQ hoặc ngưỡng phát
            hiện LOD của phương pháp thử).
          </p>
          {res.evaluationSnapshot?.footnotes?.map((fn, idx) => (
            <p key={idx}>{fn}</p>
          ))}
        </div>
      )}

      {/* Khối Kết luận Chất lượng */}
      <div className="mt-6 mb-6 text-[13px] text-slate-900 leading-relaxed break-inside-avoid">
        <span className="font-bold underline uppercase">
          {isInternalLab ? 'KẾT LUẬN:' : 'KẾT LUẬN / CONCLUSION:'}
        </span>{' '}
        {isOfficialSnapshot && snapshot ? (
          <span
            className={
              snapshot.overallStatus === 'PASS'
                ? 'font-bold text-slate-950'
                : 'font-bold text-red-700'
            }
          >
            {snapshot.overallStatus === 'PASS'
              ? isInternalLab
                ? `Mẫu thử ${product?.name || ''} lô ${batch?.batchNo || ''} đạt yêu cầu chất lượng theo TCCS.`
                : `Các chỉ tiêu kiểm nghiệm trên mẫu thử đạt yêu cầu theo quy chuẩn kỹ thuật.`
              : isInternalLab
                ? `Mẫu thử ${product?.name || ''} lô ${batch?.batchNo || ''} không đạt yêu cầu chất lượng theo TCCS.`
                : `Mẫu thử không đạt ở một số chỉ tiêu kiểm nghiệm.`}
          </span>
        ) : (
          <span className="font-bold text-amber-700">
            {conclusionLabel === 'ĐẠT'
              ? isInternalLab
                ? `Bản dự thảo: Mẫu thử ${product?.name || ''} lô ${batch?.batchNo || ''} đạt yêu cầu chất lượng theo TCCS (chưa thẩm định chính thức).`
                : `Các chỉ tiêu đã thử nghiệm phù hợp quy chuẩn kỹ thuật.`
              : `Bản dự thảo: Mẫu thử không đạt yêu cầu chất lượng.`}
          </span>
        )}
      </div>

      {/* Khối Chữ ký: Phân biệt rõ ràng giữa Nội bộ và Ngoại kiểm */}
      {isInternalLab ? (
        <div className="flex justify-end mt-4 mb-6 break-inside-avoid">
          <div className="w-80 text-center text-slate-900">
            <p className="italic text-[12px] text-slate-700 mb-1">
              Khánh Hòa, ngày {signDate.day} tháng {signDate.month} năm {signDate.year}
            </p>
            <p className="font-bold text-[12px] uppercase tracking-wide text-slate-800">
              TL. GIÁM ĐỐC
            </p>
            <p className="font-black text-[13px] uppercase tracking-wide text-slate-950 mb-1">
              TRƯỞNG PHÒNG QC
            </p>
            <div className="h-28 flex items-center justify-center" />
          </div>
        </div>
      ) : (
        <div className="flex justify-between items-start mt-6 mb-6 break-inside-avoid">
          <div className="w-72 text-center text-slate-900">
            <p className="font-bold text-[12px] uppercase tracking-wide text-slate-800">
              NGƯỜI THỬ NGHIỆM
            </p>
            <p className="text-[10px] font-medium text-slate-600 uppercase italic mb-1">
              TESTED BY / ANALYST
            </p>
            <div className="h-28 flex items-end justify-center">
              <span className="text-[11px] italic text-slate-400">(Ký, ghi rõ họ tên)</span>
            </div>
          </div>

          <div className="w-80 text-center text-slate-900">
            <p className="italic text-[12px] text-slate-700 mb-1">
              {externalLabInfo.location}, ngày {signDate.day} tháng {signDate.month} năm{' '}
              {signDate.year}
            </p>
            <p className="font-bold text-[12px] uppercase tracking-wide text-slate-800">
              {externalLabInfo.signerTitle}
            </p>
            <p className="text-[10px] font-medium text-slate-600 uppercase italic mb-1">
              {externalLabInfo.signerSubTitle}
            </p>
            <div className="h-28 flex items-end justify-center">
              <span className="text-[11px] italic text-slate-400">
                (Ký tên và đóng dấu / Signature & Stamp)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Chân trang Biểu mẫu */}
      {isInternalLab ? (
        <div className="mt-8 pt-3 border-t-2 border-slate-900 flex justify-between items-center text-[11px] text-slate-800 break-inside-avoid print:mt-4 print:pt-2">
          <div>
            <span className="font-bold">Mã số:</span> HS-BM-03-QC-6-04
          </div>
          <div>
            <span className="font-bold">Lần ban hành:</span> 02
            <span className="mx-3">|</span>
            <span className="font-bold">Ngày ban hành:</span> 03/01/2022
          </div>
          <div>
            <span className="font-bold">Trang:</span> 1/1
          </div>
        </div>
      ) : (
        <div className="mt-8 pt-3 border-t-2 border-slate-900 flex justify-between items-center text-[11px] text-slate-800 break-inside-avoid print:mt-4 print:pt-2">
          <div>
            <span className="font-bold">Đơn vị thử nghiệm:</span> {externalLabInfo.name}
          </div>
          <div>
            <span className="font-bold">Trang / Page:</span> 1/1
          </div>
        </div>
      )}

      {/* Chân trang ALCOA+ SHA-256 Hash niêm phong */}
      {isOfficialSnapshot && snapshot?.evaluationHash && (
        <div className="mt-1.5 pt-1 border-t border-slate-300 flex flex-wrap justify-between items-center text-[9px] text-slate-500 font-mono break-inside-avoid">
          <span>
            Mã bảo mật ALCOA+ SHA-256:{' '}
            <span className="font-bold text-slate-800">{snapshot.evaluationHash}</span>
          </span>
          <span>
            Niêm phong:{' '}
            {snapshot.timestamp
              ? formatDateStandard(snapshot.timestamp)
              : formatDateStandard(res.testDate)}
          </span>
        </div>
      )}

      {/* Tài liệu đính kèm (Attachments) */}
      {res.attachments && res.attachments.length > 0 && (
        <div className="mt-8 border-t-2 border-slate-800 pt-4 break-inside-avoid print:mt-6">
          <h4 className="text-sm font-black uppercase tracking-widest text-slate-800 mb-3">
            Tài liệu đính kèm / <span className="italic font-bold normal-case">Attachments</span>
          </h4>
          <div className="grid grid-cols-2 gap-4">
            {res.attachments.map((att, idx) => (
              <div
                key={idx}
                className="flex items-center gap-4 bg-slate-50 border border-slate-250 p-3 rounded-xl print:bg-white print:p-2 print:border-slate-300"
              >
                <div className="shrink-0 p-1 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center">
                  <QRCodeSVG value={att.url} size={44} level="M" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold text-slate-800 truncate" title={att.name}>
                    {att.name}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Nguồn: {att.source === 'google_drive' ? 'Google Drive' : 'Hệ thống'}
                  </p>
                  <a
                    href={att.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] text-indigo-650 hover:underline truncate block font-bold mt-0.5 print:hidden"
                  >
                    Xem tài liệu gốc →
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
