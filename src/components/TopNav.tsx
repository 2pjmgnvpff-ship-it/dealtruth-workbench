'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  ChevronDown,
  FilePlus2,
  FolderKanban,
  Layers,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { WorkbenchRole } from '@/lib/types';
import {
  getRoleMeta,
  WORKBENCH_ROLES,
} from './shared/ui-helpers';

export function TopNav() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const switchRole = useWorkbenchStore((s) => s.switchRole);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const toggleDevInspector = useWorkbenchStore((s) => s.toggleDevInspector);
  const llmSettings = useWorkbenchStore((s) => s.llmSettings);
  const llmRuntimeStatus = useWorkbenchStore((s) => s.llmRuntimeStatus);
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);

  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setRoleMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setRoleMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  if (!bootstrap) return null;

  const activeRole = bootstrap.workspace.active_role;
  const activeRoleMeta = getRoleMeta(activeRole);
  const isBusy = Boolean(agentProgress?.active);

  const pendingByRole = new Map<WorkbenchRole, { pending: number; reconfirm: number }>();
  for (const t of bootstrap.colleague_tasks) {
    const r = t.assignee_id as WorkbenchRole;
    const prev = pendingByRole.get(r) ?? { pending: 0, reconfirm: 0 };
    if (t.status === 'NEEDS_RECONFIRM') prev.reconfirm += 1;
    if (t.status === 'ASSIGNED' || t.status === 'NEEDS_RECONFIRM' || t.status === 'BLOCKED') {
      prev.pending += 1;
    }
    pendingByRole.set(r, prev);
  }

  const llmConnected =
    llmSettings.provider === 'antigravity-cli'
      ? Boolean(llmRuntimeStatus?.agyAvailable)
      : Boolean(llmSettings.apiKey?.trim() || llmRuntimeStatus?.openaiConfigured);

  return (
    <header className="shrink-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1920px] items-center justify-between gap-3 px-4">
        {/* Left: Brand + View Switch + Minimal L2 Context */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setViewMode('L1')}
            className="flex shrink-0 items-center gap-2 rounded-lg pr-0.5 text-left transition-opacity hover:opacity-85 cursor-pointer"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#111827] text-white shadow-2xs">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <span className="text-[15px] font-semibold tracking-[-0.015em] text-[#111827]">
              DealTruth
            </span>
          </button>

          {/* Clean 2-View Segmented Control */}
          <div className="flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('L1')}
              data-testid="nav-view-cockpit"
              className={clsx(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-medium whitespace-nowrap transition-all cursor-pointer',
                viewMode === 'L1'
                  ? 'bg-white text-[#111827] shadow-2xs'
                  : 'text-slate-600 hover:text-[#111827]'
              )}
            >
              <FolderKanban className="h-3.5 w-3.5 shrink-0" />
              <span>商机看板</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('L2')}
              data-testid="nav-view-workspace"
              className={clsx(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-medium whitespace-nowrap transition-all cursor-pointer',
                viewMode === 'L2'
                  ? 'bg-white text-[#111827] shadow-2xs'
                  : 'text-slate-600 hover:text-[#111827]'
              )}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>商机工作台</span>
            </button>
          </div>
        </div>

        {/* Right: Single Role Switcher + Contextual Actions + L3 Dev Inspector Trigger */}
        <div className="flex shrink-0 items-center gap-2">
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setRoleMenuOpen((v) => !v)}
              data-testid="role-switcher-trigger"
              aria-expanded={roleMenuOpen}
              aria-haspopup="menu"
              className={clsx(
                'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                activeRoleMeta.accentClass
              )}
            >
              <UserCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[132px] truncate">
                {activeRoleMeta.name}
                <span className="ml-1 opacity-75">· {activeRoleMeta.shortTag}</span>
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            {roleMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-black/5 z-50"
              >
                <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
                  <div className="text-sm font-semibold text-[#111827]">切换视角</div>
                </div>
                <div className="divide-y divide-slate-100 py-1">
                  {WORKBENCH_ROLES.map((item) => {
                    const counts = pendingByRole.get(item.role);
                    const isSelected = item.role === activeRole;
                    return (
                      <button
                        key={item.role}
                        type="button"
                        role="menuitem"
                        data-testid={`role-option-${item.role}`}
                        onClick={() => {
                          void switchRole(item.role);
                          setRoleMenuOpen(false);
                        }}
                        className={clsx(
                          'flex w-full items-start justify-between gap-2 px-4 py-2.5 text-left transition-colors cursor-pointer',
                          isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium text-[#111827]">
                              {item.name}
                            </span>
                            <span className="text-xs text-slate-500">{item.shortTag}</span>
                            {item.isCrossOppRole && (
                              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                                独立商机
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                            {item.scopeNote}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {isSelected && (
                            <span className="rounded bg-blue-600 px-1.5 py-0.5 text-xs font-medium text-white">
                              当前
                            </span>
                          )}
                          {counts && counts.reconfirm > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 tabular-nums">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                              {counts.reconfirm} 重确认
                            </span>
                          )}
                          {counts && counts.reconfirm === 0 && counts.pending > 0 && (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700 tabular-nums">
                              {counts.pending} 待办
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => setModalOpen('ingestModalOpen', true)}
            data-testid="open-ingest-modal"
            title={
              viewMode === 'L1'
                ? '智能收件箱：自动识别新沟通记录并路由至归属商机'
                : '录入新沟通记录并分析变更影响'
            }
            className="flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-[13px] font-medium text-white shadow-2xs transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>录入记录</span>
          </button>

          {viewMode === 'L2' && (
            <button
              type="button"
              onClick={() => setModalOpen('progressionModalOpen', true)}
              data-testid="open-progression-modal"
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden sm:inline">登记进展</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleDevInspector}
            data-testid="open-dev-inspector"
            aria-label="打开引擎诊断与评审工具"
            title="打开引擎诊断与评审工具（执行轨迹、模型配置、快照与重置 · 快捷键 Cmd+. / Ctrl+.）"
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900 cursor-pointer"
          >
            <span
              className={clsx(
                'h-1.5 w-1.5 rounded-full shrink-0',
                llmConnected ? 'bg-emerald-500' : 'bg-amber-400'
              )}
            />
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
            <span className="hidden md:inline">引擎诊断</span>
            <kbd className="font-mono-code hidden rounded border border-slate-200 bg-white px-1 py-0.5 text-[11px] leading-none text-slate-500 lg:inline">
              ⌘.
            </kbd>
          </button>
        </div>
      </div>
    </header>
  );
}
