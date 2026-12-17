'use client';

import React from 'react';
import { ArrowRight, CalendarClock, ShieldAlert } from 'lucide-react';
import type { OpportunityPortfolioSummary, WorkspaceBootstrapPayload } from '@/lib/types';
import { formatCnyWan } from '../shared/ui-helpers';

export function PortfolioKpiCards({
  kpis,
  summaries,
}: {
  kpis: WorkspaceBootstrapPayload['portfolio_kpis'];
  summaries: OpportunityPortfolioSummary[];
}) {
  const quotedOpps = summaries.filter((o) => o.has_formal_quote);
  const inflatedOpps = summaries.filter((o) => o.is_stage_inflated);

  const sortedByClose = [...summaries].sort(
    (a, b) => a.days_to_expected_close - b.days_to_expected_close
  );
  const nearestOpp = sortedByClose[0];

  const quotedRatio =
    kpis.total_pipeline_cny > 0
      ? Math.round((kpis.quoted_pipeline_cny / kpis.total_pipeline_cny) * 100)
      : 0;
  const acceptedRatio =
    kpis.total_pipeline_cny > 0
      ? Math.round((kpis.accepted_pipeline_cny / kpis.total_pipeline_cny) * 100)
      : 0;

  const inflatedNames =
    inflatedOpps.length > 0
      ? inflatedOpps.map((o) => o.account_name.slice(0, 4)).join(' · ')
      : '全部与实证一致';

  const signedFormatted =
    kpis.accepted_pipeline_cny === 0 ? '¥0' : formatCnyWan(kpis.accepted_pipeline_cny);

  return (
    <div
      data-testid="portfolio-kpi-grid"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      {/* Card 1 (6 cols): Pipeline Reality Funnel — CRM -> Quoted -> Signed (P1-8) */}
      <div
        data-testid="kpi-pipeline-funnel"
        className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs lg:col-span-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span className="font-medium text-slate-600">管道实证漏斗</span>
          <span className="tabular-nums text-xs text-slate-500">
            正式报价 {quotedOpps.length} / {kpis.total_opportunities} 笔（占比 {quotedRatio}%）
          </span>
        </div>

        <div className="mt-3.5 flex flex-wrap items-end gap-x-3 gap-y-2">
          <div>
            <div className="text-xs text-slate-500">CRM 申报</div>
            <div className="dt-metric mt-0.5 text-[#111827]">
              {formatCnyWan(kpis.total_pipeline_cny)}
            </div>
          </div>

          <ArrowRight className="mb-2 h-4 w-4 shrink-0 text-slate-400" />

          <div>
            <div className="text-xs text-slate-500">正式报价</div>
            <div className="dt-metric mt-0.5 text-amber-700">
              {formatCnyWan(kpis.quoted_pipeline_cny)}
            </div>
          </div>

          <ArrowRight className="mb-2 h-4 w-4 shrink-0 text-slate-400" />

          <div>
            <div className="text-xs text-slate-500">已签</div>
            <div className="dt-metric mt-0.5 text-slate-700">
              {signedFormatted}
            </div>
          </div>
        </div>

        {/* Visual Funnel Proportion Bar */}
        <div className="mt-4 space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="flex h-full w-full">
              {acceptedRatio > 0 && (
                <div
                  style={{ width: `${acceptedRatio}%` }}
                  className="h-full bg-emerald-500"
                />
              )}
              <div
                style={{ width: `${Math.max(0, quotedRatio - acceptedRatio)}%` }}
                className="h-full bg-amber-400"
              />
            </div>
          </div>
          <div className="text-xs text-slate-500">
            {kpis.total_opportunities - quotedOpps.length} 笔仍为内部估算，0 笔获客户正式采购时间承诺
          </div>
        </div>
      </div>

      {/* Card 2 (3 cols): Stage Evidence Gap */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs lg:col-span-3">
        <div className="flex items-center justify-between text-[13px] font-medium text-slate-600">
          <span>待补依据</span>
          <ShieldAlert className="h-4 w-4 text-amber-600" />
        </div>
        <div className="dt-display xl:text-[34px] mt-3 text-[#111827]">
          {inflatedOpps.length} 笔
        </div>
        <div className="mt-3 truncate text-[13px] text-slate-500" title={inflatedNames}>
          {inflatedNames}
        </div>
      </div>

      {/* Card 3 (3 cols): Nearest Expected Close */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs lg:col-span-3">
        <div className="flex items-center justify-between text-[13px] font-medium text-slate-600">
          <span>临近结单</span>
          <CalendarClock className="h-4 w-4 text-slate-500" />
        </div>
        <div className="dt-display xl:text-[34px] mt-3 text-[#111827]">
          {nearestOpp ? `${nearestOpp.days_to_expected_close} 天` : '—'}
        </div>
        <div className="mt-3 truncate text-[13px] text-slate-500">
          {nearestOpp
            ? `${nearestOpp.account_name} · ${nearestOpp.expected_close_date.slice(5)}`
            : '暂无临期商机'}
        </div>
      </div>
    </div>
  );
}
