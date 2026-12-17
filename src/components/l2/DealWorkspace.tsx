'use client';

import React, { useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import {
  ClipboardList,
  FileSearch,
  GitBranch,
  PanelLeft,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { useWorkbenchStore, type L2Tab } from '@/store/workbench-store';
import { useIsWideViewport } from '../shared/useIsWideViewport';
import { AccessibleDialog } from '../shared/AccessibleDialog';
import { LeftRail } from './LeftRail';
import { TabAudit } from './TabAudit';
import { TabPlaybook } from './TabPlaybook';
import { TabChanges } from './TabChanges';
import { TabTasks } from './TabTasks';
import { TabHandoff } from './TabHandoff';
import { RightDrawer } from './RightDrawer';

const TAB_SHORTCUT_ORDER: L2Tab[] = ['audit', 'playbook', 'changes', 'tasks', 'handoff'];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function DealWorkspace() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const activeTab = useWorkbenchStore((s) => s.activeTab);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const evidenceDrawerOpen = useWorkbenchStore((s) => s.evidenceDrawerOpen);
  const setEvidenceDrawerOpen = useWorkbenchStore((s) => s.setEvidenceDrawerOpen);
  const leftDrawerOpen = useWorkbenchStore((s) => s.leftDrawerOpen);
  const setLeftDrawerOpen = useWorkbenchStore((s) => s.setLeftDrawerOpen);
  const resolvedClaimIds = useWorkbenchStore((s) => s.resolvedClaimIds);

  const isWideViewport = useIsWideViewport(1280);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const activeOppId = bootstrap?.workspace.active_opp_id;

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab, activeOppId]);

  // P2-7: Workspace keyboard shortcuts ('[' toggle right evidence rail, '1'-'5' switch tabs)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;

      const state = useWorkbenchStore.getState();
      if (
        state.ingestModalOpen ||
        state.progressionModalOpen ||
        state.crossDealDrawerOpen ||
        state.devInspectorOpen ||
        state.feishuPreviewTaskId ||
        state.quickAuditOppId
      ) {
        return;
      }

      if (e.key === '[') {
        e.preventDefault();
        state.setEvidenceDrawerOpen(!state.evidenceDrawerOpen);
        return;
      }

      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const nextTab = TAB_SHORTCUT_ORDER[idx];
        if (nextTab) {
          e.preventDefault();
          state.setActiveTab(nextTab);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!bootstrap) return null;

  const unresolvedConflictCount = bootstrap.active_dossier.claims.filter(
    (c) => c.evidence_grade === 'L4' && !resolvedClaimIds.includes(c.claim_id)
  ).length;
  const moduleCount = bootstrap.current_playbook?.deliverable_modules.length ?? 0;
  const pendingChangeCount = bootstrap.change_events.filter(
    (c) => c.applied_status === 'PENDING_REVIEW'
  ).length;
  const reconfirmTaskCount = bootstrap.colleague_tasks.filter(
    (t) => t.status === 'NEEDS_RECONFIRM'
  ).length;

  const tabs: Array<{
    id: L2Tab;
    label: string;
    icon: React.ReactNode;
    badge?: string;
    compactBadge?: string;
    badgeTone?: 'amber' | 'neutral';
  }> = [
    {
      id: 'audit',
      label: '证据体检',
      icon: <FileSearch className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />,
      badge: unresolvedConflictCount > 0 ? `${unresolvedConflictCount}` : undefined,
      compactBadge: unresolvedConflictCount > 0 ? `${unresolvedConflictCount}` : undefined,
      badgeTone: 'neutral',
    },
    {
      id: 'playbook',
      label: '方案与话术',
      icon: <Sparkles className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />,
      badge: moduleCount > 0 ? `${moduleCount}` : undefined,
      compactBadge: moduleCount > 0 ? `${moduleCount}` : undefined,
      badgeTone: 'neutral',
    },
    {
      id: 'changes',
      label: '变更影响',
      icon: <GitBranch className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />,
      badge:
        pendingChangeCount > 0
          ? `${pendingChangeCount} 待审`
          : bootstrap.change_events.length > 0
            ? `${bootstrap.change_events.length}`
            : undefined,
      compactBadge:
        pendingChangeCount > 0
          ? `${pendingChangeCount}`
          : bootstrap.change_events.length > 0
            ? `${bootstrap.change_events.length}`
            : undefined,
      badgeTone: pendingChangeCount > 0 ? 'amber' : 'neutral',
    },
    {
      id: 'tasks',
      label: '协办与进展',
      icon: <ClipboardList className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />,
      badge:
        reconfirmTaskCount > 0
          ? `${reconfirmTaskCount} 待认`
          : bootstrap.colleague_tasks.length > 0
            ? `${bootstrap.colleague_tasks.length}`
            : undefined,
      compactBadge:
        reconfirmTaskCount > 0
          ? `${reconfirmTaskCount}`
          : bootstrap.colleague_tasks.length > 0
            ? `${bootstrap.colleague_tasks.length}`
            : undefined,
      badgeTone: reconfirmTaskCount > 0 ? 'amber' : 'neutral',
    },
    {
      id: 'handoff',
      label: '30 秒交接',
      icon: <Timer className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />,
    },
  ];

  const badgeToneClass = {
    amber: 'bg-amber-100 text-amber-800',
    neutral: 'bg-slate-200/80 text-slate-700',
  };

  return (
    <div className="relative mx-auto flex h-full min-h-0 w-full max-w-[1920px] overflow-hidden">
      {/* Left Rail: Attio-style 272px attribute & radar rail on >=1024px */}
      <div className="hidden h-full w-[272px] shrink-0 overflow-hidden border-r border-slate-200 bg-white lg:block">
        <LeftRail />
      </div>

      {/* Center Execution Canvas */}
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-[#F8F9FB]">
        {/* Unified Primary Tab Bar — tightly tuned so 900px shows all 5 tabs including "30 秒交接" cleanly */}
        <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-3 py-2.5 lg:gap-2 lg:px-5">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto lg:gap-1.5">
            {/* P0-4: <1024px Left Overview Drawer Trigger */}
            <button
              type="button"
              data-testid="open-left-drawer-mobile"
              onClick={() => setLeftDrawerOpen(true)}
              aria-label="打开商机概览与干系人抽屉"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100 hover:text-[#111827] lg:hidden cursor-pointer"
            >
              <PanelLeft className="h-3.5 w-3.5 shrink-0 text-slate-600" />
              <span>商机概览</span>
            </button>

            <nav aria-label="商机工作台主标签" className="flex items-center gap-0.5 lg:gap-1">
              {tabs.map((tab, idx) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    data-testid={`l2-tab-${tab.id}`}
                    aria-current={active ? 'page' : undefined}
                    title={`${tab.label}（快捷键 ${idx + 1}）`}
                    className={clsx(
                      'flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium whitespace-nowrap transition-all lg:gap-1.5 lg:px-3 lg:text-sm cursor-pointer',
                      active
                        ? 'bg-[#111827] text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-[#111827]'
                    )}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {tab.badge && (
                      <span
                        className={clsx(
                          'tabular-nums shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium leading-none',
                          active
                            ? 'bg-white/20 text-white'
                            : badgeToneClass[tab.badgeTone || 'neutral']
                        )}
                      >
                        <span className="lg:hidden">{tab.compactBadge ?? tab.badge}</span>
                        <span className="hidden lg:inline">{tab.badge}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* On-demand Evidence Drawer Toggle (P2-5: strictly 1 Lucide icon, no double icons) */}
          <button
            type="button"
            data-testid="toggle-evidence-drawer"
            onClick={() => setEvidenceDrawerOpen(!evidenceDrawerOpen)}
            aria-label={evidenceDrawerOpen ? '收起原文证据面板' : '展开原文证据面板'}
            title="展开或收起原文证据（快捷键 [）"
            className={clsx(
              'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors lg:gap-1.5 lg:px-3 lg:text-[13px] cursor-pointer',
              evidenceDrawerOpen
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            )}
          >
            {evidenceDrawerOpen ? (
              <PanelRightClose className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />
            )}
            <span className="hidden sm:inline">
              {evidenceDrawerOpen ? '收起原文' : '原文证据'}
            </span>
          </button>
        </div>

        {/* Center Scrollable Content */}
        <div ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <div className="mx-auto max-w-[1040px]">
            {activeTab === 'audit' && <TabAudit />}
            {activeTab === 'playbook' && <TabPlaybook />}
            {activeTab === 'changes' && <TabChanges />}
            {activeTab === 'tasks' && <TabTasks />}
            {activeTab === 'handoff' && <TabHandoff />}
          </div>
        </div>
      </main>

      {/* P0-4: Responsive Left Overview Drawer on < 1024px */}
      <AccessibleDialog
        open={leftDrawerOpen}
        onClose={() => setLeftDrawerOpen(false)}
        variant="drawer"
        side="left"
        sizeClass="max-w-[300px]"
        ariaLabel="商机概览与干系人"
        dataTestId="mobile-left-drawer"
        zIndexClass="z-40"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <span className="text-sm font-semibold text-[#111827]">商机概览与干系人</span>
          <button
            type="button"
            aria-label="关闭商机概览抽屉"
            onClick={() => setLeftDrawerOpen(false)}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <LeftRail onNavigateClose={() => setLeftDrawerOpen(false)} />
        </div>
      </AccessibleDialog>

      {/* Right Column: On-Demand Inline Evidence Panel on >= 1280px */}
      {isWideViewport && evidenceDrawerOpen && (
        <div className="h-full w-[388px] shrink-0 overflow-hidden border-l border-slate-200 bg-white">
          <RightDrawer />
        </div>
      )}

      {/* Responsive Overlay Sheet on < 1280px */}
      {!isWideViewport && (
        <AccessibleDialog
          open={evidenceDrawerOpen}
          onClose={() => setEvidenceDrawerOpen(false)}
          variant="drawer"
          side="right"
          sizeClass="max-w-md"
          ariaLabel="原文证据抽屉"
          dataTestId="evidence-overlay-sheet"
          zIndexClass="z-40"
        >
          <RightDrawer />
        </AccessibleDialog>
      )}
    </div>
  );
}
