'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Send, Trash2 } from 'lucide-react';
import type { ColleagueTask, DeliverableId, InternalAssigneeId, PremiseId } from '@/lib/types';
import { toDateInputValue } from '@/lib/diff-utils';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';
import { TaskStatusBadge } from '../shared/Badge';

interface EditableTaskRow {
  localKey: string;
  task_id?: string;
  title: string;
  deliverable: string;
  assignee_id: InternalAssigneeId;
  due_date: string;
  dependenciesText: string;
  linked_module_ids: DeliverableId[];
  depends_on_premises: PremiseId[];
  status?: ColleagueTask['status'];
}

const ASSIGNEE_OPTIONS: Array<{ id: InternalAssigneeId; label: string }> = [
  { id: 'S-02', label: '贺言 · 售前架构师' },
  { id: 'S-03', label: '邱时 · 交付经理' },
  { id: 'S-04', label: '陶遥 · 商务经理' },
  { id: 'S-05', label: '傅琳 · 门店线客户经理' },
];

interface PlaybookTasksTableProps {
  tasks: ColleagueTask[];
  defaultModuleId: DeliverableId;
  onPublish: (
    publish: boolean,
    rows: Array<{
      task_id?: string;
      opportunity_id?: string;
      title: string;
      deliverable: string;
      assignee_id: InternalAssigneeId;
      due_at: string;
      dependencies: string[];
      linked_module_ids: DeliverableId[];
      depends_on_premises: PremiseId[];
      status?: ColleagueTask['status'];
    }>
  ) => Promise<boolean>;
}

export function PlaybookTasksTable({
  tasks,
  defaultModuleId,
  onPublish,
}: PlaybookTasksTableProps) {
  const [taskRows, setTaskRows] = useState<EditableTaskRow[]>([]);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    setTaskRows(
      tasks.map((t) => ({
        localKey: t.task_id,
        task_id: t.task_id,
        title: polishHeadline(t.title),
        deliverable: polishBusinessText(t.deliverable),
        assignee_id: t.assignee_id,
        due_date: toDateInputValue(t.due_at),
        dependenciesText: t.dependencies.map((d) => polishBusinessText(d)).join('；'),
        linked_module_ids: t.linked_module_ids,
        depends_on_premises: t.depends_on_premises,
        status: t.status,
      }))
    );
  }, [tasks]);

  const handleAddRow = () => {
    setTaskRows((prev) => [
      ...prev,
      {
        localKey: `new-${Date.now()}`,
        title: '新增协办事项',
        deliverable: '',
        assignee_id: 'S-02',
        due_date: '2026-11-19',
        dependenciesText: '',
        linked_module_ids: [defaultModuleId],
        depends_on_premises: ['P4'],
        status: 'DRAFT',
      },
    ]);
  };

  const handleSubmit = async (publish: boolean) => {
    const validRows = taskRows.filter((r) => r.deliverable.trim() && r.due_date.trim());
    if (validRows.length === 0) return;
    setPublishing(true);
    await onPublish(
      publish,
      validRows.map((r) => ({
        task_id: r.task_id,
        opportunity_id: 'OPP-101',
        title: r.title.trim() || r.deliverable.trim().slice(0, 24),
        deliverable: r.deliverable.trim(),
        assignee_id: r.assignee_id,
        due_at: r.due_date.trim(),
        dependencies: r.dependenciesText
          .split(/[；;，,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        linked_module_ids: r.linked_module_ids,
        depends_on_premises: r.depends_on_premises,
        status: publish
          ? r.status === 'CONFIRMED'
            ? 'CONFIRMED'
            : 'ASSIGNED'
          : (r.status ?? 'DRAFT'),
      }))
    );
    setPublishing(false);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <h3 className="text-[18px] font-semibold text-[#111827]">同事协办单</h3>
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>添加</span>
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <th className="px-4 py-2.5 font-medium">交付事项与交付物</th>
              <th className="w-44 px-3 py-2.5 font-medium">负责人</th>
              <th className="w-36 px-3 py-2.5 font-medium">截止</th>
              <th className="w-48 px-3 py-2.5 font-medium">前置依赖</th>
              <th className="w-24 px-3 py-2.5 font-medium">状态</th>
              <th className="w-10 px-2 py-2.5 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {taskRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                  暂无协办单
                </td>
              </tr>
            ) : (
              taskRows.map((row, index) => (
                <tr key={row.localKey} className="align-top">
                  <td className="px-4 py-3">
                    <input
                      type="text"
                      value={row.title}
                      aria-label="协办标题"
                      onChange={(e) =>
                        setTaskRows((prev) =>
                          prev.map((r, i) => (i === index ? { ...r, title: e.target.value } : r))
                        )
                      }
                      placeholder="协办标题"
                      className="mb-1.5 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-[#111827] focus:border-blue-500 focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={row.deliverable}
                      aria-label="明确交付物"
                      onChange={(e) =>
                        setTaskRows((prev) =>
                          prev.map((r, i) =>
                            i === index ? { ...r, deliverable: e.target.value } : r
                          )
                        )
                      }
                      placeholder="写清具体交付物与边界..."
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-[13px] leading-5 text-slate-700 focus:border-blue-500 focus:outline-none"
                    />
                    {row.linked_module_ids.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span>关联模块</span>
                        <span className="font-mono-code">
                          {row.linked_module_ids.join(' · ')}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <select
                      value={row.assignee_id}
                      aria-label="协办负责人"
                      onChange={(e) =>
                        setTaskRows((prev) =>
                          prev.map((r, i) =>
                            i === index
                              ? { ...r, assignee_id: e.target.value as InternalAssigneeId }
                              : r
                          )
                        )
                      }
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-800"
                    >
                      {ASSIGNEE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-3">
                    <input
                      type="date"
                      value={row.due_date}
                      aria-label="截止日期"
                      onChange={(e) =>
                        setTaskRows((prev) =>
                          prev.map((r, i) =>
                            i === index ? { ...r, due_date: e.target.value } : r
                          )
                        )
                      }
                      className="font-mono-code w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                  </td>
                  <td className="px-3 py-3">
                    <textarea
                      rows={2}
                      value={row.dependenciesText}
                      aria-label="前置依赖"
                      onChange={(e) =>
                        setTaskRows((prev) =>
                          prev.map((r, i) =>
                            i === index ? { ...r, dependenciesText: e.target.value } : r
                          )
                        )
                      }
                      placeholder="分号分隔"
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-[13px] leading-5 text-slate-700"
                    />
                  </td>
                  <td className="px-3 py-3">
                    <TaskStatusBadge status={row.status ?? 'DRAFT'} />
                  </td>
                  <td className="px-2 py-3 text-center">
                    {!row.task_id && (
                      <button
                        type="button"
                        aria-label="删除未保存的协办行"
                        onClick={() =>
                          setTaskRows((prev) => prev.filter((_, i) => i !== index))
                        }
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">
        <button
          type="button"
          disabled={publishing || taskRows.length === 0}
          onClick={() => void handleSubmit(false)}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          保存草稿
        </button>
        <button
          type="button"
          disabled={publishing || taskRows.length === 0}
          onClick={() => void handleSubmit(true)}
          data-testid="publish-all-tasks-btn"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white shadow-2xs hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
        >
          {publishing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          <span>确认并签发</span>
        </button>
      </div>
    </section>
  );
}
