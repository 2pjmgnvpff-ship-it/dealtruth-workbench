'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { FileText } from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { getReadableCitationLabel } from '@/lib/diff-utils';
import { formatShortTime, SOURCE_KIND_LABELS } from './ui-helpers';
import { HighlightedText } from './HighlightedText';

interface CitationChipProps {
  recordId: string;
  quoteExcerpt?: string;
  label?: string;
  onSelectOverride?: (recordId: string, quoteExcerpt?: string) => void;
  size?: 'xs' | 'sm';
  className?: string;
}

interface PopoverPos {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}

export function CitationChip({
  recordId,
  quoteExcerpt,
  label,
  onSelectOverride,
  size = 'xs',
  className,
}: CitationChipProps) {
  const openCitation = useWorkbenchStore((s) => s.openCitation);
  const selectedCitation = useWorkbenchStore((s) => s.selectedCitation);
  const evidenceDrawerOpen = useWorkbenchStore((s) => s.evidenceDrawerOpen);
  const record = useWorkbenchStore((s) => s.bootstrap?.universal_records[recordId]);

  const isActive = !onSelectOverride && selectedCitation?.recordId === recordId;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const suppressedUntilLeaveRef = useRef(false);

  const [hovered, setHovered] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);

  const clearTimers = () => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  // Whenever the evidence drawer opens or active citation changes, immediately dismiss hover popover
  useEffect(() => {
    if (evidenceDrawerOpen) {
      clearTimers();
      setHovered(false);
    }
  }, [evidenceDrawerOpen, selectedCitation?.recordId]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = 340;
    const estimatedHeight = 165;
    const margin = 12;

    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: 'top' | 'bottom' =
      spaceBelow >= estimatedHeight + margin || rect.top < estimatedHeight + margin
        ? 'bottom'
        : 'top';

    const top =
      placement === 'bottom'
        ? Math.min(window.innerHeight - estimatedHeight - margin, rect.bottom + 8)
        : Math.max(margin, rect.top - estimatedHeight - 8);

    const rawLeft = rect.left + rect.width / 2 - popoverWidth / 2;
    const left = Math.max(margin, Math.min(window.innerWidth - popoverWidth - margin, rawLeft));

    setPos({ top, left, placement });
  };

  const scheduleOpen = () => {
    if (suppressedUntilLeaveRef.current) return;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (hovered) return;
    openTimerRef.current = window.setTimeout(() => {
      if (suppressedUntilLeaveRef.current) return;
      computePosition();
      setHovered(true);
    }, 150);
  };

  const scheduleClose = () => {
    suppressedUntilLeaveRef.current = false;
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 100);
  };

  const dismissImmediately = () => {
    suppressedUntilLeaveRef.current = true;
    clearTimers();
    setHovered(false);
  };

  const cancelClose = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const displayLabel = label || getReadableCitationLabel(record, recordId);

  const isCompetitor = recordId.startsWith('COMP-');
  const isSpecOrCase = recordId.startsWith('KB-') || recordId.startsWith('CS-');
  const isIngested = recordId.startsWith('ING-');

  const toneClass = isActive
    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
    : isIngested
      ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
      : isCompetitor
        ? 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
        : isSpecOrCase
          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300';

  const previewText = record?.raw_text
    ? record.raw_text.length > 180
      ? `${record.raw_text.slice(0, 180)}...`
      : record.raw_text
    : quoteExcerpt || '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={`citation-chip-${recordId}`}
        data-record-id={recordId}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onMouseDown={dismissImmediately}
        onFocus={scheduleOpen}
        onBlur={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          dismissImmediately();
          if (onSelectOverride) {
            onSelectOverride(recordId, quoteExcerpt);
          } else {
            openCitation(recordId, quoteExcerpt);
          }
        }}
        className={clsx(
          'inline-flex items-center gap-1 rounded-md border font-medium transition-colors cursor-pointer select-none',
          size === 'xs' ? 'px-2 py-0.5 text-xs leading-[1.4]' : 'px-2.5 py-1 text-xs leading-[1.45]',
          toneClass,
          className
        )}
      >
        <FileText className="h-3.5 w-3.5 shrink-0 opacity-65" />
        <span className="max-w-[175px] truncate">{displayLabel}</span>
      </button>

      {hovered && pos && record && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              data-testid="citation-hover-popover"
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              style={{ top: pos.top, left: pos.left, width: 356 }}
              className="fixed z-30 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-[#111827]">
                    {record.speaker_name || record.title || displayLabel}
                  </span>
                  {record.speaker_side && (
                    <span className="shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-medium text-slate-600">
                      {record.speaker_side}
                    </span>
                  )}
                </div>
                <span className="font-mono-code shrink-0 text-xs text-slate-500">
                  {record.record_id} · {formatShortTime(record.timestamp)}
                </span>
              </div>

              <div className="p-3.5 text-sm leading-[1.6] text-slate-800">
                <div className="mb-1.5 text-xs text-slate-500">
                  {SOURCE_KIND_LABELS[record.kind]}
                  {record.chat_name ? ` · ${record.chat_name}` : ''}
                </div>
                <div className="line-clamp-4 whitespace-pre-wrap">
                  <HighlightedText rawText={previewText} excerpt={quoteExcerpt} />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-3.5 py-2 text-xs text-slate-500">
                <span>点击查看原文与上下文</span>
                {record.is_secondhand_crm_log && (
                  <span className="font-medium text-amber-700">转述记录</span>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
