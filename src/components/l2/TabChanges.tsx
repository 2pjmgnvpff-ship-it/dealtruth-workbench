'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  loadChangeDiffDraft,
  saveChangeDiffDraft,
  useWorkbenchStore,
} from '@/store/workbench-store';
import type { DeliverableId } from '@/lib/types';
import { getUnplannedImpactAlerts } from '@/lib/diff-utils';
import { PREMISE_META } from '@/lib/dependency-graph';
import {
  compactAndDedupeSignals,
  polishBusinessText,
  stripModuleCodeFromTitle,
} from '@/lib/text-polish';
import {
  buildMergedWaitingList,
  formatShortTime,
  selectChangeReconfirmCounts,
} from '../shared/ui-helpers';
import { truncatePreview } from '../shared/summary-helpers';
import { CitationChip } from '../shared/CitationChip';
import { InlineDiffCard } from './InlineDiffCard';
import { ChangeWaitingBoard } from './ChangeWaitingBoard';

function ChangesSkeleton() {
  return (
    <div data-testid="changes-skeleton" className="space-y-6 pb-8 animate-pulse">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-2.5">
            <div className="h-3.5 w-20 rounded bg-slate-200" />
            <div className="h-7 w-12 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200/90 bg-white px-5 py-3.5">
        <div className="h-4 w-64 rounded bg-slate-200" />
      </div>
      {[1, 2].map((i) => (
        <div key={i} className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-5 w-48 rounded bg-slate-200" />
            <div className="h-7 w-36 rounded-lg bg-slate-100" />
          </div>
          <div className="space-y-2 rounded-xl border border-slate-100 p-4">
            <div className="h-3.5 w-full rounded bg-slate-100" />
            <div className="h-3.5 w-11/12 rounded bg-slate-100" />
            <div className="h-3.5 w-4/5 rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TabChanges() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const selectedChangeId = useWorkbenchStore((s) => s.selectedChangeId);
  const setSelectedChangeId = useWorkbenchStore((s) => s.setSelectedChangeId);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const applyChangeImpact = useWorkbenchStore((s) => s.applyChangeImpact);
  const switchRole = useWorkbenchStore((s) => s.switchRole);
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);

  const wsId = bootstrap?.workspace.workspace_id ?? '';
  const changes = bootstrap?.change_events ?? [];
  const activeChange =
    changes.find((c) => c.change_id === selectedChangeId) ?? changes[0] ?? null;

  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  const [editedAfterMap, setEditedAfterMap] = useState<Record<string, string>>({});
  const [manualDecision, setManualDecision] = useState<
    'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED'
  >('MATCHED_CURRENT');
  const [applying, setApplying] = useState(false);
  const [draftRestoredHint, setDraftRestoredHint] = useState(false);
  const [routingExpanded, setRoutingExpanded] = useState(false);
  const [reusableExpanded, setReusableExpanded] = useState(false);

  const hydratedChangeIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeChange) return;
    const defaultAccepted = activeChange.impact_matrix.invalidated.map((item) => item.target_id);
    const defaultMap: Record<string, string> = {};
    for (const item of activeChange.impact_matrix.invalidated) {
      defaultMap[item.target_id] = item.proposed_after_text;
    }

    const saved =
      wsId && activeChange.applied_status === 'PENDING_REVIEW'
        ? loadChangeDiffDraft(wsId, activeChange.change_id)
        : null;

    if (saved) {
      const validSet = new Set(defaultAccepted);
      setAcceptedIds(saved.acceptedIds.filter((id) => validSet.has(id)));
      setEditedAfterMap({ ...defaultMap, ...saved.editedAfterMap });
      setDraftRestoredHint(true);
    } else {
      setAcceptedIds(defaultAccepted);
      setEditedAfterMap(defaultMap);
      setDraftRestoredHint(false);
    }

    setManualDecision(
      activeChange.routing.decision === 'CROSS_OPP_BLOCKED'
        ? 'CROSS_OPP_BLOCKED'
        : 'MATCHED_CURRENT'
    );
    setRoutingExpanded(false);
    hydratedChangeIdRef.current = activeChange.change_id;
  }, [activeChange?.change_id, activeChange?.applied_status, wsId]);

  useEffect(() => {
    if (
      !activeChange ||
      !wsId ||
      activeChange.applied_status !== 'PENDING_REVIEW' ||
      hydratedChangeIdRef.current !== activeChange.change_id
    ) {
      return;
    }
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveChangeDiffDraft(wsId, activeChange.change_id, {
        acceptedIds,
        editedAfterMap,
      });
    }, 400);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [acceptedIds, editedAfterMap, activeChange?.change_id, activeChange?.applied_status, wsId]);

  const mergedWaiting = useMemo(
    () => (activeChange ? buildMergedWaitingList(activeChange) : []),
    [activeChange]
  );

  // P1-4: Short 2-6 char keyword signals (guaranteed <= 8 chars)
  const displaySignals = useMemo(
    () => (activeChange ? compactAndDedupeSignals(activeChange.routing.matched_signals, 6) : []),
    [activeChange]
  );

  if (!bootstrap) return null;

  // P2-8: Content skeleton while Agent 3 is analyzing change impact
  if (agentProgress?.active && agentProgress.targetKind === 'ingest') {
    return <ChangesSkeleton />;
  }

  if (!activeChange) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-600">
          <GitBranch className="h-6 w-6" />
        </div>
        <h2 className="dt-tab-title mt-4 text-[#111827]">暂无变更记录</h2>
        <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
          录入客户新消息后，自动识别归属商机并生成修订建议
        </p>
        <button
          type="button"
          onClick={() => setModalOpen('ingestModalOpen', true)}
          className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-[#1E40AF] cursor-pointer"
        >
          <Sparkles className="h-4 w-4" />
          <span>录入新记录</span>
        </button>
      </div>
    );
  }

  const isCrossBlocked = activeChange.routing.decision === 'CROSS_OPP_BLOCKED';
  const isAmbiguous = activeChange.routing.decision === 'AMBIGUOUS_NEED_CONFIRM';
  const isHighConfidenceCurrent =
    activeChange.routing.decision === 'MATCHED_CURRENT' &&
    activeChange.routing.confidence >= 0.85;
  const isPendingReview = activeChange.applied_status === 'PENDING_REVIEW';
  const unplannedAlerts = getUnplannedImpactAlerts(activeChange);

  // P0-1: Single source of truth counter shared with ChangeRecoveryBanner & TabHandoff
  const reconfirmCounts = selectChangeReconfirmCounts(bootstrap, activeChange.change_id);

  const validAcceptedModuleIds = acceptedIds.filter((id) =>
    /^D[1-7]$/.test(id)
  ) as DeliverableId[];

  const handleApply = async (overrideCrossOpp?: boolean) => {
    setApplying(true);
    const decisionToUse = overrideCrossOpp
      ? 'CROSS_OPP_BLOCKED'
      : isAmbiguous
        ? manualDecision
        : activeChange.routing.decision;

    const targetOpp = decisionToUse === 'CROSS_OPP_BLOCKED' ? 'OPP-102' : 'OPP-101';

    await applyChangeImpact(activeChange.change_id, {
      confirmed_decision: decisionToUse,
      confirmed_target_opp_id: targetOpp,
      accepted_module_ids:
        decisionToUse === 'CROSS_OPP_BLOCKED' ? [] : validAcceptedModuleIds,
      edited_after_texts: decisionToUse === 'CROSS_OPP_BLOCKED' ? {} : editedAfterMap,
    });
    setApplying(false);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* 1. Change History Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {changes.map((chg, idx) => (
            <button
              key={chg.change_id}
              type="button"
              onClick={() => setSelectedChangeId(chg.change_id)}
              title={`变更编号 ${chg.change_id}`}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                chg.change_id === activeChange.change_id
                  ? 'border-[#111827] bg-[#111827] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              )}
            >
              {chg.routing.decision === 'CROSS_OPP_BLOCKED' && (
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              )}
              <span>
                {changes.length === 1 ? '当前变更' : `第 ${changes.length - idx} 轮变更`}
              </span>
              <span
                className={clsx(
                  'font-mono-code text-xs',
                  chg.change_id === activeChange.change_id ? 'text-slate-300' : 'text-slate-500'
                )}
              >
                {chg.change_id}
              </span>
              {chg.applied_status === 'PENDING_REVIEW' && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setModalOpen('ingestModalOpen', true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>录入新记录</span>
        </button>
      </div>

      {/* 2. Top Metric Anchor Cards (P0-1 unified counts, P1-4 plain Chinese label) */}
      <section className="space-y-2.5">
        <div
          className={clsx(
            'grid grid-cols-1 gap-3 sm:grid-cols-3',
            unplannedAlerts.length > 0 && 'lg:grid-cols-4'
          )}
        >
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-[13px] font-medium text-slate-600">需修订模块</div>
            <div
              className={clsx(
                'dt-metric mt-2',
                activeChange.impact_matrix.invalidated.length > 0
                  ? 'text-rose-700'
                  : 'text-[#111827]'
              )}
            >
              {activeChange.impact_matrix.invalidated.length}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-[13px] font-medium text-slate-600">待确认</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                data-testid="tab-changes-reconfirm-count"
                className="dt-metric text-amber-700"
              >
                {reconfirmCounts.total}
              </span>
              <span className="tabular-nums text-[13px] text-slate-600">
                {reconfirmCounts.internal} 内部
                {reconfirmCounts.client > 0 ? ` · ${reconfirmCounts.client} 客户` : ''}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-[13px] font-medium text-slate-600">可继续沿用</div>
            <div className="dt-metric mt-2 text-emerald-700">
              {activeChange.impact_matrix.still_valid.length}
            </div>
          </div>

          {unplannedAlerts.length > 0 && (
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
              <div className="text-[13px] font-medium text-slate-600">本轮未覆盖但受影响</div>
              <div className="dt-metric mt-2 text-amber-700">{unplannedAlerts.length}</div>
            </div>
          )}
        </div>

        {/* P1-4: Affected Premises with explicit grey prefix & neutral grey chips */}
        {activeChange.affected_premises.length > 0 && (
          <div
            data-testid="affected-premises-strip"
            className="flex flex-wrap items-center gap-1.5 px-0.5 text-xs"
          >
            <span className="font-medium text-slate-500">影响前提：</span>
            {activeChange.affected_premises.map((p) => (
              <span
                key={p}
                className="rounded-md border border-slate-200 bg-slate-100/80 px-2 py-0.5 font-medium text-slate-700"
              >
                {PREMISE_META[p]?.label || p}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 3. P1-4 Routing Verdict: Compact 1-Line Bar for high-confidence current deal; Full Card only on Cross-Deal/Ambiguous */}
      {isHighConfidenceCurrent && !routingExpanded ? (
        <section
          data-testid="change-routing-card"
          data-routing-compact="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-2xs"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="font-medium text-[#111827]">
              已确认属于本商机（{Math.round(activeChange.routing.confidence * 100)}%）
            </span>
            <CitationChip
              recordId={activeChange.raw_record.record_id}
              quoteExcerpt={activeChange.raw_record.raw_text.slice(0, 40)}
            />
            <span
              data-testid="change-created-timestamp"
              className="font-mono-code text-xs text-slate-500"
            >
              {formatShortTime(activeChange.change_event_created_at)}
            </span>
          </div>

          <button
            type="button"
            data-testid="toggle-routing-details"
            aria-expanded={false}
            onClick={() => setRoutingExpanded(true)}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
          >
            <span>展开依据</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </section>
      ) : (
        <section
          data-testid="change-routing-card"
          data-routing-compact="false"
          className={clsx(
            'rounded-xl border p-5 shadow-2xs',
            isCrossBlocked
              ? 'border-rose-300 bg-rose-50/75 text-rose-950'
              : isAmbiguous
                ? 'border-amber-300 bg-amber-50/75 text-amber-950'
                : 'border-slate-200/90 bg-white text-[#111827]'
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {isCrossBlocked ? (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              ) : isAmbiguous ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              ) : (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="dt-focal">
                  {isCrossBlocked
                    ? `已拦截：转归 ${activeChange.routing.target_opportunity_id} 华东门店`
                    : isAmbiguous
                      ? '跨商机歧义，请人工确认归属'
                      : `已确认属于本商机（${Math.round(activeChange.routing.confidence * 100)}%）`}
                </h2>
                {(isCrossBlocked || isAmbiguous) && (
                  <span
                    className={clsx(
                      'font-mono-code rounded border px-1.5 py-0.5 text-xs font-medium',
                      isCrossBlocked
                        ? 'border-rose-200 bg-white text-rose-700'
                        : 'border-amber-200 bg-white text-amber-800'
                    )}
                  >
                    {Math.round(activeChange.routing.confidence * 100)}%
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span
                data-testid="change-created-timestamp"
                className="font-mono-code text-xs text-slate-500"
              >
                {formatShortTime(activeChange.change_event_created_at)}
              </span>
              {activeChange.applied_status === 'ROUTED_TO_SIBLING_OPP' && (
                <button
                  type="button"
                  onClick={() => void switchRole('S-05')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  <span>傅琳待办</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              {isHighConfidenceCurrent && (
                <button
                  type="button"
                  data-testid="toggle-routing-details"
                  aria-expanded={true}
                  onClick={() => setRoutingExpanded(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
                >
                  <span>收起依据</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-3.5 rounded-lg bg-slate-50/90 px-4 py-3 text-sm leading-6 text-[#111827]">
            「{isCrossBlocked || isAmbiguous || routingExpanded
              ? activeChange.raw_record.raw_text
              : truncatePreview(activeChange.raw_record.raw_text, 72)}」
          </div>

          <div className="mt-3 space-y-1.5 text-sm leading-6 text-slate-700">
            <p>{polishBusinessText(activeChange.routing.rationale)}</p>
            {activeChange.routing.cross_deal_warning && (
              <p className="font-medium text-rose-800">
                {polishBusinessText(activeChange.routing.cross_deal_warning)}
              </p>
            )}
          </div>

          <div
            data-testid="routing-matched-signals"
            className="mt-3.5 flex flex-wrap items-center gap-1.5"
          >
            <CitationChip
              recordId={activeChange.raw_record.record_id}
              quoteExcerpt={activeChange.raw_record.raw_text.slice(0, 40)}
            />
            {displaySignals.map((sig, i) => (
              <span
                key={i}
                data-testid="routing-signal-chip"
                className="rounded-md border border-slate-200 bg-white/90 px-2 py-0.5 text-xs font-medium text-slate-700"
              >
                {sig}
              </span>
            ))}
          </div>

          {isAmbiguous && isPendingReview && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-amber-200 pt-3.5">
              <button
                type="button"
                onClick={() => setManualDecision('MATCHED_CURRENT')}
                className={clsx(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer',
                  manualDecision === 'MATCHED_CURRENT'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-amber-300 bg-white text-slate-700'
                )}
              >
                归属总部平台线
              </button>
              <button
                type="button"
                onClick={() => setManualDecision('CROSS_OPP_BLOCKED')}
                className={clsx(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer',
                  manualDecision === 'CROSS_OPP_BLOCKED'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-amber-300 bg-white text-slate-700'
                )}
              >
                转归 OPP-102（傅琳）
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Progression Gate Alert */}
      {activeChange.progression_gate_alert?.triggered && (
        <section
          data-testid="progression-gate-alert-card"
          className="rounded-xl border border-amber-300 bg-amber-50/75 p-5 text-amber-950"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="dt-focal flex items-center gap-2 text-amber-950">
              <Zap className="h-4 w-4 text-amber-700" />
              <span>阶段跃迁拦截</span>
            </div>
            <span className="font-mono-code rounded border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-900">
              {activeChange.progression_gate_alert.attempted_stage} → 锁定{' '}
              {activeChange.progression_gate_alert.enforced_stage}
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-amber-900">
            {polishBusinessText(activeChange.progression_gate_alert.reason)}
          </p>
        </section>
      )}

      {/* 5. Adaptive Diff / Revised Full-Text Cards (P1-5) */}
      {activeChange.impact_matrix.invalidated.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <h3 className="text-[18px] font-semibold text-[#111827]">方案修订建议</h3>
            {draftRestoredHint && isPendingReview && (
              <span className="text-xs font-medium text-blue-700">已恢复微调草稿</span>
            )}
          </div>

          {activeChange.impact_matrix.invalidated.map((item) => (
            <InlineDiffCard
              key={item.target_id}
              item={item}
              isPendingReview={isPendingReview}
              isCrossBlocked={isCrossBlocked}
              accepted={acceptedIds.includes(item.target_id)}
              editedAfterText={editedAfterMap[item.target_id] ?? item.proposed_after_text}
              onSetAccepted={(acc) => {
                setAcceptedIds((prev) =>
                  acc
                    ? prev.includes(item.target_id)
                      ? prev
                      : [...prev, item.target_id]
                    : prev.filter((id) => id !== item.target_id)
                );
              }}
              onChangeAfterText={(txt) =>
                setEditedAfterMap((prev) => ({ ...prev, [item.target_id]: txt }))
              }
            />
          ))}
        </section>
      )}

      {/* 6. Unplanned Risk Alerts -> "本轮未覆盖但受影响" (P1-4) */}
      {unplannedAlerts.length > 0 && (
        <section
          data-testid="unplanned-risk-alerts"
          className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-5"
        >
          <div className="dt-focal flex items-center gap-2 text-[#111827]">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>本轮未覆盖但受影响</span>
          </div>
          <div className="mt-3 space-y-2.5">
            {unplannedAlerts.map((alert) => {
              const { cleanTitle } = stripModuleCodeFromTitle(alert.title);
              return (
                <div
                  key={alert.target_id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#111827]">
                    <span>{cleanTitle}</span>
                    <span className="font-mono-code text-xs font-normal text-slate-500">
                      {alert.target_id}
                    </span>
                    {alert.triggered_by_premises.map((p) => (
                      <span
                        key={p}
                        className="rounded bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600"
                      >
                        {PREMISE_META[p]?.label || p}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 text-sm leading-6 text-slate-700">
                    {polishBusinessText(alert.alert_reason)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-amber-800">
                    {polishBusinessText(alert.suggested_action)}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 7. Unified Waiting-On Board */}
      <ChangeWaitingBoard items={mergedWaiting} />

      {/* 8. Collapsible Still-Valid Modules Bar */}
      {activeChange.impact_matrix.still_valid.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-emerald-200/90 bg-white shadow-2xs">
          <button
            type="button"
            aria-expanded={reusableExpanded}
            onClick={() => setReusableExpanded((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-emerald-50/40 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-950">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>可继续沿用 · {activeChange.impact_matrix.still_valid.length} 项</span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
              <span>{reusableExpanded ? '收起' : '展开'}</span>
              {reusableExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {reusableExpanded && (
            <div className="divide-y divide-emerald-100/70 border-t border-emerald-100">
              {activeChange.impact_matrix.still_valid.map((item) => {
                const { cleanTitle } = stripModuleCodeFromTitle(item.title);
                return (
                  <div key={item.target_id} className="flex items-start gap-2.5 px-5 py-3.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                      <div className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                        <span>{cleanTitle}</span>
                        <span className="font-mono-code text-xs font-normal text-slate-500">
                          {item.target_id}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-6 text-slate-600">
                        {polishBusinessText(item.why_reusable)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 9. Action Footer */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="text-sm">
          {isPendingReview ? (
            <span className="font-medium text-slate-700">
              {isCrossBlocked
                ? '拦截转归 OPP-102 并派单傅琳，总部线零污染'
                : validAcceptedModuleIds.length === 0
                  ? '未勾选修订项，将完整保留原稿'
                  : `已选 ${validAcceptedModuleIds.length} 项修订 · 应用后 8 秒可撤销`}
            </span>
          ) : (
            <div className="flex items-center gap-2 font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>
                {activeChange.applied_status === 'ROUTED_TO_SIBLING_OPP'
                  ? `已转归 OPP-102（傅琳）· ${formatShortTime(activeChange.impact_reviewed_at)}`
                  : `已处理本轮变更 · ${formatShortTime(activeChange.impact_reviewed_at)}`}
              </span>
            </div>
          )}
        </div>

        {isPendingReview && (
          <div>
            {isCrossBlocked ? (
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApply(true)}
                data-testid="apply-change-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {applying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldAlert className="h-4 w-4" />
                )}
                <span>确认转归 OPP-102</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApply(false)}
                data-testid="apply-change-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                {applying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>
                  {validAcceptedModuleIds.length === 0
                    ? '保留原稿并确认'
                    : `应用 ${validAcceptedModuleIds.length} 项修订`}
                </span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
