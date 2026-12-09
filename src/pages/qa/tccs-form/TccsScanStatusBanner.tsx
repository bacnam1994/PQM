import React from 'react';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  SparklesIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { NormalizedTccsExtractionResult } from '../../../services/ai/tccsOcrService';
import { ProductFormula } from '../../../types';

interface TccsScanStatusBannerProps {
  isScanningTccs: boolean;
  scanProgress: { step: string; percent: number } | null;
  scanSummary: NormalizedTccsExtractionResult | null;
  selectedFormula?: ProductFormula;
  isCreatingQuickProduct: boolean;
  onQuickCreateProductAndFormula: () => void;
  onDismissSummary: () => void;
}

export const TccsScanStatusBanner: React.FC<TccsScanStatusBannerProps> = ({
  isScanningTccs,
  scanProgress,
  scanSummary,
  selectedFormula,
  isCreatingQuickProduct,
  onQuickCreateProductAndFormula,
  onDismissSummary,
}) => {
  return (
    <>
      {isScanningTccs && scanProgress && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl space-y-2 animate-pulse">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-2">
              <ArrowPathIcon className="w-4 h-4 animate-spin text-emerald-600" />
              {scanProgress.step}
            </span>
            <span className="font-mono">{scanProgress.percent}%</span>
          </div>
          <div className="w-full h-1.5 bg-emerald-500/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
              style={{ width: `${scanProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {scanSummary && !isScanningTccs && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                Đã nạp dữ liệu từ bản cứng TCCS ({scanSummary.pageCount} trang)
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                {scanSummary.code && (
                  <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                    Mã TCCS: <strong>{scanSummary.code}</strong>
                  </span>
                )}
                {scanSummary.productName && (
                  <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                    Sản phẩm trên bản cứng: <strong>{scanSummary.productName}</strong>
                    {scanSummary.matchedProduct ? (
                      <span className="ml-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        (✓ Đã khớp mã {scanSummary.matchedProduct.code})
                      </span>
                    ) : (
                      <span className="ml-1 text-amber-600 dark:text-amber-400 font-semibold">
                        (⚠ Chưa có trong Danh mục SP)
                      </span>
                    )}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                  Liên kết Công thức:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {scanSummary.linkedFormulaCount} chỉ tiêu
                  </strong>
                  {scanSummary.extractedFormulaIngredients.length > 0 && (
                    <span className="text-ink-muted">
                      {' '}
                      ({scanSummary.extractedFormulaIngredients.length} hoạt chất từ TCCS)
                    </span>
                  )}
                </span>
                <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                  Chất lượng chính: <strong>{scanSummary.mainCriteria.length}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                  Vi sinh: <strong>{scanSummary.microbiologicalCriteria.length}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                  Kim loại nặng: <strong>{scanSummary.heavyMetalCriteria.length}</strong>
                </span>
                {scanSummary.mycotoxinCriteria.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                    Độc tố vi nấm: <strong>{scanSummary.mycotoxinCriteria.length}</strong>
                  </span>
                )}
                {scanSummary.alternateRules.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-surface/80 border border-emerald-500/20 text-ink">
                    Quy tắc thay thế: <strong>{scanSummary.alternateRules.length}</strong>
                  </span>
                )}
              </div>

              {(!scanSummary.matchedProduct ||
                (!selectedFormula && scanSummary.extractedFormulaIngredients.length > 0)) && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isCreatingQuickProduct}
                    onClick={onQuickCreateProductAndFormula}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isCreatingQuickProduct ? (
                      <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <SparklesIcon className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {!scanSummary.matchedProduct
                        ? `⚡ Tạo nhanh Sản phẩm & Công thức "${scanSummary.productName || 'Mới'}" và liên kết ngay`
                        : `⚡ Lưu ${scanSummary.extractedFormulaIngredients.length} thành phần từ TCCS vào Công thức sản phẩm & liên kết`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissSummary}
            className="p-1 text-ink-muted hover:text-ink rounded-lg"
            title="Đóng thông báo"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
};
