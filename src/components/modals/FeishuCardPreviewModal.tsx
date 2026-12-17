'use client';

import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';
import { AccessibleDialog } from '../shared/AccessibleDialog';
import { TaskStatusBadge } from '../shared/Badge';

export function FeishuCardPreviewModal() {
  const taskId = useWorkbenchStore((s) => s.feishuPreviewTaskId);
  const setFeishuPreviewTaskId = useWorkbenchStore((s) => s.setFeishuPreviewTaskId);
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const switchRole = useWorkbenchStore((s) => s.switchRole);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const task =
    taskId && bootstrap
      ? bootstrap.colleague_tasks.find((t) => t.task_id === taskId) ?? null
      : null;

  const close = () => setFeishuPreviewTaskId(null);

  return (
    <AccessibleDialog
      open={Boolean(task)}
      onClose={close}
      variant="modal"
      sizeClass="max-w-lg"
      ariaLabel="飞书交互确认卡片预览"
      dataTestId="feishu-card-preview-modal"
    >
      {task && (
        <>
          {/* Modal Chrome */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
            <div>
              <h2 className="text-[18px] font-semibold text-[#111827]">
                飞书审批卡片预览
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {task.assignee_name} 可在飞书群内直接签认回写
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭飞书卡片预览"
              onClick={close}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Realistic Feishu Interactive Card Body */}
          <div className="bg-[#F2F4F7] p-6">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between bg-[#245BDB] px-4 py-3 text-white">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-md bg-white/15">
                    <Bot className="h-4 w-4 text-white" />
                  </div>
                  <span className="text-sm font-semibold">DealTruth · 协办确认</span>
                </div>
                <span className="font-mono-code rounded bg-white/15 px-2 py-0.5 text-xs">
                  {task.opportunity_id}
                </span>
              </div>

              <div className="space-y-3.5 p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="dt-focal text-[#111827]">{polishHeadline(task.title)}</span>
                  <TaskStatusBadge status={task.status} />
                </div>

                {task.status === 'NEEDS_RECONFIRM' && task.reconfirm_reason && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                    <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>{polishBusinessText(task.reconfirm_reason)}</span>
                  </div>
                )}

                <div className="space-y-2.5 rounded-lg border border-slate-100 bg-slate-50/80 p-3.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">责任人</span>
                    <span className="font-medium text-[#111827]">
                      @{task.assignee_name}（{task.assignee_role}）
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">截止</span>
                    <span className="font-mono-code inline-flex items-center gap-1 text-xs font-medium text-slate-800">
                      <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
                      {task.due_at}
                    </span>
                  </div>
                  <div className="border-t border-slate-200/70 pt-2.5">
                    <div className="text-sm leading-6 text-slate-800">
                      {polishBusinessText(task.deliverable)}
                    </div>
                  </div>
                  {task.dependencies.length > 0 && (
                    <div className="border-t border-slate-200/70 pt-2 text-xs text-slate-600">
                      依赖：{task.dependencies.map((d) => polishBusinessText(d)).join('；')}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    仅 @{task.assignee_name} 本人签认生效
                  </span>
                  <span className="font-mono-code text-xs text-slate-500">{task.task_id}</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      showToast(
                        'info',
                        `已向 ${task.assignee_name} 推送飞书确认卡片提醒`
                      );
                      close();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>发送催办提醒</span>
                  </button>
                  <button
                    type="button"
                    data-testid="feishu-switch-role-btn"
                    onClick={() => {
                      void switchRole(task.assignee_id);
                      close();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#245BDB] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                  >
                    <span>切至 {task.assignee_name} 签认</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}
