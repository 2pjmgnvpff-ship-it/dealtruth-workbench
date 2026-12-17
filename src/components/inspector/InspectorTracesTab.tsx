'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  ShieldCheck,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { formatShortTime } from '../shared/ui-helpers';
import { CitationChip } from '../shared/CitationChip';

const INSPECTOR_AGENT_META: Record<
  'evidence_auditor' | 'deal_strategist' | 'change_arbiter',
  { name: string; desc: string }
> = {
  evidence_auditor: {
    name: 'Agent 1 · 实证侦察官',
    desc: '全源审计、分级证据账本与双单边界',
  },
  deal_strategist: {
    name: 'Agent 2 · 策略编排师',
    desc: '方案模块、对客话术与协办单编排',
  },
  change_arbiter: {
    name: 'Agent 3 · 变更裁决官',
    desc: '防串线路由与依赖图三态影响 Diff',
  },
};

export function InspectorTracesTab() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const selectedTraceId = useWorkbenchStore((s) => s.selectedTraceId);
  const openCitation = useWorkbenchStore((s) => s.openCitation);
  const setDevInspectorOpen = useWorkbenchStore((s) => s.setDevInspectorOpen);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);

  const [expandedJsonTraceIds, setExpandedJsonTraceIds] = useState<Record<string, boolean>>({});

  if (!bootstrap) return null;

  const traces = bootstrap.execution_traces;

  return (
    <div data-dev-inspector="true" data-testid="agent-trace-list" className="space-y-4">
      {traces.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          暂无运行轨迹记录
        </div>
      ) : (
        traces.map((tr) => {
          const roleInfo = INSPECTOR_AGENT_META[tr.agent_role];
          const isExpanded = Boolean(expandedJsonTraceIds[tr.trace_id]);
          const isSelected = selectedTraceId === tr.trace_id;
          const isLive = tr.execution_mode === 'LIVE_LLM';
          const isFallback = tr.execution_mode === 'FALLBACK_RULE_ONLY';

          return (
            <div
              key={tr.trace_id}
              data-testid={`trace-card-${tr.trace_id}`}
              className={clsx(
                'overflow-hidden rounded-xl border bg-white shadow-2xs',
                isSelected
                  ? 'border-blue-400 ring-1 ring-blue-100'
                  : isFallback
                    ? 'border-rose-300'
                    : 'border-slate-200'
              )}
            >
              {/* Header */}
              <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="dt-focal text-[#111827]">{roleInfo.name}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{roleInfo.desc}</div>
                  </div>
                  <span
                    className={clsx(
                      'font-mono-code inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium',
                      isLive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : isFallback
                          ? 'border-rose-300 bg-rose-100 text-rose-800'
                          : 'border-blue-200 bg-blue-50 text-blue-800'
                    )}
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    {isLive
                      ? `LIVE LLM · ${tr.model_name || tr.provider || 'Real Model'}`
                      : isFallback
                        ? 'FALLBACK_RULE_ONLY'
                        : 'DETERMINISTIC_BASELINE'}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500">
                  <span className="font-mono-code">{tr.trace_id}</span>
                  <span className="font-mono-code tabular-nums inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {tr.latency_ms} ms
                    {(tr.prompt_tokens || tr.completion_tokens) && (
                      <span className="ml-1">
                        · {tr.prompt_tokens ?? 0} in / {tr.completion_tokens ?? 0} out tok
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Body */}
              <div className="space-y-3 p-4">
                <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
                  <span className="font-medium text-slate-500">产物链：</span>
                  <span className="font-mono-code text-slate-800">
                    {tr.upstream_artifact_ref || 'Seed-156'} → {tr.output_artifact_ref}
                  </span>
                </div>

                {/* 6-Gate Verifier Scorecard */}
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-3">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-emerald-950">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>确定性校验战报 (R1–R6)</span>
                  </div>
                  <div className="tabular-nums mt-2 grid grid-cols-3 gap-2 text-xs text-slate-700">
                    <div>
                      锚点验真：
                      <span className="font-semibold text-emerald-800">
                        {tr.verifier_summary.valid_refs}/{tr.verifier_summary.total_refs}
                      </span>
                    </div>
                    <div>
                      剥离无效：<span className="font-semibold">{tr.verifier_summary.invalid_refs_stripped}</span>
                    </div>
                    <div>
                      跨单拦截：<span className="font-semibold">{tr.verifier_summary.cross_opp_blocked}</span>
                    </div>
                    <div>
                      转述降级：<span className="font-semibold">{tr.verifier_summary.grade_downgrades.length}</span>
                    </div>
                    <div>
                      红线违例：
                      <span
                        className={clsx(
                          'font-semibold',
                          tr.verifier_summary.guardrail_violations.length > 0
                            ? 'text-rose-700'
                            : 'text-emerald-800'
                        )}
                      >
                        {tr.verifier_summary.guardrail_violations.length}
                      </span>
                    </div>
                    <div>
                      自愈重试：<span className="font-semibold">{tr.retry_count} 次</span>
                    </div>
                  </div>
                </div>

                {tr.input_record_ids.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-slate-500">
                      输入原文锚点（{tr.input_record_ids.length}）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tr.input_record_ids.slice(0, 12).map((rid) => (
                        <CitationChip
                          key={`${tr.trace_id}-${rid}`}
                          recordId={rid}
                          onSelectOverride={(id) => {
                            setDevInspectorOpen(false);
                            setViewMode('L2');
                            openCitation(id);
                          }}
                        />
                      ))}
                      {tr.input_record_ids.length > 12 && (
                        <span className="font-mono-code rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                          +{tr.input_record_ids.length - 12}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {tr.error_message && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {tr.error_message}
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                  <span className="font-mono-code text-xs text-slate-500">
                    {formatShortTime(tr.created_at)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedJsonTraceIds((prev) => ({
                        ...prev,
                        [tr.trace_id]: !prev[tr.trace_id],
                      }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>{isExpanded ? '收起 JSON' : '查看结构化 JSON'}</span>
                  </button>
                </div>

                {isExpanded && (
                  <pre className="font-mono-code max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 text-xs leading-5 text-slate-100">
                    {JSON.stringify(
                      tr.raw_output_preview ?? {
                        trace_id: tr.trace_id,
                        provider: tr.provider,
                        model_name: tr.model_name,
                        verifier_summary: tr.verifier_summary,
                      },
                      null,
                      2
                    )}
                  </pre>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
