'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  CheckCircle2,
  FileCheck2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { ProgressionProofType, ProgressionRecord, TruthStage } from '@/lib/types';
import { PROOF_TYPE_LABELS, TRUTH_STAGE_META } from '../shared/ui-helpers';
import { MonoTag } from '../shared/Badge';
import { AccessibleDialog } from '../shared/AccessibleDialog';

const STAGES: TruthStage[] = ['S1', 'S2', 'S3', 'S4', 'S5'];
const PROOF_TYPES: ProgressionProofType[] = [
  'verbal_intent',
  'draft_pending',
  'committed_next_step',
  'poc_formal_acceptance',
  'formal_receipt',
];

export function ProgressionModal() {
  const open = useWorkbenchStore((s) => s.progressionModalOpen);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const submitProgression = useWorkbenchStore((s) => s.submitProgression);

  const [claimedStage, setClaimedStage] = useState<TruthStage>('S3');
  const [proofType, setProofType] = useState<ProgressionProofType>('committed_next_step');
  const [proofRefId, setProofRefId] = useState('M-011');
  const [poNumberChecked, setPoNumberChecked] = useState('');
  const [clientConfirmer, setClientConfirmer] = useState('');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    record?: ProgressionRecord;
    gate_passed?: boolean;
    downgraded?: boolean;
    downgrade_reason?: string | null;
    error?: string;
  } | null>(null);

  const close = () => {
    setResult(null);
    setModalOpen('progressionModalOpen', false);
  };

  const latestIng = bootstrap?.ingested_records[0]?.record_id;
  const quickRefs = [
    ...(latestIng ? [latestIng] : []),
    'M-005',
    'M-011',
    'F-008',
    'M-018',
    'PO-2026-PR-TECH-06',
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim() || !proofRefId.trim()) return;
    setSubmitting(true);
    setResult(null);
    const res = await submitProgression({
      opportunity_id: 'OPP-101',
      claimed_stage: claimedStage,
      progression_proof_type: proofType,
      summary: summary.trim(),
      proof_ref_id: proofRefId.trim(),
      po_number_checked: poNumberChecked.trim() || null,
      client_confirmer: clientConfirmer.trim() || null,
    });
    setResult(res);
    setSubmitting(false);
  };

  return (
    <AccessibleDialog
      open={Boolean(open && bootstrap)}
      onClose={close}
      variant="modal"
      sizeClass="max-w-2xl"
      ariaLabel="登记实事推进进展"
      dataTestId="progression-modal"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
            <FileCheck2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-[18px] font-semibold text-[#111827]">
              登记实事推进（OPP-101）
            </h2>
            <p className="text-xs text-slate-500">凭据未达标将自动按实证降级落账</p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭登记进展弹窗"
          onClick={close}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Form Body */}
      <form onSubmit={handleSubmit} className="max-h-[76vh] space-y-4 overflow-y-auto p-6">
        {/* Quick Test Presets */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
          <span className="text-xs font-medium text-slate-500">示例：</span>
          <button
            type="button"
            onClick={() => {
              setClaimedStage('S5');
              setProofType('verbal_intent');
              setProofRefId(latestIng || 'F-008');
              setClientConfirmer('沈澄转述郁总口头');
              setPoNumberChecked('');
              setSummary('微信沟通提到郁总口头倾向我们，先按 35 万口头对齐准备推商务签约');
              setResult(null);
            }}
            className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            1. 口头报 S5
          </button>
          <button
            type="button"
            onClick={() => {
              setClaimedStage('S5');
              setProofType('formal_receipt');
              setProofRefId('PO-2026-STORE-19');
              setClientConfirmer('顾苒');
              setPoNumberChecked('PR-STORE-19');
              setSummary('收到远岚采购回执，拟归档 OPP-101 签约');
              setResult(null);
            }}
            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
          >
            2. 错填 PR-STORE-19
          </button>
          <button
            type="button"
            onClick={() => {
              setClaimedStage('S3');
              setProofType('committed_next_step');
              setProofRefId('M-011');
              setClientConfirmer('沈澄（AI 平台负责人）');
              setPoNumberChecked('');
              setSummary('11-19 复盘会后客户书面确认首期单应用 PoC 范围、验收样本与时间表');
              setResult(null);
            }}
            className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            3. 书面确认升 S3
          </button>
        </div>

        {/* 5-Stage Selector */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">
            拟登记阶段（S1–S5）
          </label>
          <div className="grid grid-cols-5 gap-2">
            {STAGES.map((st) => {
              const meta = TRUTH_STAGE_META[st];
              const selected = claimedStage === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setClaimedStage(st)}
                  className={clsx(
                    'rounded-lg border px-2 py-2 text-center transition-all cursor-pointer',
                    selected
                      ? 'border-blue-600 bg-blue-50 text-blue-900 ring-2 ring-blue-100'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  )}
                >
                  <div className="font-mono-code text-sm font-semibold">{st}</div>
                  <div className="mt-0.5 truncate text-xs">
                    {meta.shortLabel.replace(`${st} `, '')}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-2 rounded-lg bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
            {TRUTH_STAGE_META[claimedStage].requirement}
          </div>
        </div>

        {/* Proof Type + Ref ID */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">凭据类型</label>
            <select
              value={proofType}
              onChange={(e) => setProofType(e.target.value as ProgressionProofType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              {PROOF_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {PROOF_TYPE_LABELS[pt]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              绑定凭据编号
            </label>
            <input
              type="text"
              required
              value={proofRefId}
              onChange={(e) => setProofRefId(e.target.value)}
              placeholder="如 M-011 / PO-2026-PR-TECH-06"
              className="font-mono-code w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {quickRefs.map((ref) => (
                <button
                  key={ref}
                  type="button"
                  onClick={() => setProofRefId(ref)}
                  className="font-mono-code rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                >
                  {ref}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Client Confirmer + PO Number */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              客户书面确认人（S3–S5）
            </label>
            <input
              type="text"
              value={clientConfirmer}
              onChange={(e) => setClientConfirmer(e.target.value)}
              placeholder="如：沈澄 / 郁宁 / 顾苒"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              采购立项号（S5 须匹配 <code className="font-mono-code text-blue-700">PR-TECH-06</code>）
            </label>
            <input
              type="text"
              value={poNumberChecked}
              onChange={(e) => setPoNumberChecked(e.target.value)}
              placeholder="PR-TECH-06"
              className="font-mono-code w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Summary */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600">
            推进事实说明
          </label>
          <textarea
            rows={3}
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="记录客户书面确认内容、交付件或正式回执..."
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-6 text-slate-900 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* Live Gate Result Card */}
        {result && (
          <div
            data-testid="progression-gate-result"
            className={clsx(
              'rounded-xl border p-4 text-sm',
              !result.ok
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : result.gate_passed
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-rose-300 bg-rose-50 text-rose-950'
            )}
          >
            {!result.ok ? (
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">登记失败</div>
                  <div className="mt-0.5">{result.error}</div>
                </div>
              </div>
            ) : result.gate_passed ? (
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <span>核验通过并落账</span>
                    <MonoTag tone="emerald">{result.record?.entry_id}</MonoTag>
                    <MonoTag tone="emerald">{result.record?.verified_stage}</MonoTag>
                  </div>
                  <div className="text-xs text-emerald-800">
                    已同步更新商机水位与 30 秒交接
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-rose-900">
                    <span>凭据未达标，已降级落账</span>
                    <MonoTag tone="red">
                      {result.record?.claimed_stage} → {result.record?.verified_stage}
                    </MonoTag>
                    <MonoTag tone="neutral">{result.record?.entry_id}</MonoTag>
                  </div>
                  <p className="text-xs leading-5 text-rose-800">{result.downgrade_reason}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-3.5">
          <button
            type="button"
            onClick={close}
            className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            关闭
          </button>
          <button
            type="submit"
            disabled={submitting || !summary.trim() || !proofRefId.trim()}
            data-testid="submit-progression-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            )}
            <span>提交核验</span>
          </button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
