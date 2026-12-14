import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldExclamationIcon, CheckCircleIcon } from '@heroicons/react/24/outline';
import { QualityAnomaly } from '../../../types';

interface DashboardAlertsAndAIProps {
  alerts: QualityAnomaly[];
}

export const DashboardAlertsAndAI: React.FC<DashboardAlertsAndAIProps> = ({ alerts }) => {
  return (
    <div className="space-y-5">
      {/* Widget 1: Quality Anomaly Alerts */}
      <section
        aria-label="Cảnh báo chất lượng phát hiện"
        className="p-5 sm:p-6 rounded-2xl bg-surface/90 dark:bg-surface/85 backdrop-blur-md border border-border/80 space-y-4 shadow-xs"
      >
        <div className="flex items-center justify-between pb-3.5 border-b border-border/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ShieldExclamationIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm sm:text-base font-display">
                Cảnh báo chất lượng
              </h3>
              <p className="text-xs text-ink-muted">Điểm lệch chuẩn cần kiểm tra</p>
            </div>
          </div>

          <Link
            to="/alerts"
            className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline tabular-nums shrink-0"
          >
            Tất cả ({alerts.length})
          </Link>
        </div>

        <div className="divide-y divide-border/60">
          {alerts.slice(0, 4).map((anomaly, idx) => {
            const isHigh = anomaly.severity === 'HIGH';
            return (
              <div
                key={idx}
                className="py-3 px-2 -mx-2 rounded-xl hover:bg-surface-2/60 transition-colors duration-150 flex items-start gap-2.5 group"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${
                    isHigh ? 'bg-rose-500' : 'bg-amber-500'
                  }`}
                />

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-ink group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                    {anomaly.title}
                  </div>
                  <div className="text-[11px] text-ink-muted line-clamp-2 mt-0.5 leading-relaxed">
                    {anomaly.detail}
                  </div>
                  {anomaly.batchNo && (
                    <div className="mt-1.5">
                      <span className="inline-block text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-surface-2 border border-border/80 text-ink-soft">
                        Lô {anomaly.batchNo}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {alerts.length === 0 && (
            <div className="py-6 flex flex-col items-center justify-center text-center">
              <CheckCircleIcon className="w-7 h-7 text-emerald-500 mb-1.5" />
              <div className="text-xs font-semibold text-ink">Hệ thống vận hành ổn định</div>
              <div className="text-[11px] text-ink-muted mt-0.5">
                Không có bất thường hoặc chỉ tiêu OOS cần xử lý.
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
