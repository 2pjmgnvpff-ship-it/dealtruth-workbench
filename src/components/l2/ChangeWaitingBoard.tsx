'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Users } from 'lucide-react';
import {
  buildMergedWaitingList,
  polishBusinessText,
  type UnifiedWaitingItem,
} from '../shared/ui-helpers';

export { buildMergedWaitingList, type UnifiedWaitingItem };

export function ChangeWaitingBoard({ items }: { items: UnifiedWaitingItem[] }) {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  if (items.length === 0) return null;

  const internalWaiting = items.filter((w) => w.side === 'INTERNAL');
  const clientWaiting = items.filter((w) => w.side === 'CLIENT');

  const toggle = (key: string) =>
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <section
      data-testid="merged-waiting-board"
      className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs"
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h3 className="dt-focal flex items-center gap-2 text-[#111827]">
          <Users className="h-4 w-4 text-amber-700" />
          <span>待确认清单</span>
        </h3>
        <span className="tabular-nums rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
          {items.length} 项
        </span>
      </div>

      <div className="divide-y divide-slate-100">
        {internalWaiting.length > 0 && (
          <div className="p-5">
            <div className="mb-3 text-[13px] font-medium text-slate-600">
              内部重确认 · {internalWaiting.length} 人
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {internalWaiting.map((w) => {
                const expanded = Boolean(expandedKeys[w.key]);
                return (
                  <div key={w.key} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#111827]">
                          {w.personName}
                        </span>
                        <span className="text-xs text-slate-500">{w.role}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-code text-xs text-amber-800">
                          {w.dueAt.length >= 10 ? w.dueAt.slice(5) : w.dueAt}
                        </span>
                        {w.reason && (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => toggle(w.key)}
                            className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <span>{expanded ? '收起' : '原因'}</span>
                            {expanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-sm leading-6 text-slate-700">
                      {polishBusinessText(w.waitingFor)}
                    </p>
                    {expanded && w.reason && (
                      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700">
                        {polishBusinessText(w.reason)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {clientWaiting.length > 0 && (
          <div className="p-5">
            <div className="mb-3 text-[13px] font-medium text-slate-600">
              客户待回执 · {clientWaiting.length} 项
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {clientWaiting.map((w) => (
                <div key={w.key} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#111827]">{w.personName}</span>
                      <span className="text-xs text-slate-500">{w.role}</span>
                    </div>
                    <span className="font-mono-code text-xs text-slate-500">
                      {w.dueAt.length >= 10 ? w.dueAt.slice(5) : w.dueAt}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-6 text-slate-700">
                    {polishBusinessText(w.waitingFor)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
