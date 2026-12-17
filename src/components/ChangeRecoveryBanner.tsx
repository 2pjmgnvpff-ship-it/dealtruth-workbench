'use client';

import React from 'react';
import { clsx } from 'clsx';
import { ArrowRight, History, ShieldAlert, X } from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import {
  formatReconfirmSummaryText,
  polishBusinessText,
  selectChangeReconfirmCounts,
} from './shared/ui-helpers';

export function ChangeRecoveryBanner() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const setSelectedChangeId = useWorkbenchStore((s) => s.setSelectedChangeId);
  const dismissedBannerChangeId = useWorkbenchStore((s) => s.dismissedBannerChangeId);
  const dismissRecoveryBanner = useWorkbenchStore((s) => s.dismissRecoveryBanner);

  if (viewMode !== 'L2' || !bootstrap) return null;

  const banner = bootstrap.recovery_banner;
  if (!banner) return null;
  if (banner.all_resolved) return null;
  if (dismissedBannerChangeId === banner.change_id) return null;

  const isCrossBlocked = banner.routing_decision === 'CROSS_OPP_BLOCKED';
  // P0-1: Single source of truth selector shared with TabChanges & TabHandoff
  const reconfirmCounts = selectChangeReconfirmCounts(bootstrap, banner.change_id);

  return (
    <div
      data-testid="change-recovery-banner"
      className={clsx(
        'shrink-0 border-b px-4 py-2 text-[13px]',
        isCrossBlocked
          ? 'border-rose-200 bg-rose-50/90 text-rose-950'
          : 'border-amber-200 bg-amber-50/85 text-amber-950'
      )}
    >
      <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {isCrossBlocked ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <History className="h-4 w-4 shrink-0 text-amber-700" />
          )}
          <span className="shrink-0 whitespace-nowrap font-medium">
            {isCrossBlocked ? '跨单已拦截' : '变更待审'}
          </span>
          <span className="font-mono-code shrink-0 text-xs text-slate-500">
            {banner.change_id}
          </span>
          <span className="min-w-0 max-w-[340px] truncate text-slate-700">
            「{polishBusinessText(banner.raw_text_excerpt)}」
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {isCrossBlocked ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-800">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              <span>已转归 {banner.target_opportunity_id}</span>
            </span>
          ) : (
            <div
              data-testid="recovery-banner-counts"
              className="tabular-nums flex items-center gap-2 text-xs font-medium"
            >
              <span className="text-slate-800">{banner.invalidated_count} 修订</span>
              <span className="text-slate-400">·</span>
              <span data-testid="recovery-banner-reconfirm-count" className="text-amber-800">
                {formatReconfirmSummaryText(reconfirmCounts)}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-emerald-700">{banner.still_valid_count} 沿用</span>
            </div>
          )}

          <button
            type="button"
            data-testid="recovery-banner-view-btn"
            onClick={() => {
              setSelectedChangeId(banner.change_id);
              setActiveTab('changes');
            }}
            className={clsx(
              'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
              isCrossBlocked
                ? 'border-rose-300 bg-white text-rose-800 hover:bg-rose-100'
                : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
            )}
          >
            <span>查看</span>
            <ArrowRight className="h-3 w-3" />
          </button>

          <button
            type="button"
            aria-label="收起变更追踪提醒"
            onClick={() => dismissRecoveryBanner(banner.change_id)}
            className="rounded p-1 text-slate-500 hover:bg-white/70 hover:text-slate-800 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
