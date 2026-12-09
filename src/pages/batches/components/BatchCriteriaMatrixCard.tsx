import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  PlusCircleIcon,
  PrinterIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from '@heroicons/react/24/outline';
import { Criterion, TCCS, TestResult, TestResultEntry } from '../../../types';
import { ensureArray, formatDateStandard, parseNumberFromText } from '../../../utils';
import { detectBorderlineWarning } from '../../../utils/unitConverter';
import { normalizeCriterionPassStatus } from '../../../domain/test-result/testResultStatusResolver';

export interface BatchCriterionAttempt {
  testResultId: string;
  reportNo?: string;
  labName: string;
  testDate: string;
  value: string | number;
  unit?: string;
  status: 'PASS' | 'FAIL' | 'EXEMPTED' | 'PENDING';
}

export interface BatchCriterionMatrixRow {
  criterionName: string;
  category: 'MAIN' | 'SAFETY';
  specLimit: string;
  unit: string;
  status: 'PASS' | 'FAIL' | 'EXEMPTED' | 'MISSING';
  latestAttempt?: BatchCriterionAttempt;
  attempts: BatchCriterionAttempt[];
  isRetested: boolean;
  borderlineMessage?: string;
}

const formatCriterionSpec = (c: Criterion): string => {
  if (c.expectedText && String(c.expectedText).trim()) return String(c.expectedText).trim();
  if (c.min != null && c.max != null) return `${c.min} ~ ${c.max}`;
  if (c.min != null) return `≥ ${c.min}`;
  if (c.max != null) return `≤ ${c.max}`;
  return '—';
};

const normalizeCriteriaKey = (name?: string): string =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * Xây dựng ma trận đối chiếu 100% chỉ tiêu TCCS với toàn bộ PKN của 1 Lô (hỗ trợ đa phiếu & Retest).
 */
export const buildBatchCriteriaMatrix = (
  tccs: TCCS | null | undefined,
  testResults: TestResult[]
): BatchCriterionMatrixRow[] => {
  if (!tccs) return [];

  const allSpecs: Array<{ criterion: Criterion; category: 'MAIN' | 'SAFETY' }> = [
    ...ensureArray(tccs.mainQualityCriteria)
      .filter((c) => c && c.name && c.name.trim() !== '')
      .map((criterion) => ({ criterion, category: 'MAIN' as const })),
    ...ensureArray(tccs.safetyCriteria)
      .filter((c) => c && c.name && c.name.trim() !== '')
      .map((criterion) => ({ criterion, category: 'SAFETY' as const })),
  ];

  // Sắp xếp phiếu mới nhất lên đầu để attempts[0] luôn là kết quả hiệu lực mới nhất
  const sortedResults = [...ensureArray(testResults)].sort((a, b) => {
    const dB = String(b?.testDate || b?.createdAt || '');
    const dA = String(a?.testDate || a?.createdAt || '');
    return dB.localeCompare(dA);
  });

  // Gom toàn bộ attempts theo tên chỉ tiêu chuẩn hóa
  const attemptsMap = new Map<string, BatchCriterionAttempt[]>();
  for (const tr of sortedResults) {
    if (!tr || tr.isDeleted || tr.deleted) continue;
    const entries: TestResultEntry[] =
      ensureArray(tr.results).length > 0 ? ensureArray(tr.results) : ensureArray(tr.criteria);

    for (const entry of entries) {
      if (!entry || !entry.criteriaName) continue;
      const key = normalizeCriteriaKey(entry.criteriaName);
      const isExempt = Boolean(entry.isExempted || entry.alternateState === 'EXEMPTED');
      const norm = normalizeCriterionPassStatus(entry.isPass);
      const status: BatchCriterionAttempt['status'] = isExempt
        ? 'EXEMPTED'
        : norm === true
          ? 'PASS'
          : norm === false
            ? 'FAIL'
            : 'PENDING';

      const attempt: BatchCriterionAttempt = {
        testResultId: tr.id,
        reportNo: tr.reportNo,
        labName: tr.labName || 'Nội bộ',
        testDate: tr.testDate || '',
        value: entry.value,
        unit: entry.unit,
        status,
      };

      const existing = attemptsMap.get(key) || [];
      existing.push(attempt);
      attemptsMap.set(key, existing);
    }
  }

  return allSpecs.map(({ criterion, category }) => {
    const key = normalizeCriteriaKey(criterion.name);
    const attempts = attemptsMap.get(key) || [];
    const latest = attempts[0];

    let status: BatchCriterionMatrixRow['status'] = 'MISSING';
    if (latest) {
      status =
        latest.status === 'EXEMPTED'
          ? 'EXEMPTED'
          : latest.status === 'PASS'
            ? 'PASS'
            : latest.status === 'FAIL'
              ? 'FAIL'
              : 'MISSING';
    }

    let borderlineMessage: string | undefined;
    if (status === 'PASS' && latest) {
      const numVal = parseNumberFromText(String(latest.value ?? ''));
      const minNum = criterion.min != null ? parseNumberFromText(String(criterion.min)) : undefined;
      const maxNum = criterion.max != null ? parseNumberFromText(String(criterion.max)) : undefined;
      const check = detectBorderlineWarning(
        numVal,
        minNum !== undefined && !isNaN(minNum) ? minNum : undefined,
        maxNum !== undefined && !isNaN(maxNum) ? maxNum : undefined
      );
      if (check.isBorderline) {
        borderlineMessage = check.message;
      }
    }

    return {
      criterionName: criterion.name,
      category,
      specLimit: formatCriterionSpec(criterion),
      unit: criterion.unit || latest?.unit || '',
      status,
      latestAttempt: latest,
      attempts,
      isRetested: attempts.length > 1,
      borderlineMessage,
    };
  });
};

interface BatchCriteriaMatrixCardProps {
  batchId: string;
  tccs: TCCS | null | undefined;
  testResults: TestResult[];
}

export const BatchCriteriaMatrixCard: React.FC<BatchCriteriaMatrixCardProps> = ({
  batchId,
  tccs,
  testResults,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'MISSING' | 'FAIL' | 'RETEST'>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const rows = useMemo(() => buildBatchCriteriaMatrix(tccs, testResults), [tccs, testResults]);

  const counts = useMemo(
    () => ({
      total: rows.length,
      pass: rows.filter((r) => r.status === 'PASS' || r.status === 'EXEMPTED').length,
      fail: rows.filter((r) => r.status === 'FAIL').length,
      missing: rows.filter((r) => r.status === 'MISSING').length,
      retest: rows.filter((r) => r.isRetested).length,
    }),
    [rows]
  );

  const filteredRows = useMemo(() => {
    if (filter === 'MISSING') return rows.filter((r) => r.status === 'MISSING');
    if (filter === 'FAIL') return rows.filter((r) => r.status === 'FAIL');
    if (filter === 'RETEST') return rows.filter((r) => r.isRetested);
    return rows;
  }, [rows, filter]);

  if (!tccs || rows.length === 0) return null;

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-2xs overflow-hidden">
      <div className="px-5 py-3.5 bg-surface-2/40 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsCollapsed((v) => !v)}
          className="flex items-center gap-2 text-left cursor-pointer"
        >
          <h3 className="text-sm font-bold text-ink">
            Ma trận Chỉ tiêu Lô ({counts.pass}/{counts.total} đạt)
          </h3>
          {counts.missing > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
              Thiếu {counts.missing}
            </span>
          )}
          {counts.retest > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
              Kiểm lại: {counts.retest}
            </span>
          )}
          {isCollapsed ? (
            <ChevronDownIcon className="w-4 h-4 text-ink-muted" />
          ) : (
            <ChevronUpIcon className="w-4 h-4 text-ink-muted" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/test-results/new?batchId=${encodeURIComponent(batchId)}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
          >
            <PlusCircleIcon className="w-3.5 h-3.5" />
            Nhập bổ sung PKN
          </Link>
          <Link
            to={`/test-results/coa/${encodeURIComponent(batchId)}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-2 text-ink text-xs font-semibold transition-colors"
          >
            <PrinterIcon className="w-3.5 h-3.5" />
            CoA tổng hợp
          </Link>
        </div>
      </div>

      {!isCollapsed && (
        <>
          <div className="px-5 py-2.5 border-b border-border flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ['ALL', `Tất cả (${counts.total})`],
                ['MISSING', `Chưa kiểm (${counts.missing})`],
                ['FAIL', `Không đạt (${counts.fail})`],
                ['RETEST', `Kiểm lại (${counts.retest})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  filter === key
                    ? 'bg-emerald-600 text-white'
                    : 'bg-surface-2 text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-2/50 text-ink-muted uppercase text-[10px] tracking-wider border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 text-left">Chỉ tiêu</th>
                  <th className="px-3 py-2.5 text-center">Mức TCCS</th>
                  <th className="px-3 py-2.5 text-center">Kết quả hiệu lực</th>
                  <th className="px-3 py-2.5 text-left">Nguồn phiếu</th>
                  <th className="px-3 py-2.5 text-center">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-ink-muted">
                      Không có chỉ tiêu nào trong bộ lọc này.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const isExpanded = expandedKey === row.criterionName;
                    return (
                      <React.Fragment key={row.criterionName}>
                        <tr className="hover:bg-surface-2/30 transition-colors">
                          <td className="px-4 py-2.5 font-medium text-ink">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{row.criterionName}</span>
                              {row.isRetested && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedKey(isExpanded ? null : row.criterionName)
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 text-[10px] font-semibold cursor-pointer"
                                  title="Xem lịch sử các lần kiểm lại"
                                >
                                  <ArrowPathIcon className="w-3 h-3" />
                                  Retest ×{row.attempts.length}
                                </button>
                              )}
                            </div>
                            {row.borderlineMessage && (
                              <p className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                <ExclamationTriangleIcon className="w-3 h-3 shrink-0" />
                                {row.borderlineMessage}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center text-ink-muted font-mono">
                            {row.specLimit}
                            {row.unit ? ` ${row.unit}` : ''}
                          </td>
                          <td className="px-3 py-2.5 text-center font-semibold text-ink font-mono">
                            {row.latestAttempt ? (
                              <span>
                                {row.latestAttempt.value}
                                {row.latestAttempt.unit ? ` ${row.latestAttempt.unit}` : ''}
                              </span>
                            ) : (
                              <span className="text-ink-faint italic font-sans font-normal">
                                Chưa có
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-ink-muted">
                            {row.latestAttempt ? (
                              <div className="space-y-0.5">
                                <div className="font-medium text-ink truncate max-w-[180px]">
                                  {row.latestAttempt.labName}
                                </div>
                                <div className="text-[10px]">
                                  {row.latestAttempt.testDate
                                    ? formatDateStandard(row.latestAttempt.testDate)
                                    : ''}
                                  {row.latestAttempt.reportNo
                                    ? ` · ${row.latestAttempt.reportNo}`
                                    : ''}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {row.status === 'PASS' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                <CheckCircleIcon className="w-3.5 h-3.5" />
                                ĐẠT
                              </span>
                            )}
                            {row.status === 'EXEMPTED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                                MIỄN KIỂM
                              </span>
                            )}
                            {row.status === 'FAIL' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                                <XCircleIcon className="w-3.5 h-3.5" />
                                KHÔNG ĐẠT
                              </span>
                            )}
                            {row.status === 'MISSING' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                <ClockIcon className="w-3.5 h-3.5" />
                                CHƯA KIỂM
                              </span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && row.attempts.length > 1 && (
                          <tr className="bg-surface-2/30">
                            <td colSpan={5} className="px-6 py-2.5">
                              <div className="text-[11px] font-semibold text-ink-muted mb-1.5">
                                Lịch sử kiểm nghiệm ({row.attempts.length} lần, mới nhất trên cùng):
                              </div>
                              <div className="space-y-1">
                                {row.attempts.map((att, idx) => (
                                  <div
                                    key={`${att.testResultId}-${idx}`}
                                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-surface border border-border text-[11px]"
                                  >
                                    <span>
                                      <strong>#{row.attempts.length - idx}</strong> · {att.labName}{' '}
                                      ({att.testDate ? formatDateStandard(att.testDate) : '—'})
                                      {idx === 0 && (
                                        <span className="ml-1.5 text-[10px] text-emerald-600 font-semibold">
                                          [Hiệu lực]
                                        </span>
                                      )}
                                    </span>
                                    <span className="font-mono font-semibold">
                                      {att.value} {att.unit || ''} — {att.status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
