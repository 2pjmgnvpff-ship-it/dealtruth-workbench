'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  FileSearch,
  GitCompareArrows,
  Users,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import {
  formatCnyWan,
  formatShortTime,
  polishBusinessText,
  SOURCE_KIND_LABELS,
  STAKEHOLDER_STATUS_META,
} from '../shared/ui-helpers';
import { EvidenceGradeBadge, MonoTag, TaskStatusBadge, TruthStageBadge } from '../shared/Badge';
import { CitationChip } from '../shared/CitationChip';
import { AccessibleDialog } from '../shared/AccessibleDialog';
import { HighlightedText } from '../shared/HighlightedText';

export function QuickAuditDrawer() {
  const oppId = useWorkbenchStore((s) => s.quickAuditOppId);
  const setQuickAuditOppId = useWorkbenchStore((s) => s.setQuickAuditOppId);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const switchRole = useWorkbenchStore((s) => s.switchRole);
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);

  const [previewRef, setPreviewRef] = useState<{ recordId: string; excerpt?: string } | null>(null);

  const closeDrawer = () => {
    setPreviewRef(null);
    setQuickAuditOppId(null);
  };

  const opp =
    oppId && bootstrap
      ? bootstrap.portfolio_summaries.find((o) => o.opportunity_id === oppId) ?? null
      : null;

  const activePreviewId =
    previewRef?.recordId ??
    opp?.quick_audit_points[0]?.source_refs[0]?.record_id ??
    opp?.opportunity_id ??
    '';
  const activePreviewExcerpt = previewRef?.recordId
    ? previewRef.excerpt
    : opp?.quick_audit_points[0]?.source_refs[0]?.quote_excerpt;

  const previewRecord =
    bootstrap && activePreviewId ? bootstrap.universal_records[activePreviewId] : undefined;
  const oppTasks =
    bootstrap && oppId
      ? bootstrap.colleague_tasks.filter((t) => t.opportunity_id === oppId)
      : [];

  return (
    <AccessibleDialog
      open={Boolean(opp)}
      onClose={closeDrawer}
      variant="drawer"
      sizeClass="max-w-2xl"
      ariaLabel="商机体检快报"
      dataTestId="quick-audit-drawer"
    >
      {opp && (
        <>
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <MonoTag tone="blue">{opp.opportunity_id}</MonoTag>
                <MonoTag tone="neutral">{opp.po_request_id}</MonoTag>
                <TruthStageBadge stage={opp.truth_stage} inflated={false} compact />
              </div>
              <h2 className="mt-2 flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
                <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
                <span>{opp.account_name}</span>
                <span className="font-normal text-slate-300">·</span>
                <span className="font-medium text-slate-700">{opp.name}</span>
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {opp.business_unit} · {opp.owner_name} ·{' '}
                <span className="font-mono-code font-semibold text-slate-800">
                  {formatCnyWan(opp.amount_cny)}
                </span>
                （{opp.amount_basis}）
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭商机体检快报"
              onClick={closeDrawer}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {opp.opportunity_id === 'OPP-102' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-semibold">远岚双商机隔离单（华东 12 店）</div>
                    <div className="mt-0.5 text-xs text-amber-900">
                      独立审批 PR-STORE-19，与总部平台线物理隔离
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      setModalOpen('crossDealDrawerOpen', true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    <GitCompareArrows className="h-3.5 w-3.5" />
                    <span>并排比对</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer();
                      void switchRole('S-05');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 cursor-pointer"
                  >
                    <span>傅琳视角</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* CRM Summary */}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
              <div>
                <div className="text-xs text-slate-500">CRM 阶段与预计结单</div>
                <div className="mt-1 text-sm font-semibold text-[#111827]">
                  {opp.crm_stage} ·{' '}
                  <span className="font-mono-code">{opp.expected_close_date}</span>（剩{' '}
                  {opp.days_to_expected_close} 天）
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {opp.expected_close_date_source}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">最新跟进摘要</div>
                <div className="mt-1 text-sm leading-6 text-slate-700">{opp.crm_latest_note}</div>
              </div>
            </div>

            {/* Quick Audit Points */}
            <div className="space-y-3">
              <h3 className="dt-focal text-[#111827]">实证体检要点</h3>
              {opp.quick_audit_points.map((pt, idx) => (
                <div
                  key={idx}
                  className={clsx(
                    'rounded-xl border p-4',
                    pt.severity === 'HIGH'
                      ? 'border-rose-200 bg-rose-50/35'
                      : 'border-slate-200 bg-white'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#111827]">
                      {polishBusinessText(pt.label)}
                    </span>
                    <EvidenceGradeBadge grade={pt.evidence_grade} compact />
                  </div>
                  <p className="mt-2 text-sm leading-[1.6] text-slate-700">
                    {polishBusinessText(pt.detail)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {pt.source_refs.map((ref) => (
                      <CitationChip
                        key={`${ref.record_id}-${ref.quote_excerpt.slice(0, 8)}`}
                        recordId={ref.record_id}
                        quoteExcerpt={ref.quote_excerpt}
                        onSelectOverride={(rid, q) => setPreviewRef({ recordId: rid, excerpt: q })}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Inline Source Citation Viewer */}
            {previewRecord && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <FileSearch className="h-4 w-4 text-blue-700" />
                    <span className="text-sm font-semibold text-blue-950">原文溯源</span>
                    <MonoTag tone="blue">{previewRecord.record_id}</MonoTag>
                    <span className="rounded bg-white px-2 py-0.5 text-xs text-slate-600">
                      {SOURCE_KIND_LABELS[previewRecord.kind]}
                    </span>
                  </div>
                  <span className="font-mono-code text-xs text-slate-500">
                    {formatShortTime(previewRecord.timestamp)}
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  {previewRecord.speaker_name && (
                    <span className="font-medium text-slate-900">
                      {previewRecord.speaker_name}
                      {previewRecord.speaker_role ? `（${previewRecord.speaker_role}）` : ''}
                    </span>
                  )}
                  {previewRecord.chat_name && <span>· {previewRecord.chat_name}</span>}
                </div>
                <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-3.5 text-sm leading-[1.65] text-slate-800 whitespace-pre-wrap">
                  <HighlightedText
                    rawText={previewRecord.raw_text}
                    excerpt={activePreviewExcerpt}
                  />
                </div>
              </div>
            )}

            {/* Routed Tasks if any */}
            {oppTasks.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="dt-focal text-[#111827]">转归待办（{oppTasks.length}）</h3>
                {oppTasks.map((t) => (
                  <div key={t.task_id} className="rounded-xl border border-rose-200 bg-rose-50/35 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111827]">
                        <span className="font-mono-code mr-1.5 text-rose-700">{t.task_id}</span>
                        {t.title}
                      </span>
                      <TaskStatusBadge status={t.status} />
                    </div>
                    <div className="mt-1.5 text-sm leading-6 text-slate-700">{t.deliverable}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {t.assignee_name}（{t.assignee_role}）· 截止 {t.due_at}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Stakeholder Coverage */}
            <div className="space-y-2.5">
              <h3 className="dt-focal flex items-center gap-2 text-[#111827]">
                <Users className="h-4 w-4 text-slate-500" />
                <span>干系人覆盖（{opp.stakeholder_coverage.length}）</span>
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {opp.stakeholder_coverage.map((st) => {
                  const stMeta = STAKEHOLDER_STATUS_META[st.engagement_status];
                  return (
                    <div key={st.contact_id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#111827]">{st.name}</span>
                        <span
                          className={clsx(
                            'rounded border px-2 py-0.5 text-xs font-medium',
                            stMeta.badgeClass
                          )}
                        >
                          {stMeta.label}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{st.title}</div>
                      <div className="mt-1.5 text-xs leading-5 text-slate-600">{st.role_note}</div>
                      {st.warning && (
                        <div className="mt-1.5 flex items-start gap-1 text-xs font-medium text-amber-800">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{polishBusinessText(st.warning)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}
