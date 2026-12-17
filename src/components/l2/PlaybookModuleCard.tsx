'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Loader2,
  PencilLine,
  ShieldCheck,
} from 'lucide-react';
import {
  clearModuleDraft,
  loadModuleDraft,
  saveModuleDraft,
} from '@/store/workbench-store';
import type { DeliverableId, DeliverableModule } from '@/lib/types';
import { PREMISE_META } from '@/lib/dependency-graph';
import { polishBusinessText, stripModuleCodeFromTitle } from '@/lib/text-polish';
import { truncatePreview } from '../shared/summary-helpers';
import { CitationChip } from '../shared/CitationChip';

interface PlaybookModuleCardProps {
  mod: DeliverableModule;
  wsId: string;
  onSave: (moduleId: DeliverableId, title: string, contentMd: string) => Promise<boolean>;
}

export function PlaybookModuleCard({ mod, wsId, onSave }: PlaybookModuleCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(mod.title);
  const [editContent, setEditContent] = useState(mod.content_md);
  const [saving, setSaving] = useState(false);
  const [draftSavedFlag, setDraftSavedFlag] = useState(false);
  const draftTimerRef = useRef<number | null>(null);

  const { cleanTitle, extractedRef } = stripModuleCodeFromTitle(mod.title);

  useEffect(() => {
    if (!isEditing || !wsId) return;
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      saveModuleDraft(wsId, mod.module_id, editContent);
      setDraftSavedFlag(true);
    }, 500);
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    };
  }, [editContent, isEditing, mod.module_id, wsId]);

  const startEdit = () => {
    const savedDraft = wsId ? loadModuleDraft(wsId, mod.module_id) : null;
    setEditTitle(cleanTitle);
    setEditContent(savedDraft && savedDraft !== mod.content_md ? savedDraft : mod.content_md);
    setDraftSavedFlag(Boolean(savedDraft && savedDraft !== mod.content_md));
    setExpanded(true);
    setIsEditing(true);
  };

  const handleSave = async () => {
    if (!editContent.trim()) return;
    setSaving(true);
    const ok = await onSave(mod.module_id, editTitle.trim() || cleanTitle, editContent.trim());
    setSaving(false);
    if (ok) {
      setIsEditing(false);
      setDraftSavedFlag(false);
    }
  };

  return (
    <article
      data-testid={`playbook-module-${mod.module_id}`}
      className={clsx(
        'overflow-hidden rounded-xl border bg-white p-5 shadow-2xs transition-all',
        mod.status === 'INVALIDATED'
          ? 'border-amber-300'
          : mod.user_edited
            ? 'border-blue-300'
            : 'border-slate-200/90'
      )}
    >
      {/* Header: Demoted internal module_id to muted grey text; stripped artifact codes from title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="dt-focal text-[#111827]">{cleanTitle}</h3>
          <span
            title={`方案模块编号 ${mod.module_id}`}
            className="font-mono-code text-xs text-slate-500"
          >
            {mod.module_id}
          </span>
          {mod.user_edited && (
            <span
              data-testid={`module-user-edited-badge-${mod.module_id}`}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-0.5 text-xs font-medium text-white"
            >
              <PencilLine className="h-3 w-3" />
              <span>已修订</span>
            </span>
          )}
          {mod.status === 'REVISED' && (
            <span
              title={mod.last_change_id ? `关联变更 ${mod.last_change_id}` : undefined}
              className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
            >
              已同步更新
            </span>
          )}
          {mod.status === 'INVALIDATED' && (
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
              待修订
            </span>
          )}
        </div>

        {!isEditing && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-expanded={expanded}
              title={expanded ? '收起方案详情' : '展开方案详情'}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-[#111827] cursor-pointer"
            >
              <span>{expanded ? '收起' : '详情'}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={startEdit}
              data-testid={`edit-module-btn-${mod.module_id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>编辑</span>
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      {isEditing ? (
        <div className="mt-4 space-y-3 rounded-xl border border-blue-200 bg-blue-50/25 p-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">模块标题</label>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-[#111827] focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600">方案正文</label>
              {draftSavedFlag && (
                <span className="text-xs text-blue-700">草稿已自动暂存</span>
              )}
            </div>
            <textarea
              rows={5}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              data-testid={`edit-module-textarea-${mod.module_id}`}
              className="w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm leading-[1.65] text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (wsId) clearModuleDraft(wsId, mod.module_id);
                setIsEditing(false);
                setDraftSavedFlag(false);
              }}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-white cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving || !editContent.trim()}
              onClick={() => void handleSave()}
              data-testid={`save-module-btn-${mod.module_id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>保存</span>
            </button>
          </div>
        </div>
      ) : expanded ? (
        <div className="mt-4 space-y-3.5 border-t border-slate-100 pt-4">
          <div className="text-sm leading-[1.7] text-slate-800 whitespace-pre-wrap">
            {polishBusinessText(mod.content_md)}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {mod.depends_on_premises.map((p) => (
              <span
                key={p}
                title={PREMISE_META[p]?.description}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
              >
                {PREMISE_META[p]?.label || p}
              </span>
            ))}
            {extractedRef && (
              <span className="font-mono-code text-xs text-slate-500">
                · 对应底稿 {extractedRef}
              </span>
            )}
          </div>

          {mod.capability_guardrails.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50/45 px-3 py-2 text-xs text-emerald-900">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>{mod.capability_guardrails.map((g) => polishBusinessText(g)).join(' · ')}</span>
            </div>
          )}

          {mod.source_refs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {mod.source_refs.map((ref, idx) => (
                <CitationChip
                  key={`${mod.module_id}-${ref.record_id}-${idx}`}
                  recordId={ref.record_id}
                  quoteExcerpt={ref.quote_excerpt}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2.5 text-sm leading-[1.6] text-slate-600">
          {truncatePreview(mod.content_md, 88)}
        </p>
      )}
    </article>
  );
}
