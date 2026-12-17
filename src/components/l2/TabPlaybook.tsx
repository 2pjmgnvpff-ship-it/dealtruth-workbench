'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import { Plus, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { DeliverableId, PremiseId } from '@/lib/types';
import {
  ALL_DELIVERABLE_IDS,
  ALL_PREMISE_IDS,
  DELIVERABLE_META,
  PREMISE_META,
} from '@/lib/dependency-graph';
import { polishBusinessText } from '@/lib/text-polish';
import { PlaybookClientTools } from './PlaybookClientTools';
import { PlaybookModuleCard } from './PlaybookModuleCard';
import { PlaybookTasksTable } from './PlaybookTasksTable';

function PlaybookSkeleton() {
  return (
    <div data-testid="playbook-skeleton" className="space-y-6 pb-8 animate-pulse">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-5 w-32 rounded bg-slate-200" />
            <div className="h-8 w-24 rounded-lg bg-slate-200" />
          </div>
          <div className="h-3.5 w-44 rounded bg-slate-100" />
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="h-3.5 w-full rounded bg-slate-100" />
            <div className="h-3.5 w-11/12 rounded bg-slate-100" />
            <div className="h-3.5 w-4/5 rounded bg-slate-100" />
            <div className="h-3.5 w-9/12 rounded bg-slate-100" />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-5 w-36 rounded bg-slate-200" />
            <div className="h-8 w-28 rounded-lg bg-slate-200" />
          </div>
          <div className="space-y-3 border-t border-slate-100 pt-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3">
                <div className="h-4 w-3/5 rounded bg-slate-100" />
                <div className="h-4 w-20 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="h-5 w-32 rounded bg-slate-200" />
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-2.5"
          >
            <div className="h-5 w-52 rounded bg-slate-200" />
            <div className="h-3.5 w-full rounded bg-slate-100" />
            <div className="h-3.5 w-3/4 rounded bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TabPlaybook() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const runPlaybookOrchestration = useWorkbenchStore((s) => s.runPlaybookOrchestration);
  const savePlaybookModuleEdits = useWorkbenchStore((s) => s.savePlaybookModuleEdits);
  const publishColleagueTasks = useWorkbenchStore((s) => s.publishColleagueTasks);
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);

  const [addingModule, setAddingModule] = useState(false);
  const [newModId, setNewModId] = useState<DeliverableId>('D4');
  const [newModTitle, setNewModTitle] = useState('');
  const [newModContent, setNewModContent] = useState('');
  const [newModPremises, setNewModPremises] = useState<PremiseId[]>(['P3', 'P6']);
  const [savingNew, setSavingNew] = useState(false);

  if (!bootstrap) return null;

  // P2-8: Render content skeleton while Agent 2 is generating playbook
  if (agentProgress?.active && agentProgress.targetKind === 'playbook') {
    return <PlaybookSkeleton />;
  }

  const wsId = bootstrap.workspace.workspace_id;
  const playbook = bootstrap.current_playbook;
  const opp101Tasks = bootstrap.colleague_tasks.filter((t) => t.opportunity_id === 'OPP-101');

  if (!playbook) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-700">
          <Sparkles className="h-6 w-6" />
        </div>
        <h2 className="dt-tab-title mt-4 text-[#111827]">尚未生成推进方案</h2>
        <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
          一键生成对客礼貌话术、11-19 共同推进清单（MAP）及同事协办草稿
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            返回体检
          </button>
          <button
            type="button"
            disabled={Boolean(agentProgress?.active)}
            onClick={() => void runPlaybookOrchestration()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white shadow-2xs hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            <span>生成推进方案与话术</span>
          </button>
        </div>
      </div>
    );
  }

  const existingIds = new Set(playbook.deliverable_modules.map((m) => m.module_id));
  const availableNewIds = ALL_DELIVERABLE_IDS.filter((id) => !existingIds.has(id));
  const summary = playbook.citation_check_summary;

  const handleAddModule = async () => {
    if (!newModTitle.trim() || !newModContent.trim() || newModPremises.length === 0) return;
    setSavingNew(true);
    const ok = await savePlaybookModuleEdits({
      add_modules: [
        {
          module_id: newModId,
          title: newModTitle.trim(),
          content_md: newModContent.trim(),
          depends_on_premises: newModPremises,
        },
      ],
    });
    setSavingNew(false);
    if (ok) {
      setAddingModule(false);
      setNewModTitle('');
      setNewModContent('');
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* 1. AE Immediate Actionable Value: Client Outreach + MAP */}
      <PlaybookClientTools playbook={playbook} />

      {/* 2. Playbook Modules Section */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[18px] font-semibold text-[#111827]">推进方案模块</h2>
            <span className="font-mono-code text-xs text-slate-500">{playbook.version}</span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>
                已核验 {summary.valid_refs}/{summary.total_refs}
              </span>
            </span>
          </div>

          {availableNewIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = availableNewIds[0];
                setNewModId(first);
                setNewModTitle(DELIVERABLE_META[first].title);
                setNewModPremises(DELIVERABLE_META[first].default_premises);
                setAddingModule((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增模块</span>
            </button>
          )}
        </div>

        {summary.guardrail_violations.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-950">
            {summary.guardrail_violations.map((v, i) => (
              <span key={i} className="mr-2">
                {polishBusinessText(v.message)}
              </span>
            ))}
          </div>
        )}

        {/* Optional Add Module Inline Form */}
        {addingModule && availableNewIds.length > 0 && (
          <div className="space-y-3.5 rounded-xl border border-blue-200 bg-blue-50/35 p-5">
            <div className="flex items-center justify-between">
              <span className="dt-focal text-blue-950">新增方案模块</span>
              <button
                type="button"
                aria-label="收起新增模块表单"
                onClick={() => setAddingModule(false)}
                className="rounded p-1 text-slate-500 hover:bg-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={newModId}
                aria-label="模块编号"
                onChange={(e) => {
                  const id = e.target.value as DeliverableId;
                  setNewModId(id);
                  setNewModTitle(DELIVERABLE_META[id].title);
                  setNewModPremises(DELIVERABLE_META[id].default_premises);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {availableNewIds.map((id) => (
                  <option key={id} value={id}>
                    {id} · {DELIVERABLE_META[id].title}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newModTitle}
                onChange={(e) => setNewModTitle(e.target.value)}
                placeholder="模块标题"
                className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {ALL_PREMISE_IDS.map((p) => {
                const active = newModPremises.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setNewModPremises((prev) =>
                        prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
                      )
                    }
                    className={clsx(
                      'rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer',
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600'
                    )}
                  >
                    {PREMISE_META[p]?.label || p}
                  </button>
                );
              })}
            </div>
            <textarea
              rows={3}
              value={newModContent}
              onChange={(e) => setNewModContent(e.target.value)}
              placeholder="输入模块具体方案内容..."
              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm leading-6"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingModule(false)}
                className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-white cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingNew || !newModContent.trim() || newModPremises.length === 0}
                onClick={() => void handleAddModule()}
                className="rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                保存模块
              </button>
            </div>
          </div>
        )}

        <div className="space-y-3">
          {playbook.deliverable_modules.map((mod) => (
            <PlaybookModuleCard
              key={mod.module_id}
              mod={mod}
              wsId={wsId}
              onSave={(moduleId, title, contentMd) =>
                savePlaybookModuleEdits({
                  updates: [{ module_id: moduleId, title, content_md: contentMd }],
                })
              }
            />
          ))}
        </div>
      </section>

      {/* 3. Structured Colleague Tasks Table */}
      <PlaybookTasksTable
        tasks={opp101Tasks}
        defaultModuleId={playbook.deliverable_modules[0]?.module_id ?? 'D1'}
        onPublish={(publish, tasks) =>
          publishColleagueTasks({ opportunity_id: 'OPP-101', publish, tasks })
        }
      />
    </div>
  );
}
