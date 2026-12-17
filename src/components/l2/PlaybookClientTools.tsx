'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquareQuote,
} from 'lucide-react';
import type {
  ActionablePlaybook,
  ClientOutreachDraft,
  MutualActionPlanStep,
} from '@/lib/types';
import { useWorkbenchStore } from '@/store/workbench-store';
import { polishBusinessText } from '@/lib/text-polish';

const FALLBACK_OUTREACH: ClientOutreachDraft = {
  channel: '飞书外部群',
  recipient: '沈澄 · 周启屿',
  title: '11-19 会前口径同步与交付细节对齐',
  body: '沈老师、周老师好，为确保明天 11-19 复盘会高效推进，我先把两项技术与排期细节提前同步对齐：1）此前沟通过的“两周试用”是以标准托管环境和已获批样本为前提的节奏参考；若采用客户侧专属环境，需要结合网段、端点和运维边界由交付同事评估正式周期，明天的会上我们和交付经理邱时一起给到清晰排期；2）关于数据合规边界，境内存储是基础前提，外调模型链路与日志出境策略还需要安全老师参与确认后形成正式评估清单。此外，贺言已整理好 OpenTelemetry 接入字段清单和端到端演示环境，明天会议上我们直接实操对照。',
  tone_note: '礼貌主动纠偏，维护专业度，避免生硬自责，同时把话题自然引向 11-19 实操演示与安全拉齐。',
};

const FALLBACK_MAP: MutualActionPlanStep[] = [
  {
    step_id: 'MAP-1',
    milestone: '补发接入字段清单与最小演示链路',
    owner_side: '衡准',
    owner_name: '贺言',
    target_date: '2026-11-19',
    deliverable: 'OpenTelemetry 接入字段清单 + 端到端评测演示环境',
  },
  {
    step_id: 'MAP-2',
    milestone: '对齐客户侧网络边界与安全评审入场',
    owner_side: '客户',
    owner_name: '沈澄 / 唐问溪',
    target_date: '2026-11-21',
    deliverable: '专属环境网段/运维条件确认 + 安全评估前置清单',
  },
  {
    step_id: 'MAP-3',
    milestone: '锁定期初单应用范围与固定验收样本',
    owner_side: '客户',
    owner_name: '周启屿 / 郁宁',
    target_date: '2026-11-24',
    deliverable: '确认首期落地场景、脱敏样本集与验收签认人',
  },
  {
    step_id: 'MAP-4',
    milestone: '基于确认范围更新正式分期报价',
    owner_side: '衡准',
    owner_name: '陶遥 / 林乔',
    target_date: '2026-11-26',
    deliverable: '经商务审批的正式分期报价单（匹配 PR-TECH-06）',
  },
];

function formatMapToMarkdown(items: MutualActionPlanStep[]): string {
  const header = [
    '### 远岚平台线 · 11-19 共同推进清单（MAP）',
    '',
    '| 步骤 | 关键里程碑 | 负责方 | 负责人 | 目标日期 | 交付物 |',
    '| :--- | :--- | :---: | :--- | :--- | :--- |',
  ];
  const rows = items.map(
    (item, idx) =>
      `| ${idx + 1} | ${polishBusinessText(item.milestone)} | ${item.owner_side === '客户' ? '客户' : '我方'} | ${item.owner_name} | ${item.target_date} | ${polishBusinessText(item.deliverable)} |`
  );
  return [...header, ...rows].join('\n');
}

export function PlaybookClientTools({ playbook }: { playbook: ActionablePlaybook }) {
  const showToast = useWorkbenchStore((s) => s.showToast);
  const completedMapStepIds = useWorkbenchStore((s) => s.completedMapStepIds);
  const toggleCompletedMapStep = useWorkbenchStore((s) => s.toggleCompletedMapStep);

  const outreach = playbook.client_outreach_draft ?? FALLBACK_OUTREACH;
  const mapItems =
    playbook.mutual_action_plan && playbook.mutual_action_plan.length > 0
      ? playbook.mutual_action_plan
      : FALLBACK_MAP;

  const [copiedOutreach, setCopiedOutreach] = useState(false);
  const [copiedMap, setCopiedMap] = useState(false);
  const [outreachNoteExpanded, setOutreachNoteExpanded] = useState(false);
  const [mapDetailsExpanded, setMapDetailsExpanded] = useState(false);

  const cleanedOutreachBody = polishBusinessText(outreach.body);
  const cleanedToneNote = polishBusinessText(outreach.tone_note);
  const completedCount = mapItems.filter((item) =>
    completedMapStepIds.includes(item.step_id)
  ).length;

  const copyText = async (text: string, kind: 'outreach' | 'map') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (kind === 'outreach') {
      setCopiedOutreach(true);
      showToast('success', '已复制对客礼貌纠偏话术');
      window.setTimeout(() => setCopiedOutreach(false), 2000);
    } else {
      setCopiedMap(true);
      showToast('success', '已复制共同推进清单（Markdown）');
      window.setTimeout(() => setCopiedMap(false), 2000);
    }
  };

  return (
    <section
      data-testid="ae-client-tools"
      className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2"
    >
      {/* Card 1: Ready-to-send Polite Client Outreach — Full text (up to 8 lines) by default */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="dt-focal flex items-center gap-2 text-[#111827]">
              <MessageSquareQuote className="h-4 w-4 text-blue-600 shrink-0" />
              <span>对客礼貌话术</span>
            </h3>
            <div className="mt-1 text-xs text-slate-500">
              {polishBusinessText(outreach.channel)} · {outreach.recipient}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {cleanedToneNote && (
              <button
                type="button"
                aria-expanded={outreachNoteExpanded}
                title={outreachNoteExpanded ? '收起沟通策略与完整正文' : '查看沟通策略与完整正文'}
                onClick={() => setOutreachNoteExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <span>策略</span>
                {outreachNoteExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              data-testid="copy-client-outreach-btn"
              onClick={() => void copyText(cleanedOutreachBody, 'outreach')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-[13px] font-medium text-white shadow-2xs transition-colors hover:bg-[#1E40AF] cursor-pointer"
            >
              {copiedOutreach ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>复制话术</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <div
            data-testid="client-outreach-body"
            className={clsx(
              'text-sm leading-[1.7] text-slate-800 whitespace-pre-wrap',
              !outreachNoteExpanded && 'line-clamp-8'
            )}
          >
            {cleanedOutreachBody}
          </div>

          {outreachNoteExpanded && cleanedToneNote && (
            <div className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
              <span className="font-medium text-slate-700">沟通策略：</span>
              {cleanedToneNote}
            </div>
          )}
        </div>
      </div>

      {/* Card 2: 11-19 Mutual Action Plan (MAP) with clear Our/Client labels & checkboxes */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="dt-focal flex items-center gap-2 text-[#111827]">
                <CalendarCheck2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>共同推进清单 (MAP)</span>
              </h3>
              <span
                data-testid="map-completion-progress"
                className="tabular-nums rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
              >
                {completedCount} / {mapItems.length} 完成
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                我方负责
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                客户负责
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-expanded={mapDetailsExpanded}
              title={mapDetailsExpanded ? '收起交付明细' : '查看交付明细'}
              onClick={() => setMapDetailsExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <span>明细</span>
              {mapDetailsExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              data-testid="copy-map-markdown-btn"
              onClick={() => void copyText(formatMapToMarkdown(mapItems), 'map')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[13px] font-medium text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-50 cursor-pointer"
            >
              {copiedMap ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>复制清单</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-2">
          <table className="w-full border-collapse text-left">
            <tbody className="divide-y divide-slate-100">
              {mapItems.map((item) => {
                const done = completedMapStepIds.includes(item.step_id);
                const isClient = item.owner_side === '客户';
                return (
                  <tr key={item.step_id} className="align-top">
                    <td className="w-7 py-2.5 pr-2">
                      <input
                        type="checkbox"
                        checked={done}
                        data-testid={`map-step-checkbox-${item.step_id}`}
                        aria-label={`标记完成：${polishBusinessText(item.milestone)}`}
                        onChange={() => void toggleCompletedMapStep(item.step_id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <div
                        className={clsx(
                          'text-sm font-medium',
                          done ? 'text-slate-500 line-through' : 'text-[#111827]'
                        )}
                      >
                        {polishBusinessText(item.milestone)}
                      </div>
                      {mapDetailsExpanded && (
                        <div className="mt-1 text-xs leading-5 text-slate-500">
                          {polishBusinessText(item.deliverable)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-600">
                        <span
                          className={clsx(
                            'h-1.5 w-1.5 rounded-full shrink-0',
                            isClient ? 'bg-amber-500' : 'bg-blue-500'
                          )}
                        />
                        <span className="text-xs text-slate-500">
                          {isClient ? '客户 ·' : '我方 ·'}
                        </span>
                        <span className="text-slate-700">{item.owner_name}</span>
                      </span>
                    </td>
                    <td className="font-mono-code tabular-nums py-2.5 text-right text-[13px] text-slate-500 whitespace-nowrap">
                      {item.target_date.length >= 10 ? item.target_date.slice(5) : item.target_date}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
