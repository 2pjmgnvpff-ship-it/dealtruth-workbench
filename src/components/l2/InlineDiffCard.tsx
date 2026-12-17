'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Edit3,
  FileDiff,
  FileText,
  PencilLine,
  RotateCcw,
  Zap,
} from 'lucide-react';
import type { ChangeInvalidatedItem } from '@/lib/types';
import {
  computeChangeRatio,
  computeInlineWordDiff,
  getDiffChangeStats,
  isUserEditedDiffSource,
} from '@/lib/diff-utils';
import {
  buildRevisionSummary,
  polishBusinessText,
  stripModuleCodeFromTitle,
} from '@/lib/text-polish';

type DiffViewMode = 'revised' | 'inline' | 'split';

interface InlineDiffCardProps {
  item: ChangeInvalidatedItem;
  isPendingReview: boolean;
  isCrossBlocked: boolean;
  accepted: boolean;
  editedAfterText: string;
  onSetAccepted: (accepted: boolean) => void;
  onChangeAfterText: (text: string) => void;
}

export function InlineDiffCard({
  item,
  isPendingReview,
  isCrossBlocked,
  accepted,
  editedAfterText,
  onSetAccepted,
  onChangeAfterText,
}: InlineDiffCardProps) {
  const cleanedBefore = useMemo(() => polishBusinessText(item.before_text), [item.before_text]);
  const cleanedAfter = useMemo(() => polishBusinessText(editedAfterText), [editedAfterText]);
  const cleanedReason = useMemo(() => polishBusinessText(item.reason), [item.reason]);
  const { cleanTitle } = useMemo(() => stripModuleCodeFromTitle(item.title), [item.title]);

  const changeRatio = useMemo(
    () => computeChangeRatio(cleanedBefore, cleanedAfter),
    [cleanedBefore, cleanedAfter]
  );
  const majorRewrite = changeRatio >= 0.35;

  const [manualViewStyle, setManualViewStyle] = useState<DiffViewMode | null>(null);
  const [originalExpanded, setOriginalExpanded] = useState(false);
  const [editingText, setEditingText] = useState(false);

  // 当切换不同变更或目标模块时重置手动覆盖，回到智能比例默认视图
  useEffect(() => {
    setManualViewStyle(null);
    setOriginalExpanded(false);
    setEditingText(false);
  }, [item.target_id, item.before_text]);

  const viewStyle: DiffViewMode = manualViewStyle ?? (majorRewrite ? 'revised' : 'inline');
  const isUserEditedBefore = isUserEditedDiffSource(item);
  const canInteract = isPendingReview && !isCrossBlocked;

  const diffTokens = useMemo(
    () => computeInlineWordDiff(cleanedBefore, cleanedAfter),
    [cleanedBefore, cleanedAfter]
  );

  const stats = useMemo(() => getDiffChangeStats(diffTokens), [diffTokens]);
  const revisionSummary = useMemo(
    () => buildRevisionSummary(cleanedBefore, cleanedAfter, cleanedReason),
    [cleanedBefore, cleanedAfter, cleanedReason]
  );

  return (
    <article
      data-testid={`diff-card-${item.target_id}`}
      data-change-ratio={Math.round(changeRatio * 100)}
      data-diff-mode={viewStyle}
      className={clsx(
        'overflow-hidden rounded-xl border bg-white p-5 shadow-2xs transition-colors',
        canInteract && !accepted ? 'border-slate-300' : 'border-slate-200/90'
      )}
    >
      {/* Header: Demoted internal module_id to muted grey text */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h4 className="dt-focal text-[#111827]">{cleanTitle}</h4>
          <span
            title={`模块编号 ${item.target_id}`}
            className="font-mono-code text-xs text-slate-500"
          >
            {item.target_id}
          </span>
          <span
            data-testid={`before-source-${item.target_id}`}
            title={isUserEditedBefore ? '基于你刚才手工修改的版本' : '基于当前生效方案'}
            className={clsx(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium',
              isUserEditedBefore
                ? 'bg-blue-600 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-600'
            )}
          >
            {isUserEditedBefore && <PencilLine className="h-3 w-3" />}
            <span>{isUserEditedBefore ? '基于你刚才修改的版本' : '当前生效稿'}</span>
          </span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <span
            title={`改动幅度约 ${Math.round(changeRatio * 100)}%`}
            className="tabular-nums font-mono-code text-xs text-slate-600"
          >
            <span>-{stats.removedChars}</span>
            <span className="mx-1 text-slate-300">/</span>
            <span className="text-emerald-700">+{stats.addedChars}</span>
          </span>

          <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              data-testid={`diff-mode-revised-${item.target_id}`}
              onClick={() => setManualViewStyle('revised')}
              className={clsx(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                viewStyle === 'revised'
                  ? 'bg-[#111827] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>修订全文</span>
            </button>
            <button
              type="button"
              data-testid={`diff-mode-inline-${item.target_id}`}
              onClick={() => setManualViewStyle('inline')}
              className={clsx(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                viewStyle === 'inline'
                  ? 'bg-[#111827] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <FileDiff className="h-3.5 w-3.5" />
              <span>逐字对比</span>
            </button>
            <button
              type="button"
              data-testid={`diff-mode-split-${item.target_id}`}
              onClick={() => setManualViewStyle('split')}
              className={clsx(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                viewStyle === 'split'
                  ? 'bg-[#111827] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span>并排</span>
            </button>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="mt-3.5 space-y-3.5">
        {viewStyle !== 'revised' && (
          <p className="text-sm leading-6 text-slate-600">{cleanedReason}</p>
        )}

        {item.hidden_conflict_alert && (
          <div
            data-testid={`hidden-conflict-${item.target_id}`}
            className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm leading-6 text-amber-950"
          >
            <Zap className="mt-1 h-4 w-4 shrink-0 text-amber-600" />
            <span>{polishBusinessText(item.hidden_conflict_alert)}</span>
          </div>
        )}

        {/* Diff Rendering Area */}
        {canInteract && !accepted ? (
          <div
            data-testid={`inline-diff-view-${item.target_id}`}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm leading-[1.75] whitespace-pre-wrap text-slate-600"
          >
            <div className="mb-1.5 text-xs font-medium text-slate-500">已选择保留原稿</div>
            <div className="text-slate-700">{cleanedBefore}</div>
          </div>
        ) : viewStyle === 'revised' ? (
          <div
            data-testid={`revised-full-view-${item.target_id}`}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-[13px] leading-5 text-slate-700">
              <span className="min-w-0 flex-1 line-clamp-2">
                <span className="font-medium text-[#111827]">主要变化：</span>
                {revisionSummary}
              </span>
              {majorRewrite && (
                <span className="shrink-0 text-xs text-slate-500">
                  大幅改写，已默认切至修订全文
                </span>
              )}
            </div>

            <div className="rounded-xl border border-emerald-200/80 bg-[#FCFDFE] p-4 text-sm leading-[1.75] text-[#111827] whitespace-pre-wrap">
              {cleanedAfter}
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60">
              <button
                type="button"
                aria-expanded={originalExpanded}
                data-testid={`toggle-original-text-${item.target_id}`}
                onClick={() => setOriginalExpanded((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
              >
                <span>
                  {originalExpanded
                    ? '收起原文'
                    : isUserEditedBefore
                      ? '查看原文（基于你刚才修改的版本）'
                      : '查看原文'}
                </span>
                {originalExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {originalExpanded && (
                <div className="border-t border-slate-200/70 px-3.5 py-3 text-sm leading-[1.7] text-slate-600 whitespace-pre-wrap">
                  {cleanedBefore}
                </div>
              )}
            </div>
          </div>
        ) : viewStyle === 'inline' ? (
          <div
            data-testid={`inline-diff-view-${item.target_id}`}
            className="rounded-xl border border-slate-200 bg-[#FCFDFE] p-4 text-sm leading-[1.75] whitespace-pre-wrap text-[#111827]"
          >
            {diffTokens.map((tok, idx) => {
              if (tok.type === 'delete') {
                return (
                  <del
                    key={idx}
                    className="rounded-xs bg-rose-100/85 px-0.5 text-rose-800 line-through decoration-rose-400"
                  >
                    {tok.text}
                  </del>
                );
              }
              if (tok.type === 'insert') {
                return (
                  <ins
                    key={idx}
                    className="rounded-xs bg-emerald-100/90 px-0.5 font-medium text-emerald-950 underline decoration-emerald-600 decoration-2 underline-offset-2"
                  >
                    {tok.text}
                  </ins>
                );
              }
              return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-2 text-xs font-medium text-slate-500">
                {isUserEditedBefore ? '原稿（手工修订版）' : '原稿'}
              </div>
              <div className="flex-1 whitespace-pre-wrap text-sm leading-[1.7] text-slate-700">
                {cleanedBefore}
              </div>
            </div>
            <div className="flex flex-col rounded-xl border border-emerald-200 bg-emerald-50/35 p-4">
              <div className="mb-2 text-xs font-medium text-emerald-800">建议修订</div>
              <div className="flex-1 whitespace-pre-wrap text-sm leading-[1.7] text-[#111827]">
                {cleanedAfter}
              </div>
            </div>
          </div>
        )}

        {/* Inline Fine-Tune Textarea */}
        {canInteract && editingText && (
          <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/30 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-blue-900">微调建议稿（自动暂存）</span>
              <button
                type="button"
                onClick={() => onChangeAfterText(item.proposed_after_text)}
                className="text-slate-600 hover:text-blue-700 cursor-pointer"
              >
                恢复建议
              </button>
            </div>
            <textarea
              rows={4}
              value={editedAfterText}
              data-testid={`diff-edit-textarea-${item.target_id}`}
              onChange={(e) => {
                onChangeAfterText(e.target.value);
                if (!accepted) onSetAccepted(true);
              }}
              className="w-full resize-y rounded-lg border border-blue-200 bg-white p-3 text-sm leading-[1.65] text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
        )}

        {/* Bottom Action Capsules */}
        {canInteract && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              data-testid={`diff-accept-btn-${item.target_id}`}
              onClick={() => onSetAccepted(true)}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                accepted
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800'
              )}
            >
              <Check className="h-3.5 w-3.5" />
              <span>采纳修订</span>
            </button>

            <button
              type="button"
              data-testid={`diff-keep-btn-${item.target_id}`}
              onClick={() => {
                onSetAccepted(false);
                setEditingText(false);
              }}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                !accepted
                  ? 'border-slate-800 bg-slate-800 text-white shadow-2xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              )}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>保留原稿</span>
            </button>

            <button
              type="button"
              data-testid={`diff-tune-btn-${item.target_id}`}
              onClick={() => {
                setEditingText((v) => !v);
                if (!accepted) onSetAccepted(true);
              }}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                editingText
                  ? 'border-blue-400 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'
              )}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{editingText ? '完成微调' : '微调文案'}</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
