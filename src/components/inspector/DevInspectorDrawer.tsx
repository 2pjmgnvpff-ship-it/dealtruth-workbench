'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Database,
  Keyboard,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useWorkbenchStore, type DevInspectorTab } from '@/store/workbench-store';
import { formatShortTime } from '../shared/ui-helpers';
import { AccessibleDialog } from '../shared/AccessibleDialog';
import { InspectorTracesTab } from './InspectorTracesTab';
import { InspectorModelTab } from './InspectorModelTab';
import { InspectorSnapshotTab } from './InspectorSnapshotTab';

const KEYBOARD_SHORTCUTS = [
  { keys: '⌘. / Ctrl+.', desc: '开关引擎诊断抽屉' },
  { keys: 'J / K', desc: '商机看板上下切行' },
  { keys: 'Enter', desc: '进入选中商机或快报' },
  { keys: '1 – 5', desc: '工作台切换 5 个标签页' },
  { keys: '[', desc: '工作台展开/收起原文栏' },
  { keys: 'Esc', desc: '关闭当前弹窗或抽屉' },
];

export function DevInspectorDrawer() {
  const open = useWorkbenchStore((s) => s.devInspectorOpen);
  const setDevInspectorOpen = useWorkbenchStore((s) => s.setDevInspectorOpen);
  const activeTab = useWorkbenchStore((s) => s.devInspectorTab);
  const setActiveTab = useWorkbenchStore((s) => s.setDevInspectorTab);
  const traceCount = useWorkbenchStore((s) => s.bootstrap?.execution_traces.length ?? 0);
  const workspaceNowIso = useWorkbenchStore((s) => s.bootstrap?.workspace_now_iso);
  const clockMode = useWorkbenchStore((s) => s.clockMode);
  const setClockMode = useWorkbenchStore((s) => s.setClockMode);

  const [shortcutsExpanded, setShortcutsExpanded] = useState(true);

  const tabs: Array<{ id: DevInspectorTab; label: string; icon: React.ReactNode; count?: number }> = [
    {
      id: 'traces',
      label: 'Agent 执行轨迹',
      icon: <Activity className="h-4 w-4" />,
      count: traceCount,
    },
    {
      id: 'model',
      label: '真模型配置',
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      id: 'snapshot',
      label: '演示快照与重置',
      icon: <Database className="h-4 w-4" />,
    },
  ];

  return (
    <AccessibleDialog
      open={open}
      onClose={() => setDevInspectorOpen(false)}
      variant="drawer"
      sizeClass="max-w-2xl"
      ariaLabel="引擎诊断与评审工具"
      dataTestId="dev-inspector-drawer"
      dataDevInspector
      zIndexClass="z-50"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/85 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-[#111827] text-white">
            <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-semibold text-[#111827]">引擎诊断与评审工具</h2>
              <kbd className="font-mono-code rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-600">
                ⌘. / Ctrl+.
              </kbd>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              执行轨迹、模型通道、时间基准与快照隔离面板
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭引擎诊断抽屉"
          onClick={() => setDevInspectorOpen(false)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* P0-3: Demo Clock / Realtime Clock Switcher */}
      <div
        data-testid="demo-clock-control"
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/50 px-6 py-2.5"
      >
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Clock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          <span className="font-medium text-slate-800">时间基准</span>
          <span
            data-testid="demo-clock-now-label"
            className="font-mono-code text-slate-500"
          >
            {clockMode === 'demo'
              ? `演示时钟 · ${workspaceNowIso ? formatShortTime(workspaceNowIso) : '11-18 18:02'}`
              : `真实时钟 · ${workspaceNowIso ? formatShortTime(workspaceNowIso) : '实时'}`}
          </span>
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
          <button
            type="button"
            data-testid="clock-mode-demo"
            onClick={() => void setClockMode('demo')}
            className={clsx(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
              clockMode === 'demo'
                ? 'bg-[#111827] text-white'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            演示时钟 (11-18)
          </button>
          <button
            type="button"
            data-testid="clock-mode-realtime"
            onClick={() => void setClockMode('realtime')}
            className={clsx(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
              clockMode === 'realtime'
                ? 'bg-[#111827] text-white'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            真实时钟
          </button>
        </div>
      </div>

      {/* 3 Clean Tabs */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-slate-200 bg-white px-6 py-2.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`inspector-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-[#111827] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#111827]'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={clsx(
                    'tabular-nums rounded px-1.5 py-0.5 text-xs',
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-6">
        {activeTab === 'traces' && <InspectorTracesTab />}
        {activeTab === 'model' && <InspectorModelTab />}
        {activeTab === 'snapshot' && <InspectorSnapshotTab />}
      </div>

      {/* P2-7: Keyboard Shortcuts Reference */}
      <div
        data-testid="keyboard-shortcuts-guide"
        className="shrink-0 border-t border-slate-200 bg-slate-50/80 px-6 py-3"
      >
        <button
          type="button"
          aria-expanded={shortcutsExpanded}
          onClick={() => setShortcutsExpanded((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className="h-3.5 w-3.5 text-slate-500" />
            <span>键盘快捷键速查</span>
          </span>
          {shortcutsExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
          )}
        </button>

        {shortcutsExpanded && (
          <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {KEYBOARD_SHORTCUTS.map((sc) => (
              <div key={sc.keys} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">{sc.desc}</span>
                <kbd className="font-mono-code shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-700">
                  {sc.keys}
                </kbd>
              </div>
            ))}
          </div>
        )}
      </div>
    </AccessibleDialog>
  );
}
