'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import { ChevronDown, GitCompareArrows, Shield } from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import {
  computeCurrentTruthStage,
  formatCnyWan,
  polishBusinessText,
  STAKEHOLDER_STATUS_META,
  TRUTH_STAGE_META,
} from '../shared/ui-helpers';
import { getShortStakeholderTitle } from '../shared/summary-helpers';

export function LeftRail({ onNavigateClose }: { onNavigateClose?: () => void }) {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const switchRole = useWorkbenchStore((s) => s.switchRole);
  const openCitation = useWorkbenchStore((s) => s.openCitation);

  const [expandedContactId, setExpandedContactId] = useState<string | null>(null);

  if (!bootstrap) return null;

  const opp101 = bootstrap.portfolio_summaries.find((o) => o.opportunity_id === 'OPP-101');
  const currentStage = computeCurrentTruthStage(bootstrap, 'OPP-101');
  const stageMeta = TRUTH_STAGE_META[currentStage];
  const isInflated = currentStage === 'S1' || currentStage === 'S2';
  const opp102Tasks = bootstrap.colleague_tasks.filter((t) => t.opportunity_id === 'OPP-102');
  const stakeholders = opp101?.stakeholder_coverage ?? [];
  const ghostCount = stakeholders.filter((s) => s.engagement_status === 'GHOST_UNREACHED').length;

  return (
    <aside
      data-testid="left-rail"
      className="flex h-full flex-col gap-5 overflow-y-auto px-4 py-5"
    >
      {/* 1. Deal Primary Identity Anchor — single source of truth for Account / BU / PO / Amount / Close / Stage */}
      {opp101 && (
        <section>
          <h2
            title={`${opp101.account_name} · ${opp101.opportunity_id}`}
            className="text-[18px] font-semibold leading-snug text-[#111827]"
          >
            {opp101.account_name}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <span>{opp101.business_unit}</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono-code text-slate-500">{opp101.po_request_id}</span>
          </div>

          <div className="dt-metric mt-3 text-[#111827]">
            {formatCnyWan(opp101.amount_cny)}
          </div>

          <div className="mt-3.5 space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-slate-500">预计结单</span>
              <span className="font-mono-code tabular-nums text-[13px] font-medium text-slate-700">
                {opp101.expected_close_date.slice(5)} · 剩 {opp101.days_to_expected_close} 天
              </span>
            </div>
            <div
              className="flex items-center justify-between gap-2 text-[13px]"
              title={isInflated ? '尚缺客户书面确认与安全评估入场依据' : stageMeta.requirement}
            >
              <span className="shrink-0 text-slate-500">阶段对比</span>
              <span className="inline-flex min-w-0 items-center gap-1 font-medium text-slate-700">
                <span className="truncate">{opp101.crm_stage}</span>
                <span className="text-slate-400">→</span>
                <span
                  data-testid="left-rail-truth-stage"
                  className={clsx(
                    'shrink-0 rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
                    stageMeta.colorClass
                  )}
                >
                  {stageMeta.shortLabel}
                </span>
              </span>
            </div>
          </div>
        </section>
      )}

      <div className="h-px bg-slate-100" />

      {/* 2. Compact Stakeholder Radar (Unreached: 6px red dot + muted grey text) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-[13px] font-medium text-slate-600">干系人</h3>
          {ghostCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 tabular-nums text-xs font-medium text-slate-600">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{ghostCount} 未触达</span>
            </span>
          ) : (
            <span className="tabular-nums text-xs text-slate-500">{stakeholders.length} 人</span>
          )}
        </div>

        <div className="space-y-1">
          {stakeholders.map((st) => {
            const stMeta = STAKEHOLDER_STATUS_META[st.engagement_status];
            const isExpanded = expandedContactId === st.contact_id;

            return (
              <div
                key={st.contact_id}
                data-testid={`stakeholder-item-${st.contact_id}`}
                className={clsx(
                  'rounded-lg transition-colors',
                  isExpanded
                    ? 'bg-slate-50 ring-1 ring-slate-200/80'
                    : 'hover:bg-slate-50/80'
                )}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedContactId((prev) =>
                      prev === st.contact_id ? null : st.contact_id
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedContactId((prev) =>
                        prev === st.contact_id ? null : st.contact_id
                      );
                    }
                  }}
                  title={`${st.name} · ${st.title}（点击查看互动统计）`}
                  className="flex cursor-pointer flex-col gap-0.5 px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', stMeta.dotClass)}
                      />
                      <span className="truncate text-sm font-medium text-[#111827]">
                        {st.name}
                      </span>
                      {st.is_cross_deal && (
                        <span
                          title={`同时关联 ${st.cross_deal_opp_ids.join(' / ')}`}
                          className="shrink-0 rounded bg-slate-100 px-1 text-xs font-medium text-slate-600"
                        >
                          双
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className={clsx('text-xs font-medium', stMeta.textClass)}>
                        {stMeta.label}
                      </span>
                      <ChevronDown
                        className={clsx(
                          'h-3.5 w-3.5 text-slate-500 transition-transform',
                          isExpanded && 'rotate-180'
                        )}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pl-3">
                    <span className="truncate text-[13px] text-slate-500">
                      {getShortStakeholderTitle(st.title)}
                    </span>
                    {st.contact_id === 'C-04' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCitation('F-008', '顾苒通过沈澄转述');
                          onNavigateClose?.();
                        }}
                        className="shrink-0 rounded-md border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 cursor-pointer"
                      >
                        核实
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="space-y-1 border-t border-slate-200/70 px-3 py-2 text-xs text-slate-600">
                    <div className="tabular-nums text-slate-500">
                      群聊 {st.message_count} · 会议 {st.meeting_count}
                    </div>
                    {st.warning && (
                      <div className="leading-5 text-slate-700">
                        {polishBusinessText(st.warning)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="h-px bg-slate-100" />

      {/* 3. Neutral Grey Boundary Reminder: Dual-Deal Isolation Guard (P1-2) */}
      <section
        data-testid="left-rail-cross-deal-card"
        className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5"
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
            <Shield className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>防串线边界</span>
          </div>
          {opp102Tasks.length > 0 ? (
            <span className="tabular-nums rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
              {opp102Tasks.length} 转归
            </span>
          ) : (
            <span className="font-mono-code text-xs text-slate-500">OPP-102</span>
          )}
        </div>

        <div className="mt-1.5 text-[13px] text-slate-600">
          华东 12 店 · <span className="font-mono-code">¥16.8万</span> · 傅琳
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onNavigateClose?.();
              setModalOpen('crossDealDrawerOpen', true);
            }}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <GitCompareArrows className="h-3.5 w-3.5 text-slate-500" />
            <span>比对</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigateClose?.();
              void switchRole('S-05');
            }}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <span>傅琳视角</span>
          </button>
        </div>
      </section>
    </aside>
  );
}
