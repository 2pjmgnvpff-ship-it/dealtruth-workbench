'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  clearIngestDraft,
  loadIngestDraft,
  saveIngestDraft,
  useWorkbenchStore,
} from '@/store/workbench-store';
import type { IngestChannelHint } from '@/lib/types';
import { AccessibleDialog } from '../shared/AccessibleDialog';

const CHANNELS: IngestChannelHint[] = [
  '飞书外部群',
  '飞书内部群G-02',
  '会议/电话',
  '微信转述',
  '邮件/附件',
];

export function IngestChangeModal() {
  const open = useWorkbenchStore((s) => s.ingestModalOpen);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const runChangeAnalysis = useWorkbenchStore((s) => s.runChangeAnalysis);
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [rawText, setRawText] = useState('');
  const [channelHint, setChannelHint] = useState<IngestChannelHint>('飞书外部群');
  const [speakerHint, setSpeakerHint] = useState('');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [draftSavedHint, setDraftSavedHint] = useState(false);

  const wsId = bootstrap?.workspace.workspace_id;
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open && wsId) {
      const saved = loadIngestDraft(wsId);
      if (saved && saved.rawText) {
        setRawText(saved.rawText);
        if (saved.speakerHint) setSpeakerHint(saved.speakerHint);
        if (saved.channelHint && CHANNELS.includes(saved.channelHint as IngestChannelHint)) {
          setChannelHint(saved.channelHint as IngestChannelHint);
        }
      }
    }
  }, [open, wsId]);

  useEffect(() => {
    if (!open || !wsId) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (rawText.trim()) {
        saveIngestDraft(wsId, { rawText, speakerHint, channelHint });
        setDraftSavedHint(true);
      } else {
        clearIngestDraft(wsId);
        setDraftSavedHint(false);
      }
    }, 500);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [rawText, speakerHint, channelHint, open, wsId]);

  const scenarios = bootstrap?.preset_scenarios ?? [];
  const isBusy = Boolean(agentProgress?.active);

  const handleSubmit = async () => {
    if (rawText.trim().length < 4) {
      showToast('warning', '请至少输入 4 个字的新沟通记录');
      return;
    }
    await runChangeAnalysis({
      raw_text: rawText.trim(),
      channel_hint: channelHint,
      speaker_hint: speakerHint.trim() || undefined,
    });
    setRawText('');
    setSpeakerHint('');
    setDraftSavedHint(false);
  };

  return (
    <AccessibleDialog
      open={Boolean(open && bootstrap)}
      onClose={() => setModalOpen('ingestModalOpen', false)}
      variant="modal"
      sizeClass="max-w-2xl"
      ariaLabel="注入新沟通记录"
      dataTestId="ingest-change-modal"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D4ED8] text-white shadow-2xs">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-[18px] font-semibold text-[#111827]">
              {viewMode === 'L1' ? '录入记录（智能路由）' : '录入沟通与变更记录'}
            </h2>
            <p className="text-xs text-slate-500">自动识别归属商机并生成逐字修订建议</p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭录入新记录弹窗"
          onClick={() => setModalOpen('ingestModalOpen', false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="max-h-[75vh] space-y-4 overflow-y-auto p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              来源渠道
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CHANNELS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelHint(ch)}
                  className={clsx(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    channelHint === ch
                      ? ch === '飞书内部群G-02'
                        ? 'border-amber-400 bg-amber-50 text-amber-900'
                        : 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  )}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              发言人（可选）
            </label>
            <input
              type="text"
              value={speakerHint}
              onChange={(e) => setSpeakerHint(e.target.value)}
              placeholder="如：唐问溪 / 沈澄 / 顾苒"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {channelHint === '飞书内部群G-02' && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
            <span>跨商机混合群：将自动执行实体消歧，防门店消息串入总部</span>
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-slate-600">沟通原文</label>
            {draftSavedHint && <span className="text-xs text-slate-500">草稿已暂存</span>}
          </div>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            data-testid="ingest-raw-textarea"
            placeholder="粘贴飞书消息、会议原话、邮件或微信转述..."
            className="w-full resize-y rounded-xl border border-slate-300 bg-white p-3.5 text-sm leading-[1.65] text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        {/* Collapsible Preset Scenarios */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setPresetsOpen((v) => !v)}
            data-testid="toggle-stress-presets"
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-100/70 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-indigo-600" />
              <span>典型业务变化示例</span>
            </span>
            {presetsOpen ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {presetsOpen && (
            <div className="grid grid-cols-1 gap-2.5 border-t border-slate-200 p-3.5 sm:grid-cols-2">
              {scenarios.map((sc) => (
                <button
                  key={sc.scenario_id}
                  type="button"
                  onClick={() => {
                    setRawText(sc.raw_text);
                    setChannelHint(sc.channel_hint);
                    setSpeakerHint(sc.speaker_hint);
                  }}
                  className="group flex flex-col items-start rounded-lg border border-slate-200 bg-white p-3 text-left transition-all hover:border-blue-300 hover:shadow-2xs cursor-pointer"
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="text-sm font-medium text-[#111827] group-hover:text-blue-700">
                      {sc.label}
                    </span>
                    <span
                      className={clsx(
                        'shrink-0 rounded px-1.5 py-0.5 text-xs font-medium',
                        sc.expected_decision === 'CROSS_OPP_BLOCKED'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-slate-100 text-slate-600'
                      )}
                    >
                      {sc.category}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                    {sc.raw_text}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
        <button
          type="button"
          onClick={() => setModalOpen('ingestModalOpen', false)}
          className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200/60 cursor-pointer"
        >
          取消
        </button>
        <button
          type="button"
          onClick={() => void handleSubmit()}
          data-testid="submit-ingest-change"
          disabled={isBusy || rawText.trim().length < 4}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-4 w-4" />
          <span>提交分析</span>
        </button>
      </div>
    </AccessibleDialog>
  );
}
