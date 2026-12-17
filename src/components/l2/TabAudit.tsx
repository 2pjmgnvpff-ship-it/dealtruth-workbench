'use client';

import React, { useMemo, useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { ColleagueTask, EvidenceGrade } from '@/lib/types';
import { PREMISE_META } from '@/lib/dependency-graph';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';
import {
  computeCurrentTruthStage,
  TRUTH_STAGE_META,
} from '../shared/ui-helpers';
import {
  getBlockerShortTitle,
  getCompetitorOneLiner,
  getL4FocalHeadline,
  getShortClaimSummary,
  getShortInflationReasons,
} from '../shared/summary-helpers';
import { EvidenceGradeBadge } from '../shared/Badge';
import { CitationChip } from '../shared/CitationChip';

type ClaimFilter = 'ALL' | 'L1' | 'L2' | 'L3' | 'CROSS';

interface ReadinessChecklistItem {
  id: string;
  title: string;
  owner: string;
  statusLabel: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
  ready: boolean;
  targetTab: 'tasks' | 'playbook';
  note: string;
}

function mapTaskToReadinessStatus(
  task: ColleagueTask | undefined,
  fallbackLabel: string,
  fallbackTone: 'amber' | 'slate'
): { label: string; tone: 'emerald' | 'amber' | 'rose' | 'slate'; ready: boolean } {
  if (!task) {
    return { label: fallbackLabel, tone: fallbackTone, ready: false };
  }
  switch (task.status) {
    case 'CONFIRMED':
      return { label: '已就绪', tone: 'emerald', ready: true };
    case 'NEEDS_RECONFIRM':
      return { label: '待重确认', tone: 'amber', ready: false };
    case 'ASSIGNED':
      return { label: '待确认', tone: 'amber', ready: false };
    case 'BLOCKED':
      return { label: '已阻塞', tone: 'rose', ready: false };
    default:
      return { label: fallbackLabel, tone: fallbackTone, ready: false };
  }
}

export function TabAudit() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const selectedBlockerIds = useWorkbenchStore((s) => s.selectedBlockerIds);
  const toggleBlockerSelection = useWorkbenchStore((s) => s.toggleBlockerSelection);
  const customPlaybookInstruction = useWorkbenchStore((s) => s.customPlaybookInstruction);
  const setCustomPlaybookInstruction = useWorkbenchStore((s) => s.setCustomPlaybookInstruction);
  const runEvidenceAudit = useWorkbenchStore((s) => s.runEvidenceAudit);
  const runPlaybookOrchestration = useWorkbenchStore((s) => s.runPlaybookOrchestration);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const setLeftDrawerOpen = useWorkbenchStore((s) => s.setLeftDrawerOpen);
  const resolvedClaimIds = useWorkbenchStore((s) => s.resolvedClaimIds);
  const toggleResolvedClaim = useWorkbenchStore((s) => s.toggleResolvedClaim);
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);

  const [claimFilter, setClaimFilter] = useState<ClaimFilter>('ALL');
  const [diagnosisExpanded, setDiagnosisExpanded] = useState(false);
  const [expandedL4Ids, setExpandedL4Ids] = useState<Record<string, boolean>>({});
  const [expandedBlockerIds, setExpandedBlockerIds] = useState<Record<string, boolean>>({});
  const [expandedCompetitors, setExpandedCompetitors] = useState<Record<string, boolean>>({});
  const [expandedClaimIds, setExpandedClaimIds] = useState<Record<string, boolean>>({});

  const opp101 = bootstrap?.portfolio_summaries.find((o) => o.opportunity_id === 'OPP-101');
  const stakeholders = opp101?.stakeholder_coverage ?? [];

  const stakeholderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of stakeholders) {
      map.set(st.contact_id, st.name);
    }
    return map;
  }, [stakeholders]);

  if (!bootstrap) return null;

  const dossier = bootstrap.active_dossier;
  const currentStage = computeCurrentTruthStage(bootstrap, 'OPP-101');
  const stageMeta = TRUTH_STAGE_META[currentStage];
  const conflictClaims = dossier.claims.filter((c) => c.evidence_grade === 'L4');
  const otherClaims = dossier.claims.filter((c) => c.evidence_grade !== 'L4');

  const resolvedConflictCount = conflictClaims.filter((c) =>
    resolvedClaimIds.includes(c.claim_id)
  ).length;
  const unresolvedConflictCount = conflictClaims.length - resolvedConflictCount;

  const filteredClaims = otherClaims.filter((c) => {
    if (claimFilter === 'ALL') return true;
    if (claimFilter === 'CROSS') return Boolean(c.is_cross_deal_boundary);
    return c.evidence_grade === (claimFilter as EvidenceGrade);
  });

  const overdueClaim = dossier.claims.find((c) => c.claim_id === 'E-15');
  const inflation = dossier.crm_stage_inflation_alert;
  const shortReasons = getShortInflationReasons(inflation.reasons);
  const busy = Boolean(agentProgress?.active);

  // P0-4: Compact stakeholder summary for <1024px viewports
  const activeStakeholders = stakeholders.filter((s) => s.engagement_status === 'ACTIVE').length;
  const relayedStakeholders = stakeholders.filter(
    (s) => s.engagement_status === 'RELAYED_ONLY'
  ).length;
  const ghostStakeholders = stakeholders.filter(
    (s) => s.engagement_status === 'GHOST_UNREACHED'
  ).length;

  // P1-3: 11-19 Review Readiness 3-item checklist linked to live colleague tasks
  const opp101Tasks = bootstrap.colleague_tasks.filter((t) => t.opportunity_id === 'OPP-101');
  const demoTask =
    opp101Tasks.find((t) => /演示|回溯|OTEL|字段/.test(`${t.title} ${t.deliverable}`)) ??
    opp101Tasks.find((t) => t.assignee_id === 'S-02');
  const reportTask = opp101Tasks.find((t) => /报告|脱敏|审计/.test(`${t.title} ${t.deliverable}`));
  const quoteTask =
    opp101Tasks.find((t) => t.assignee_id === 'S-04') ??
    opp101Tasks.find((t) => /报价|拆分|商务/.test(`${t.title} ${t.deliverable}`));

  const demoStatus = mapTaskToReadinessStatus(demoTask, '待确认', 'amber');
  const reportStatus = mapTaskToReadinessStatus(reportTask, '未开始', 'slate');
  const quoteStatus = mapTaskToReadinessStatus(quoteTask, '等范围', 'amber');

  const readinessItems: ReadinessChecklistItem[] = [
    {
      id: 'demo',
      title: '端到端可追溯演示',
      owner: '贺言',
      statusLabel: demoStatus.label,
      tone: demoStatus.tone,
      ready: demoStatus.ready,
      targetTab: demoTask ? 'tasks' : 'playbook',
      note: '原话 → 调用链 → 版本 → 回归闭环 + 补交字段清单',
    },
    {
      id: 'report',
      title: '脱敏审计报告样例',
      owner: '贺言',
      statusLabel: reportStatus.label,
      tone: reportStatus.tone,
      ready: reportStatus.ready,
      targetTab: reportTask ? 'tasks' : 'playbook',
      note: '覆盖哪次跑的、哪版标准、谁改过分三要素',
    },
    {
      id: 'quote',
      title: '首期范围报价拆分方案',
      owner: '陶遥',
      statusLabel: quoteStatus.label,
      tone: quoteStatus.tone,
      ready: quoteStatus.ready,
      targetTab: quoteTask ? 'tasks' : 'playbook',
      note: '对齐单应用/双应用与托管/专属拆分菜单后解锁二版报价',
    },
  ];

  const readyCount = readinessItems.filter((item) => item.ready).length;

  const statusPillClass = {
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    rose: 'border-rose-200 bg-rose-50 text-rose-700',
    slate: 'border-slate-200 bg-slate-100 text-slate-600',
  };

  const statusDotClass = {
    emerald: 'bg-emerald-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
    slate: 'bg-slate-400',
  };

  const toggleMap = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    key: string
  ) => {
    setter((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6 pb-8">
      {/* P0-4: Compact Stakeholder Summary Strip visible on <1024px */}
      {stakeholders.length > 0 && (
        <div
          data-testid="mobile-stakeholder-summary"
          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 text-[13px] shadow-2xs lg:hidden"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-slate-700">
            <Users className="h-4 w-4 shrink-0 text-slate-500" />
            <span className="tabular-nums font-medium text-emerald-700">
              {activeStakeholders} 已沟通
            </span>
            <span className="text-slate-300">·</span>
            <span className="tabular-nums font-medium text-amber-700">
              {relayedStakeholders} 转述
            </span>
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums text-slate-600">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              {ghostStakeholders} 未触达
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
          >
            <span>查看</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* P1-3: Primary Card Answers "What To Do Today" — 11-19 Review Readiness */}
      <section
        data-testid="review-readiness-card"
        className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="dt-tab-title text-[22px] text-[#111827]">
                11-19 复盘准备度
              </h1>
              <span
                data-testid="review-readiness-progress"
                className={clsx(
                  'tabular-nums rounded-md border px-2 py-0.5 text-xs font-medium',
                  readyCount === 3
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                )}
              >
                {readyCount} / 3 就绪
              </span>
            </div>
            <p className="mt-1 text-[13px] text-slate-600">
              沈澄点名明天复盘须带齐三件套，点击条目直达对应协办单或方案模块
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="toggle-stage-diagnosis"
              aria-expanded={diagnosisExpanded}
              onClick={() => setDiagnosisExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <span>{diagnosisExpanded ? '收起诊断依据' : '阶段诊断依据'}</span>
              {diagnosisExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runEvidenceAudit()}
              title="重新调用模型交叉核验全源记录"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新核验</span>
            </button>
          </div>
        </div>

        {/* 3-Item Actionable Readiness List */}
        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200/80">
          {readinessItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              data-testid={`readiness-item-${item.id}`}
              onClick={() => setActiveTab(item.targetTab)}
              className="group flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/80 cursor-pointer"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-600">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#111827]">{item.title}</span>
                    <span className="text-xs text-slate-500">负责人 {item.owner}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">{item.note}</div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <span
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                    statusPillClass[item.tone]
                  )}
                >
                  <span className={clsx('h-1.5 w-1.5 rounded-full', statusDotClass[item.tone])} />
                  <span>{item.statusLabel}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 group-hover:text-blue-700">
                  <span>{item.targetTab === 'tasks' ? '协办' : '方案'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Collapsible Stage Diagnosis Evidence Drawer (moved out of primary hero) */}
        {diagnosisExpanded && (
          <div
            data-testid="stage-diagnosis-panel"
            className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
                <CalendarCheck className="h-4 w-4 text-amber-600" />
                <span>阶段实证诊断依据</span>
              </div>
              <span
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium',
                  stageMeta.colorClass
                )}
              >
                <span className={clsx('h-1.5 w-1.5 rounded-full', stageMeta.dotClass)} />
                <span>CRM {inflation.crm_stage} → 实证 {stageMeta.shortLabel}</span>
              </span>
            </div>
            <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm leading-6 text-slate-700 sm:grid-cols-2">
              {inflation.reasons.map((r, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{polishBusinessText(r)}</span>
                </li>
              ))}
            </ul>
            {shortReasons.length > 0 && (
              <div className="mt-2.5 text-xs text-slate-500">
                核定规则：{stageMeta.requirement}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Pre-Meeting Risk Guard with "Resolved" Checkboxes & Progress (P2-4, P2-3, P1-2) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
              <ShieldAlert className="h-4 w-4 text-slate-600 shrink-0" />
              <span>会前防踩雷</span>
            </h2>
            <span
              data-testid="resolved-claims-progress"
              className={clsx(
                'tabular-nums rounded-md border px-2 py-0.5 text-xs font-medium',
                unresolvedConflictCount === 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              )}
            >
              {resolvedConflictCount} / {conflictClaims.length} 已纠正
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="inline-flex items-center gap-1 text-slate-600">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              滞后 6 天
            </span>
            {overdueClaim && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-medium text-amber-800">字段清单拖欠 12 天</span>
              </>
            )}
          </div>
        </div>

        <div className="space-y-3">
          {conflictClaims.map((claim) => {
            const isResolved = resolvedClaimIds.includes(claim.claim_id);
            const expanded = Boolean(expandedL4Ids[claim.claim_id]);
            const visibleRefs = expanded ? claim.source_refs : claim.source_refs.slice(0, 2);
            const extraRefCount = Math.max(0, claim.source_refs.length - 2);

            return (
              <article
                key={claim.claim_id}
                data-testid={`conflict-claim-card-${claim.claim_id}`}
                className={clsx(
                  'rounded-xl border p-5 shadow-2xs transition-all',
                  isResolved
                    ? 'border-slate-200/80 bg-slate-50/70'
                    : 'border-slate-200/90 bg-white hover:border-slate-300/90'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isResolved}
                      data-testid={`resolve-claim-toggle-${claim.claim_id}`}
                      onClick={() => {
                        void toggleResolvedClaim(claim.claim_id);
                        if (!isResolved && expanded) {
                          setExpandedL4Ids((prev) => ({ ...prev, [claim.claim_id]: false }));
                        }
                      }}
                      className={clsx(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer',
                        isResolved
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700'
                      )}
                    >
                      <span
                        className={clsx(
                          'flex h-3.5 w-3.5 items-center justify-center rounded-xs border',
                          isResolved
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 bg-white'
                        )}
                      >
                        {isResolved && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <span>已纠正</span>
                    </button>

                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {PREMISE_META[claim.premise_id]?.label || claim.premise_id}
                    </span>
                  </div>

                  {/* P2-3: Deduplicated compact icon toggle replacing repeated long text */}
                  <button
                    type="button"
                    aria-expanded={expanded}
                    title={expanded ? '收起旧口径与依据' : '查看旧口径与依据'}
                    onClick={() => toggleMap(setExpandedL4Ids, claim.claim_id)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-[#111827] cursor-pointer"
                  >
                    <span>{expanded ? '收起' : '详情'}</span>
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {/* Primary Visual Focal Conclusion */}
                <p
                  className={clsx(
                    'dt-focal mt-2.5',
                    isResolved ? 'text-slate-500 line-through' : 'text-[#111827]'
                  )}
                >
                  {polishHeadline(getL4FocalHeadline(claim))}
                </p>

                {/* Expanded full details (old statement + full correction) */}
                {expanded && (
                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                    <div className="rounded-lg bg-slate-50 px-4 py-3">
                      <div className="text-xs font-medium text-slate-500">已撤回旧口径</div>
                      <p className="mt-1 text-sm leading-[1.65] text-slate-600">
                        {polishBusinessText(claim.statement)}
                      </p>
                    </div>
                    {claim.action_constraint && (
                      <div className="rounded-lg border border-blue-200/80 bg-blue-50/45 px-4 py-3">
                        <div className="text-xs font-medium text-blue-800">11-19 纠偏要点</div>
                        <p className="mt-1 text-sm leading-[1.65] text-[#111827]">
                          {polishBusinessText(claim.action_constraint)}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Citation Chips */}
                {!isResolved && (
                  <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                    {visibleRefs.map((ref, idx) => (
                      <CitationChip
                        key={`${claim.claim_id}-${ref.record_id}-${idx}`}
                        recordId={ref.record_id}
                        quoteExcerpt={ref.quote_excerpt}
                      />
                    ))}
                    {!expanded && extraRefCount > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleMap(setExpandedL4Ids, claim.claim_id)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        +{extraRefCount} 条依据
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. Focus Blockers -> Generate Playbook */}
      <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
            <Sparkles className="h-4 w-4 text-blue-600" />
            <span>主攻卡点</span>
          </h2>
          <span className="tabular-nums text-xs font-medium text-slate-600">
            已选 {selectedBlockerIds.length} / {dossier.blockers.length}
          </span>
        </div>

        <div className="space-y-4 p-5">
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
            {dossier.blockers.map((blk) => {
              const checked = selectedBlockerIds.includes(blk.blocker_id);
              const expanded = Boolean(expandedBlockerIds[blk.blocker_id]);
              const missingNames = blk.missing_stakeholders.map(
                (id) => stakeholderNameById.get(id) ?? id
              );

              return (
                <div
                  key={blk.blocker_id}
                  className={clsx(
                    'transition-colors',
                    checked ? 'bg-blue-50/25' : 'bg-white'
                  )}
                >
                  <div className="flex items-center gap-3 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={polishHeadline(blk.title)}
                      checked={checked}
                      onChange={() => toggleBlockerSelection(blk.blocker_id)}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span
                      className={clsx(
                        'font-mono-code shrink-0 rounded px-1.5 py-0.5 text-xs font-medium',
                        blk.severity === 'P0'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                      )}
                    >
                      {blk.severity}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleBlockerSelection(blk.blocker_id)}
                      className="min-w-0 flex-1 text-left text-sm font-medium text-[#111827] cursor-pointer"
                    >
                      {polishHeadline(getBlockerShortTitle(blk))}
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      {missingNames.length > 0 && (
                        <span className="hidden rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 sm:inline">
                          缺 {missingNames.join(' · ')}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-expanded={expanded}
                        title={expanded ? '收起卡点详情' : '查看卡点详情'}
                        onClick={() => toggleMap(setExpandedBlockerIds, blk.blocker_id)}
                        className="inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        <span>{expanded ? '收起' : '详情'}</span>
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/50 px-4 py-3 pl-11">
                      <div className="text-sm font-medium text-slate-800">
                        {polishBusinessText(blk.title)}
                      </div>
                      {blk.unanswered_questions.length > 0 && (
                        <ul className="space-y-1 text-sm leading-6 text-slate-600 list-disc pl-4">
                          {blk.unanswered_questions.map((q, qi) => (
                            <li key={qi}>{polishBusinessText(q)}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {blk.source_refs.map((ref, idx) => (
                          <CitationChip
                            key={`${blk.blocker_id}-${ref.record_id}-${idx}`}
                            recordId={ref.record_id}
                            quoteExcerpt={ref.quote_excerpt}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              type="text"
              value={customPlaybookInstruction}
              onChange={(e) => setCustomPlaybookInstruction(e.target.value)}
              aria-label="补充指示"
              placeholder="补充指示（可选，如侧重沈澄或特定拆分口径）"
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2 text-sm text-[#111827] placeholder:text-slate-500 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="button"
              disabled={busy || selectedBlockerIds.length === 0}
              onClick={() => void runPlaybookOrchestration()}
              data-testid="trigger-playbook-btn"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>生成推进方案与话术</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* 4. Competitor Comparison (Collapsible 3-Column Accordions) */}
      <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
            <Swords className="h-4 w-4 text-slate-600" />
            <span>竞品对照</span>
          </h2>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
            防打脸：Langfuse 已开源评测与标注
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {dossier.competitor_cards.map((card) => {
            const expanded = Boolean(expandedCompetitors[card.competitor]);
            return (
              <div key={card.competitor}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleMap(setExpandedCompetitors, card.competitor)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50/70 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold text-[#111827]">
                      {card.competitor}
                    </div>
                    <div className="mt-0.5 text-[13px] text-slate-600">
                      {polishBusinessText(getCompetitorOneLiner(card))}
                    </div>
                  </div>
                  <span
                    title={expanded ? '收起三列对照' : '展开三列对照'}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-600"
                  >
                    <span>{expanded ? '收起' : '对照'}</span>
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {expanded && (
                  <div className="space-y-4 border-t border-slate-100 bg-slate-50/40 p-5">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                        <div className="mb-2.5 text-xs font-semibold text-slate-500">
                          客户沟通观察
                        </div>
                        <div className="space-y-3">
                          {card.client_observations.map((obs, i) => (
                            <div key={i} className="space-y-1.5">
                              <p className="text-sm leading-[1.6] text-slate-700">
                                {polishBusinessText(obs.text)}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {obs.source_refs.map((ref, ri) => (
                                  <CitationChip
                                    key={`${ref.record_id}-${ri}`}
                                    recordId={ref.record_id}
                                    quoteExcerpt={ref.quote_excerpt}
                                  />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                        <div className="mb-2.5 text-xs font-semibold text-slate-600">
                          官方核实事实
                        </div>
                        <div className="space-y-3">
                          {card.verified_external_facts.map((fact) => (
                            <div key={fact.fact_id} className="space-y-1.5">
                              <p className="text-sm leading-[1.6] text-slate-800">
                                {polishBusinessText(fact.text)}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <CitationChip recordId={fact.fact_id} />
                                <a
                                  href={fact.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-700 underline hover:text-blue-900"
                                >
                                  <span>官网</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                                <span className="font-mono-code text-xs text-slate-500">
                                  {fact.verified_at}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-emerald-200/80 bg-white p-4">
                        <div className="mb-2.5 text-xs font-semibold text-emerald-800">
                          衡准切入建议
                        </div>
                        <p className="text-sm leading-[1.65] text-slate-800 whitespace-pre-line">
                          {polishBusinessText(card.hengzhun_guidance)}
                        </p>
                      </div>
                    </div>

                    {card.guardrail_refs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {card.guardrail_refs.map((gr) => (
                          <CitationChip key={gr} recordId={gr} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Verified Evidence Ledger (Single-Line Collapsible Rows) */}
      <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <h2 className="text-[18px] font-semibold text-[#111827]">实证事实库</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', `全部 ${otherClaims.length}`],
                ['L1', `亲口 ${otherClaims.filter((c) => c.evidence_grade === 'L1').length}`],
                ['L2', `转述 ${otherClaims.filter((c) => c.evidence_grade === 'L2').length}`],
                ['L3', `待核实 ${otherClaims.filter((c) => c.evidence_grade === 'L3').length}`],
                ['CROSS', '跨商机'],
              ] as Array<[ClaimFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setClaimFilter(k)}
                className={clsx(
                  'rounded-md border px-2.5 py-1 text-[13px] font-medium transition-colors cursor-pointer',
                  claimFilter === k
                    ? 'border-[#111827] bg-[#111827] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredClaims.map((claim) => {
            const expanded = Boolean(expandedClaimIds[claim.claim_id]);
            const firstRef = claim.source_refs[0];

            return (
              <div key={claim.claim_id} className="transition-colors hover:bg-slate-50/45">
                <div className="flex items-center gap-2.5 px-5 py-3">
                  <EvidenceGradeBadge grade={claim.evidence_grade} compact />
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggleMap(setExpandedClaimIds, claim.claim_id)}
                    className="min-w-0 flex-1 truncate text-left text-sm text-[#111827] cursor-pointer"
                  >
                    {polishHeadline(getShortClaimSummary(claim))}
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {claim.is_cross_deal_boundary && (
                      <span className="hidden rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 sm:inline">
                        跨商机
                      </span>
                    )}
                    {!expanded && firstRef && (
                      <CitationChip
                        recordId={firstRef.record_id}
                        quoteExcerpt={firstRef.quote_excerpt}
                      />
                    )}
                    <button
                      type="button"
                      aria-label={expanded ? '收起事实详情' : '展开事实详情'}
                      aria-expanded={expanded}
                      onClick={() => toggleMap(setExpandedClaimIds, claim.claim_id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="space-y-3 border-t border-slate-100 bg-slate-50/45 px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{PREMISE_META[claim.premise_id]?.label || claim.premise_id}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono-code text-slate-500">{claim.claim_id}</span>
                      {claim.downgraded_by_verifier && (
                        <span className="rounded bg-amber-100/80 px-1.5 py-0.5 font-medium text-amber-900">
                          已按转述链路校准
                        </span>
                      )}
                    </div>

                    <p className="text-sm leading-[1.65] text-[#111827]">
                      {polishBusinessText(claim.statement)}
                    </p>

                    {claim.relay_chain && claim.relay_chain.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span className="font-medium">
                          {claim.relay_chain.map((n) => polishBusinessText(n)).join(' → ')}
                        </span>
                        {claim.downgrade_note && (
                          <span className="text-amber-800">
                            · {polishBusinessText(claim.downgrade_note)}
                          </span>
                        )}
                      </div>
                    )}

                    {claim.action_constraint && (
                      <p className="text-sm leading-[1.6] text-slate-600">
                        {polishBusinessText(claim.action_constraint)}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {claim.source_refs.map((ref, idx) => (
                        <CitationChip
                          key={`${claim.claim_id}-${ref.record_id}-${idx}`}
                          recordId={ref.record_id}
                          quoteExcerpt={ref.quote_excerpt}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
