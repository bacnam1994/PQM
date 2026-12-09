import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BugAntIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from '@heroicons/react/24/outline';
import {
  fetchRecentClientErrors,
  ClientErrorRecord,
  ClientErrorSource,
} from '../../services/monitoring/clientErrorService';
import { useAppStore } from '../../store/useAppStore';

const SOURCE_BADGES: Record<ClientErrorSource, { label: string; className: string }> = {
  ERROR_BOUNDARY: {
    label: 'ErrorBoundary',
    className:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
  },
  WINDOW_ERROR: {
    label: 'Window Error',
    className:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  UNHANDLED_REJECTION: {
    label: 'Promise Rejection',
    className:
      'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  },
  MANUAL: {
    label: 'Manual',
    className: 'bg-surface-2 text-ink-muted border-border',
  },
};

export const ClientErrorMonitorPanel: React.FC = () => {
  const isAdmin = useAppStore((s) => s.isAdmin || s.role === 'ADMIN');
  const [records, setRecords] = useState<ClientErrorRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'ALL' | ClientErrorSource>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const loadErrors = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchRecentClientErrors(50);
      setRecords(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin && isOpen) {
      void loadErrors();
    }
  }, [isAdmin, isOpen, loadErrors]);

  const filtered = useMemo(() => {
    if (sourceFilter === 'ALL') return records;
    return records.filter((r) => r.source === sourceFilter);
  }, [records, sourceFilter]);

  if (!isAdmin) return null;

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-2xs overflow-hidden">
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-surface-2/40 border-b border-border">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-500/20">
            <BugAntIcon className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink">
              Giám sát Lỗi Runtime Client (RTDB `client_errors`)
            </h3>
            <p className="text-xs text-ink-muted">
              Chỉ hiển thị cho Quản trị viên — Ghi nhận tự động sự cố ErrorBoundary &amp; Uncaught
              Errors
            </p>
          </div>
          {isOpen ? (
            <ChevronUpIcon className="w-4 h-4 text-ink-muted ml-1" />
          ) : (
            <ChevronDownIcon className="w-4 h-4 text-ink-muted ml-1" />
          )}
        </button>

        {isOpen && (
          <div className="flex items-center gap-2">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'ALL' | ClientErrorSource)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-border bg-surface text-ink"
            >
              <option value="ALL">Tất cả nguồn ({records.length})</option>
              <option value="ERROR_BOUNDARY">ErrorBoundary</option>
              <option value="WINDOW_ERROR">Window Error</option>
              <option value="UNHANDLED_REJECTION">Promise Rejection</option>
              <option value="MANUAL">Manual</option>
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadErrors()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-2 text-xs font-medium text-ink cursor-pointer disabled:opacity-50"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>
        )}
      </div>

      {isOpen && (
        <div className="p-4">
          {loading && records.length === 0 ? (
            <p className="text-xs text-ink-muted py-6 text-center">
              Đang tải danh sách lỗi runtime...
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 py-6 text-center font-medium">
              Chưa ghi nhận lỗi runtime nào từ phía trình duyệt người dùng.
            </p>
          ) : (
            <div className="divide-y divide-border max-h-96 overflow-y-auto">
              {filtered.map((item) => {
                const badge = SOURCE_BADGES[item.source] || SOURCE_BADGES.MANUAL;
                const isExpanded = expandedId === item.id;
                return (
                  <div key={item.id} className="py-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="font-mono text-[11px] text-ink-muted">
                            {item.route || '/'}
                          </span>
                          <span className="text-[10px] text-ink-muted">v:{item.appVersion}</span>
                          <span className="text-[10px] text-ink-muted">
                            {item.timestamp ? new Date(item.timestamp).toLocaleString('vi-VN') : ''}
                          </span>
                        </div>
                        <p className="font-medium text-ink break-words">{item.message}</p>
                      </div>

                      {(item.stack || item.componentStack) && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                        >
                          {isExpanded ? 'Ẩn stack' : 'Xem stack'}
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <pre className="mt-2 p-2.5 rounded-lg bg-surface-2 border border-border text-[10px] text-ink-muted overflow-x-auto whitespace-pre-wrap">
                        {[item.stack, item.componentStack]
                          .filter(Boolean)
                          .join('\n\n--- Component Stack ---\n')}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
