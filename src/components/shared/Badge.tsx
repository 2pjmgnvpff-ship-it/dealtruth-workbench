'use client';

import React from 'react';
import { clsx } from 'clsx';
import type { ColleagueTask, EvidenceGrade, TruthStage } from '@/lib/types';
import {
  EVIDENCE_GRADE_META,
  TASK_STATUS_META,
  TRUTH_STAGE_META,
} from './ui-helpers';

export function EvidenceGradeBadge({
  grade,
  compact = false,
}: {
  grade: EvidenceGrade;
  compact?: boolean;
}) {
  const meta = EVIDENCE_GRADE_META[grade];
  return (
    <span
      title={meta.description}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium leading-[1.4] whitespace-nowrap',
        meta.bgClass
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClass)} />
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

export function TruthStageBadge({
  stage,
  inflated = false,
  compact = false,
  muted = false,
}: {
  stage: TruthStage;
  inflated?: boolean;
  compact?: boolean;
  /** 无落差时用中性灰字呈现，仅在 CRM 与实证有落差时标琥珀/绿（P1-2） */
  muted?: boolean;
}) {
  const meta = TRUTH_STAGE_META[stage];
  if (muted) {
    return (
      <span
        title={meta.requirement}
        className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-slate-600"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
        <span>{compact ? meta.shortLabel : meta.label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span
        title={meta.requirement}
        className={clsx(
          'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium leading-[1.4]',
          meta.colorClass
        )}
      >
        <span className={clsx('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClass)} />
        {compact ? meta.shortLabel : meta.label}
      </span>
      {inflated && !compact && (
        <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium leading-[1.4] text-amber-800">
          依据待补齐
        </span>
      )}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: ColleagueTask['status'] }) {
  const meta = TASK_STATUS_META[status];
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs leading-[1.4] whitespace-nowrap',
        meta.className
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClass)} />
      <span>{meta.label}</span>
    </span>
  );
}

export function MonoTag({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'blue' | 'amber' | 'red' | 'emerald' | 'violet';
  className?: string;
}) {
  const toneClasses = {
    neutral: 'bg-slate-100 text-slate-700 border-slate-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-rose-50 text-rose-700 border-rose-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
  }[tone];

  return (
    <span
      className={clsx(
        'font-mono-code inline-flex shrink-0 items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium leading-[1.35]',
        toneClasses,
        className
      )}
    >
      {children}
    </span>
  );
}
