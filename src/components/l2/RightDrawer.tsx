'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSearch,
  Link2,
  MessageSquareText,
  Search,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { UniversalRecordItem } from '@/lib/types';
import { getReadableCitationLabel } from '@/lib/diff-utils';
import { formatShortTime, SOURCE_KIND_LABELS } from '../shared/ui-helpers';
import { MonoTag } from '../shared/Badge';
import { CitationChip } from '../shared/CitationChip';
import { HighlightedText } from '../shared/HighlightedText';

function resolveNeighborRecords(
  activeRecord: UniversalRecordItem,
  allRecords: Record<string, UniversalRecordItem>
): { prev: UniversalRecordItem[]; next: UniversalRecordItem[] } {
  if (
    activeRecord.neighbor_record_ids &&
    (activeRecord.neighbor_record_ids.prev.length > 0 ||
      activeRecord.neighbor_record_ids.next.length > 0)
  ) {
    return {
      prev: activeRecord.neighbor_record_ids.prev
        .map((id) => allRecords[id])
        .filter((r): r is UniversalRecordItem => Boolean(r)),
      next: activeRecord.neighbor_record_ids.next
        .map((id) => allRecords[id])
        .filter((r): r is UniversalRecordItem => Boolean(r)),
    };
  }

  if (activeRecord.kind === 'feishu_message' && activeRecord.chat_id) {
    const siblings = Object.values(allRecords)
      .filter((r) => r.kind === 'feishu_message' && r.chat_id === activeRecord.chat_id)
      .sort((a, b) => (a.timestamp ?? a.record_id).localeCompare(b.timestamp ?? b.record_id));
    const idx = siblings.findIndex((r) => r.record_id === activeRecord.record_id);
    if (idx !== -1) {
      return {
        prev: siblings.slice(Math.max(0, idx - 2), idx),
        next: siblings.slice(idx + 1, idx + 3),
      };
    }
  }

  if (activeRecord.kind === 'feishu_meeting_excerpt') {
    const meetingPrefix = activeRecord.record_id.replace(/-S\d+$/, '');
    const siblings = Object.values(allRecords)
      .filter(
        (r) =>
          r.kind === 'feishu_meeting_excerpt' &&
          r.record_id.startsWith(`${meetingPrefix}-S`)
      )
      .sort((a, b) => a.record_id.localeCompare(b.record_id));
    const idx = siblings.findIndex((r) => r.record_id === activeRecord.record_id);
    if (idx !== -1) {
      return {
        prev: siblings.slice(Math.max(0, idx - 1), idx),
        next: siblings.slice(idx + 1, idx + 2),
      };
    }
  }

  return { prev: [], next: [] };
}

export function RightDrawer() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const selectedCitation = useWorkbenchStore((s) => s.selectedCitation);
  const openCitation = useWorkbenchStore((s) => s.openCitation);
  const setEvidenceDrawerOpen = useWorkbenchStore((s) => s.setEvidenceDrawerOpen);

  const [anchorQuery, setAnchorQuery] = useState('');
  const [contextExpanded, setContextExpanded] = useState(false);
  const [quickBrowseExpanded, setQuickBrowseExpanded] = useState(false);

  const universalRecords = bootstrap?.universal_records ?? {};
  const activeRecordId = selectedCitation?.recordId ?? 'M-012';
  const activeRecord = universalRecords[activeRecordId] ?? null;
  const drawerScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (drawerScrollRef.current) {
      drawerScrollRef.current.scrollTop = 0;
    }
  }, [activeRecordId]);

  const neighbors = useMemo(() => {
    if (!activeRecord) return { prev: [], next: [] };
    return resolveNeighborRecords(activeRecord, universalRecords);
  }, [activeRecord, universalRecords]);

  if (!bootstrap) return null;

  const quickBrowseIds = [
    ...bootstrap.ingested_records.map((r) => r.record_id),
    'M-006',
    'M-012',
    'M-013',
    'M-009',
    'F-008',
    'MTG-001-S03',
    'M-017',
    'COMP-LF-01',
  ].filter((id) => Boolean(universalRecords[id]));

  const searchedAnchors = anchorQuery.trim()
    ? Object.values(universalRecords)
        .filter((item) => {
          const q = anchorQuery.trim().toLowerCase();
          return (
            item.record_id.toLowerCase().includes(q) ||
            (item.speaker_name ?? '').toLowerCase().includes(q) ||
            (item.display_label ?? '').toLowerCase().includes(q) ||
            item.raw_text.toLowerCase().includes(q)
          );
        })
        .slice(0, 8)
    : [];

  const neighborCount = neighbors.prev.length + neighbors.next.length;
  const hasNeighborContext = neighborCount > 0;

  return (
    <aside
      data-testid="right-drawer"
      className="flex h-full flex-col overflow-hidden bg-white"
    >
      {/* Clean Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <FileSearch className="h-4 w-4 text-blue-600" />
          <h2 className="text-[15px] font-semibold text-[#111827]">原文溯源</h2>
          <span className="tabular-nums text-xs text-slate-500">
            {Object.keys(universalRecords).length} 条
          </span>
        </div>
        <button
          type="button"
          aria-label="关闭原文证据面板"
          onClick={() => setEvidenceDrawerOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div ref={drawerScrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Search Input */}
        <div className="relative space-y-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={anchorQuery}
              onChange={(e) => setAnchorQuery(e.target.value)}
              aria-label="检索原文记录"
              placeholder="搜索发言人或原文"
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>
          {searchedAnchors.length > 0 && (
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-md">
              {searchedAnchors.map((item) => (
                <button
                  key={item.record_id}
                  type="button"
                  onClick={() => {
                    openCitation(item.record_id);
                    setAnchorQuery('');
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-blue-50 cursor-pointer"
                >
                  <span className="shrink-0 font-medium text-blue-700">
                    {getReadableCitationLabel(item, item.record_id)}
                  </span>
                  <span className="truncate text-slate-500">{item.raw_text.slice(0, 30)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Clean 3-Layer Source Card */}
        {activeRecord ? (
          <div className="space-y-3">
            {/* Previous Neighbor Messages (only when expanded) */}
            {hasNeighborContext && contextExpanded && neighbors.prev.length > 0 && (
              <div data-testid="evidence-neighbor-prev" className="space-y-2">
                {neighbors.prev.map((prevRec) => (
                  <button
                    key={prevRec.record_id}
                    type="button"
                    onClick={() => openCitation(prevRec.record_id)}
                    className="block w-full rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition-colors hover:border-blue-200 hover:bg-blue-50/30 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700">
                        {prevRec.speaker_name || prevRec.record_id}
                        <span className="ml-1.5 font-normal text-slate-500">上文</span>
                      </span>
                      <span className="font-mono-code text-xs text-slate-500">
                        {formatShortTime(prevRec.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 text-[13px] leading-[1.55] text-slate-600">
                      {prevRec.raw_text}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {/* Active Highlighted Source Card */}
            <div
              data-testid="evidence-record-card"
              className="rounded-xl border border-blue-200 bg-white p-4 shadow-2xs"
            >
              {/* Layer 1: Identity Primary Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-base font-semibold text-[#111827]">
                    {activeRecord.speaker_name ||
                      getReadableCitationLabel(activeRecord, activeRecord.record_id)}
                  </span>
                  {activeRecord.speaker_side && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                      {activeRecord.speaker_side}
                    </span>
                  )}
                  {activeRecord.opportunity_id && activeRecord.opportunity_id !== 'OPP-101' && (
                    <MonoTag tone="amber">
                      {activeRecord.opportunity_id}
                    </MonoTag>
                  )}
                </div>
                <span className="font-mono-code shrink-0 text-xs text-slate-500">
                  {formatShortTime(activeRecord.timestamp)} · {activeRecord.record_id}
                </span>
              </div>

              {/* Layer 2: Single-Line Source Strip (group name appears ONCE) */}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-slate-500">
                <span>
                  {SOURCE_KIND_LABELS[activeRecord.kind]}
                  {activeRecord.chat_name ? ` · ${activeRecord.chat_name}` : ''}
                </span>
                {activeRecord.is_internal_chat && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                    内部非承诺
                  </span>
                )}
                {activeRecord.is_secondhand_crm_log && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                    二手转述
                  </span>
                )}
              </div>

              {/* Optional Dirty Data Warning */}
              {activeRecord.dirty_data_warning && (
                <div
                  data-testid="dirty-data-warning"
                  className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>{activeRecord.dirty_data_warning}</span>
                </div>
              )}

              {/* Layer 3: Direct Highlighted Raw Text */}
              <div className="mt-3.5 border-t border-slate-100 pt-3.5 text-sm leading-[1.7] text-[#111827] whitespace-pre-wrap">
                <HighlightedText
                  rawText={activeRecord.raw_text}
                  excerpt={selectedCitation?.quoteExcerpt}
                />
              </div>

              {activeRecord.source_url && (
                <a
                  href={activeRecord.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>查看官方来源</span>
                </a>
              )}

              {activeRecord.related_artifact_ids &&
                activeRecord.related_artifact_ids.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                    <Link2 className="h-3.5 w-3.5 text-slate-400" />
                    {activeRecord.related_artifact_ids.map((aid) => (
                      <CitationChip key={aid} recordId={aid} />
                    ))}
                  </div>
                )}
            </div>

            {/* Next Neighbor Messages (only when expanded) */}
            {hasNeighborContext && contextExpanded && neighbors.next.length > 0 && (
              <div data-testid="evidence-neighbor-next" className="space-y-2">
                {neighbors.next.map((nextRec) => (
                  <button
                    key={nextRec.record_id}
                    type="button"
                    onClick={() => openCitation(nextRec.record_id)}
                    className="block w-full rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition-colors hover:border-blue-200 hover:bg-blue-50/30 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700">
                        {nextRec.speaker_name || nextRec.record_id}
                        <span className="ml-1.5 font-normal text-slate-500">下文</span>
                      </span>
                      <span className="font-mono-code text-xs text-slate-500">
                        {formatShortTime(nextRec.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 text-[13px] leading-[1.55] text-slate-600">
                      {nextRec.raw_text}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {/* Collapsible Context Toggle (collapsed by default) */}
            {hasNeighborContext && (
              <button
                type="button"
                aria-expanded={contextExpanded}
                onClick={() => setContextExpanded((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-medium text-blue-700 transition-colors hover:bg-blue-50/50 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquareText className="h-3.5 w-3.5" />
                  <span>
                    {contextExpanded
                      ? '收起前后对话'
                      : `查看前后对话（${neighborCount} 条）`}
                  </span>
                </span>
                {contextExpanded ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
            未找到记录 <code className="font-mono-code">{activeRecordId}</code>
          </div>
        )}

        {/* Collapsible Quick Anchor Shortcuts (collapsed by default) */}
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            aria-expanded={quickBrowseExpanded}
            onClick={() => setQuickBrowseExpanded((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-[13px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <span>常用关键原话（{quickBrowseIds.length}）</span>
            {quickBrowseExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {quickBrowseExpanded && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quickBrowseIds.map((id) => (
                <CitationChip key={id} recordId={id} />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
