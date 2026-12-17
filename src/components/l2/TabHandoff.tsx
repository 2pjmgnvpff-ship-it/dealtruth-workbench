'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Shield,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';
import {
  computeCurrentTruthStage,
  formatReconfirmSummaryText,
  selectChangeReconfirmCounts,
  TRUTH_STAGE_META,
} from '../shared/ui-helpers';
import {
  extractFocalHeadline,
  getL4HandoffHeadline,
  getShortInflationReasons,
} from '../shared/summary-helpers';
import { TaskStatusBadge } from '../shared/Badge';
import { CitationChip } from '../shared/CitationChip';

export function TabHandoff() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const resolvedClaimIds = useWorkbenchStore((s) => s.resolvedClaimIds);

  const [reasonsExpanded, setReasonsExpanded] = useState(false);
  const [boundariesExpanded, setBoundariesExpanded] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  if (!bootstrap) return null;

  const opp101 = bootstrap.portfolio_summaries.find((o) => o.opportunity_id === 'OPP-101');
  const dossier = bootstrap.active_dossier;
  const confirmedBoundaries = dossier.claims.filter(
    (c) => c.evidence_grade === 'L1' && !c.is_cross_deal_boundary
  );
  const withdrawnItems = dossier.claims.filter((c) => c.evidence_grade === 'L4');
  const unresolvedL4Count = withdrawnItems.filter(
    (c) => !resolvedClaimIds.includes(c.claim_id)
  ).length;
  const latestChange = bootstrap.change_events[0] ?? null;
  const openTasks = bootstrap.colleague_tasks.filter(
    (t) =>
      t.opportunity_id === 'OPP-101' &&
      (t.status === 'ASSIGNED' || t.status === 'NEEDS_RECONFIRM' || t.status === 'BLOCKED')
  );
  const progressions = bootstrap.progression_records.filter((p) => p.opportunity_id === 'OPP-101');
  const verifiedStage = computeCurrentTruthStage(bootstrap, 'OPP-101');
  const stageMeta = TRUTH_STAGE_META[verifiedStage];
  const shortReasons = getShortInflationReasons(dossier.crm_stage_inflation_alert.reasons);
  const latestChangeCounts = latestChange
    ? selectChangeReconfirmCounts(bootstrap, latestChange.change_id)
    : null;

  return (
    <div data-testid="handoff-30s-grid" className="space-y-5 pb-8">
      {/* P1-1: Slim Light Header (removed redundant dark banner with duplicate account/PO/ID) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <h1 className="dt-tab-title text-[#111827]">30 秒交接简报</h1>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
        >
          返回体检
        </button>
      </div>

      {/* 2x2 Scannable Four-Grid (True 30-Second Read) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Grid 1: Truth Watermark vs CRM (P0-2: S2 strictly amber, never green; zero duplicate amount/days) */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="dt-focal text-[#111827]">推进水位</h2>
              <span className="text-[13px] text-slate-500">
                CRM {opp101?.crm_stage}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
              <span
                data-testid="handoff-truth-stage"
                className={clsx(
                  'text-[24px] font-semibold tracking-[-0.02em]',
                  stageMeta.textClass
                )}
              >
                实证 {stageMeta.shortLabel}
              </span>
            </div>

            <ul className="mt-3.5 space-y-1.5 border-t border-slate-100 pt-3.5 text-sm leading-6 text-slate-700">
              {(reasonsExpanded
                ? dossier.crm_stage_inflation_alert.reasons
                : shortReasons.slice(0, 3)
              ).map((r, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{polishBusinessText(r)}</span>
                </li>
              ))}
            </ul>

            {reasonsExpanded && (
              <div className="mt-2.5 text-xs text-slate-600">
                已录 {progressions.length} 条进展（拦截{' '}
                {progressions.filter((p) => !p.gate_passed).length} 次跳级）
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              aria-expanded={reasonsExpanded}
              onClick={() => setReasonsExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
            >
              <span>{reasonsExpanded ? '收起依据' : '完整依据'}</span>
              {reasonsExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setModalOpen('progressionModalOpen', true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>登记进展</span>
            </button>
          </div>
        </section>

        {/* Grid 2: Pre-Meeting Risk Directives (single restrained red badge when unresolved) */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="dt-focal text-[#111827]">会前防踩雷</h2>
              <span
                className={clsx(
                  'tabular-nums rounded-md border px-2 py-0.5 text-xs font-medium',
                  unresolvedL4Count === 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                )}
              >
                {unresolvedL4Count === 0 ? '已全部纠偏' : `${unresolvedL4Count} 处待纠偏`}
              </span>
            </div>

            <ul className="mt-3.5 space-y-2.5 border-t border-slate-100 pt-3.5">
              {withdrawnItems.map((c) => {
                const resolved = resolvedClaimIds.includes(c.claim_id);
                return (
                  <li key={c.claim_id} className="space-y-1">
                    <div
                      className={clsx(
                        'flex items-start gap-2 text-sm font-medium leading-6',
                        resolved ? 'text-slate-500 line-through' : 'text-[#111827]'
                      )}
                    >
                      <span
                        className={clsx(
                          'mt-2 h-1.5 w-1.5 shrink-0 rounded-full',
                          resolved ? 'bg-emerald-500' : 'bg-blue-600'
                        )}
                      />
                      <span>{polishHeadline(getL4HandoffHeadline(c))}</span>
                    </div>
                    {boundariesExpanded && c.action_constraint && (
                      <p className="pl-3.5 text-xs leading-5 text-slate-600">
                        {polishBusinessText(c.action_constraint)}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>

            {boundariesExpanded && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="mb-2 text-xs font-medium text-emerald-800">
                  客户亲口边界（前 4 项）
                </div>
                <ul className="space-y-1.5 text-xs leading-5 text-slate-700">
                  {confirmedBoundaries.slice(0, 4).map((c) => (
                    <li key={c.claim_id} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                      <span>{polishBusinessText(c.statement)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3">
            <button
              type="button"
              aria-expanded={boundariesExpanded}
              onClick={() => setBoundariesExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
            >
              <span>
                {boundariesExpanded
                  ? '收起客户边界'
                  : `客户亲口边界 (${confirmedBoundaries.slice(0, 4).length})`}
              </span>
              {boundariesExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </section>

        {/* Grid 3: Waiting-On & Latest Change (P0-1 unified counts) */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="dt-focal text-[#111827]">正在等谁</h2>
              {latestChange ? (
                <span className="font-mono-code text-xs text-slate-500">
                  {latestChange.change_id}
                </span>
              ) : (
                <span className="text-xs text-slate-500">无变更</span>
              )}
            </div>

            <div className="mt-3.5 space-y-2.5 border-t border-slate-100 pt-3.5">
              {latestChange && latestChangeCounts && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50/75 px-3 py-2 text-[13px]">
                  <span className="tabular-nums font-medium text-amber-950">
                    {latestChange.impact_matrix.invalidated.length} 修订 ·{' '}
                    {formatReconfirmSummaryText(latestChangeCounts)} ·{' '}
                    {latestChange.impact_matrix.still_valid.length} 沿用
                  </span>
                  <button
                    type="button"
                    data-testid="handoff-view-diff-btn"
                    onClick={() => setActiveTab('changes')}
                    className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    <span>查看变更</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              )}

              {openTasks.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {openTasks.slice(0, 4).map((t) => {
                    const isOpen = expandedTaskId === t.task_id;
                    return (
                      <div key={t.task_id} className="py-2 first:pt-0 last:pb-0">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedTaskId((prev) => (prev === t.task_id ? null : t.task_id))
                          }
                          className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                        >
                          <div className="min-w-0 truncate text-sm text-[#111827]">
                            <span className="font-semibold">{t.assignee_name}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-700">
                              {extractFocalHeadline(t.title, 15)}
                            </span>
                          </div>
                          <TaskStatusBadge status={t.status} />
                        </button>
                        {isOpen && (
                          <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                            {polishBusinessText(t.reconfirm_reason || t.deliverable)}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm leading-6 text-slate-600">
                  无挂起协办 · 优先补交拖欠 12 天字段清单
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Grid 4: Dual-Deal Isolation Guard — Neutral Grey Boundary Card (P1-2) */}
        <section
          data-testid="handoff-cross-deal-card"
          className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/60 p-5 shadow-2xs"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="dt-focal flex items-center gap-1.5 text-[#111827]">
                <Shield className="h-4 w-4 text-slate-500" />
                <span>双单防串线</span>
              </h2>
              <span className="font-mono-code rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-medium text-slate-600">
                OPP-102
              </span>
            </div>

            <div className="mt-3 text-sm font-semibold text-slate-800">
              华东 12 店 · <span className="font-mono-code">¥16.8万</span> · 傅琳
            </div>

            <ul className="mt-3 space-y-2 border-t border-slate-200/70 pt-3 text-sm leading-6 text-slate-700">
              <li className="flex flex-wrap items-center gap-1.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                <span>禁混 12 月区域预算会</span>
                <CitationChip recordId="M-017" />
              </li>
              <li className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                <span>禁混 60 条门店演示验收</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                <span>交叉人：顾苒 · 周启屿 · 许行 · 贺言</span>
              </li>
            </ul>
          </div>

          <div className="mt-4 border-t border-slate-200/70 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen('crossDealDrawerOpen', true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <span>并排比对</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
