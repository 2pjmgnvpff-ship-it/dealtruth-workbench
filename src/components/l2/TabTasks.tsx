'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileCheck2,
  Loader2,
  Lock,
  MessageSquareShare,
  Shield,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { ColleagueTask } from '@/lib/types';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';
import {
  formatShortTime,
  getRoleMeta,
  PROOF_TYPE_LABELS,
} from '../shared/ui-helpers';
import { TaskStatusBadge } from '../shared/Badge';
import { CitationChip } from '../shared/CitationChip';

export function TabTasks() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const updateColleagueTask = useWorkbenchStore((s) => s.updateColleagueTask);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab);
  const setFeishuPreviewTaskId = useWorkbenchStore((s) => s.setFeishuPreviewTaskId);

  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});

  if (!bootstrap) return null;

  const activeRole = bootstrap.workspace.active_role;
  const activeRoleMeta = getRoleMeta(activeRole);
  const allTasks = bootstrap.colleague_tasks;

  const isColleagueFocus =
    activeRole === 'S-02' ||
    activeRole === 'S-03' ||
    activeRole === 'S-04' ||
    activeRole === 'S-05';

  const visibleTasks = isColleagueFocus
    ? allTasks.filter((t) => t.assignee_id === activeRole)
    : allTasks;

  // P1-6: Group into Pending vs Confirmed
  const pendingTasks = visibleTasks.filter((t) => t.status !== 'CONFIRMED');
  const confirmedTasks = visibleTasks.filter((t) => t.status === 'CONFIRMED');

  const progressions = bootstrap.progression_records;

  const toggleExpand = (taskId: string) => {
    setExpandedTaskIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const handleTaskAction = async (
    task: ColleagueTask,
    nextStatus: 'CONFIRMED' | 'BLOCKED'
  ) => {
    setBusyTaskId(task.task_id);
    const fb =
      feedbackDrafts[task.task_id] !== undefined
        ? feedbackDrafts[task.task_id]
        : task.colleague_feedback ?? '';
    await updateColleagueTask(task.task_id, {
      status: nextStatus,
      colleague_feedback:
        fb.trim() ||
        (nextStatus === 'CONFIRMED'
          ? '已核对交付边界并确认承接。'
          : '存在前置条件待对齐，暂缓确认。'),
    });
    setBusyTaskId(null);
  };

  const renderTaskRow = (task: ColleagueTask) => {
    const isReconfirm = task.status === 'NEEDS_RECONFIRM';
    const isOpp102 = task.opportunity_id !== 'OPP-101';
    const canSignTask = activeRole === task.assignee_id;
    const isExpanded = Boolean(expandedTaskIds[task.task_id]);

    const currentFeedback =
      feedbackDrafts[task.task_id] !== undefined
        ? feedbackDrafts[task.task_id]
        : task.colleague_feedback ?? '';
    const isBusy = busyTaskId === task.task_id;
    const shortDue = task.due_at.length >= 10 ? task.due_at.slice(5) : task.due_at;

    return (
      <article
        key={task.task_id}
        data-testid={`colleague-task-card-${task.task_id}`}
        className="transition-colors hover:bg-slate-50/60"
      >
        {/* P1-6: Single-Line Compact Row */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => toggleExpand(task.task_id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleExpand(task.task_id);
            }
          }}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {isOpp102 && (
              <span className="font-mono-code shrink-0 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                {task.opportunity_id}
              </span>
            )}
            <span
              title={`${polishHeadline(task.title)}（${task.task_id}）`}
              className="min-w-0 truncate text-sm font-semibold text-[#111827]"
            >
              {polishHeadline(task.title)}
            </span>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <span className="text-[13px] text-slate-600">
              {task.assignee_name}
            </span>
            <span className="font-mono-code tabular-nums text-xs text-slate-500">
              截止 {shortDue}
            </span>
            <TaskStatusBadge status={task.status} />

            {canSignTask ? (
              <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                {isExpanded ? '收起' : '签认'}
              </span>
            ) : (
              <div className="flex items-center gap-1.5">
                <span
                  data-testid={`readonly-task-guard-${task.task_id}`}
                  title={`仅 ${task.assignee_name} 本人可签认`}
                  aria-label={`仅 ${task.assignee_name} 本人可签认`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                >
                  <Lock className="h-3.5 w-3.5" />
                </span>
                <button
                  type="button"
                  data-testid={`preview-feishu-card-${task.task_id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFeishuPreviewTaskId(task.task_id);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                >
                  <MessageSquareShare className="h-3.5 w-3.5" />
                  <span>飞书卡片</span>
                </button>
              </div>
            )}

            <span className="text-slate-500">
              {isExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </div>
        </div>

        {/* Expanded Detail Area (Deliverable, Reconfirm Reason, Dependencies, Self-Sign Form) */}
        {isExpanded && (
          <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>
                责任人：{task.assignee_name}（{task.assignee_role}）
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-mono-code text-slate-500">{task.task_id}</span>
              <span className="text-slate-300">·</span>
              <span className="font-mono-code">
                {task.confirmed_at
                  ? `确认于 ${formatShortTime(task.confirmed_at)}`
                  : `创建于 ${formatShortTime(task.created_at)}`}
              </span>
            </div>

            {isReconfirm && task.reconfirm_reason && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[13px] leading-5 text-amber-950">
                <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>{polishBusinessText(task.reconfirm_reason)}</span>
              </div>
            )}

            <div className="text-sm leading-[1.65] text-slate-800">
              <div className="mb-1 text-xs font-medium text-slate-500">交付物要求</div>
              <p>{polishBusinessText(task.deliverable)}</p>
            </div>

            {task.dependencies.length > 0 && (
              <div className="text-xs leading-5 text-slate-600">
                <span className="font-medium text-slate-500">前置依赖：</span>
                {task.dependencies.map((d) => polishBusinessText(d)).join('；')}
              </div>
            )}

            {task.colleague_feedback && !canSignTask && (
              <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] text-slate-700">
                <span className="font-medium text-[#111827]">{task.assignee_name} 回执：</span>
                {polishBusinessText(task.colleague_feedback)}
              </div>
            )}

            {/* Self-Sign Form (strictly rendered only for the assignee themselves) */}
            {canSignTask && (
              <div className="space-y-2.5 border-t border-slate-200/70 pt-3">
                <textarea
                  rows={2}
                  value={currentFeedback}
                  aria-label={`${task.assignee_name}本人回执`}
                  data-testid={`task-feedback-input-${task.task_id}`}
                  onChange={(e) =>
                    setFeedbackDrafts((prev) => ({
                      ...prev,
                      [task.task_id]: e.target.value,
                    }))
                  }
                  placeholder={`以 ${task.assignee_name} 本人身份填写确认边界或阻塞原因...`}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleTaskAction(task, 'BLOCKED')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>标记阻塞</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleTaskAction(task, 'CONFIRMED')}
                    data-testid={`confirm-task-btn-${task.task_id}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>确认生效</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Cross-Chat Isolation Notices (only for SA or Store Line S-05; neutral grey styling) */}
      {activeRole === 'S-02' && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
          <Shield className="h-4 w-4 shrink-0 text-slate-500" />
          <span>跨群防混料：已按商机自动隔离总部平台线与华东门店试点</span>
        </div>
      )}

      {activeRole === 'S-05' && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
          <Shield className="h-4 w-4 shrink-0 text-slate-500" />
          <span>远岚门店试点独立队列（OPP-102 · PR-STORE-19 · ¥16.8万）</span>
        </div>
      )}

      {/* Colleague Tasks Grouped Compact List (P1-6) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
              <ClipboardCheck className="h-4 w-4 text-blue-600" />
              <span>
                {isColleagueFocus ? `${activeRoleMeta.name}的协办队列` : '协办清单'}
              </span>
            </h2>
            {isColleagueFocus && (
              <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                本人视角 · 点击条目展开签认
              </span>
            )}
          </div>

          {!isColleagueFocus && (
            <button
              type="button"
              onClick={() => setActiveTab('playbook')}
              className="text-[13px] font-medium text-blue-700 hover:underline cursor-pointer"
            >
              去签发协办
            </button>
          )}
        </div>

        {visibleTasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-sm text-slate-500">
            {activeRole === 'S-05'
              ? '暂无转归门店线待办'
              : '暂无已签发协办单，可在「方案与话术」签发'}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Group 1: Pending Confirmation */}
            {pendingTasks.length > 0 && (
              <div data-testid="tasks-group-pending" className="space-y-2">
                <div className="flex items-center justify-between px-0.5 text-[13px] font-medium text-slate-600">
                  <span>待确认（{pendingTasks.length}）</span>
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white divide-y divide-slate-100 shadow-2xs">
                  {pendingTasks.map(renderTaskRow)}
                </div>
              </div>
            )}

            {/* Group 2: Confirmed */}
            {confirmedTasks.length > 0 && (
              <div data-testid="tasks-group-confirmed" className="space-y-2">
                <div className="flex items-center justify-between px-0.5 text-[13px] font-medium text-slate-600">
                  <span>已确认（{confirmedTasks.length}）</span>
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white divide-y divide-slate-100 shadow-2xs">
                  {confirmedTasks.map(renderTaskRow)}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Truth-Gated Progression Timeline */}
      <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-[18px] font-semibold text-[#111827]">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>推进凭据</span>
            <span className="tabular-nums text-xs font-normal text-slate-500">
              {progressions.length}
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setModalOpen('progressionModalOpen', true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>登记进展</span>
          </button>
        </div>

        {progressions.length === 0 ? (
          <div className="px-5 py-6 text-center text-sm text-slate-600">
            暂无书面推进凭据，登记客户书面确认后可自动推进阶段
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {progressions.map((rec) => (
              <div key={rec.entry_id} className="space-y-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {rec.gate_passed ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        核验通过 · {rec.verified_stage}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        降级 · {rec.claimed_stage} → {rec.verified_stage}
                      </span>
                    )}
                    {rec.opportunity_id !== 'OPP-101' && (
                      <span className="font-mono-code rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                        {rec.opportunity_id}
                      </span>
                    )}
                    <CitationChip recordId={rec.proof_ref_id} />
                    <span className="font-mono-code text-xs text-slate-500">
                      {rec.entry_id}
                    </span>
                  </div>
                  <span className="font-mono-code text-xs text-slate-500">
                    {formatShortTime(rec.recorded_at)}
                  </span>
                </div>

                <p className="text-sm font-medium leading-6 text-[#111827]">
                  {polishBusinessText(rec.summary)}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span>{PROOF_TYPE_LABELS[rec.progression_proof_type]}</span>
                  {rec.client_confirmer && <span>确认人 {rec.client_confirmer}</span>}
                  {rec.po_number_checked && (
                    <span className="font-mono-code">{rec.po_number_checked}</span>
                  )}
                </div>

                {rec.downgrade_reason && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs leading-5 text-slate-700">
                    {polishBusinessText(rec.downgrade_reason)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
