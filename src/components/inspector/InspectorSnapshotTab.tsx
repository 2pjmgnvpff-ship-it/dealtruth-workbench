'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';

export function InspectorSnapshotTab() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const importWorkspaceSnapshot = useWorkbenchStore((s) => s.importWorkspaceSnapshot);
  const resetWorkspace = useWorkbenchStore((s) => s.resetWorkspace);

  const [jsonInput, setJsonInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmResetArmed, setConfirmResetArmed] = useState(false);
  const [resetting, setResetting] = useState(false);

  if (!bootstrap) return null;

  const wsId = bootstrap.workspace.workspace_id;

  const handleExport = () => {
    window.open(`/api/workspace/snapshot?ws=${encodeURIComponent(wsId)}`, '_blank');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonInput(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImport = async () => {
    setError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonInput);
    } catch {
      setError('JSON 解析失败，请确认粘贴或上传了合法的工作区快照文件');
      return;
    }
    setImporting(true);
    const res = await importWorkspaceSnapshot(parsed);
    setImporting(false);
    if (!res.ok) {
      setError(res.error || '导入快照失败');
    } else {
      setJsonInput('');
    }
  };

  const handleReset = async () => {
    setResetting(true);
    await resetWorkspace();
    setResetting(false);
    setConfirmResetArmed(false);
  };

  return (
    <div data-dev-inspector="true" className="space-y-5">
      {/* Workspace Fingerprint */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="text-sm font-semibold text-[#111827]">当前会话标识</div>
        <div className="font-mono-code mt-1 text-xs text-slate-600">
          workspace_id: {wsId} · seed: {bootstrap.seed_fingerprint_sha256.slice(0, 12)}
        </div>
      </div>

      {/* Export Snapshot */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="dt-focal text-[#111827]">导出完整快照</div>
          <div className="mt-0.5 text-xs text-slate-500">
            含人工改稿、协办回执、变更记录、推进账本与执行轨迹
          </div>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-slate-800 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          <span>导出 JSON</span>
        </button>
      </div>

      {/* Import Snapshot */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <label className="dt-focal text-[#111827]">导入快照 JSON</label>
          <label className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            <span>选择文件</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>
        <textarea
          rows={5}
          value={jsonInput}
          onChange={(e) => {
            setJsonInput(e.target.value);
            setError(null);
          }}
          placeholder="粘贴工作区快照 JSON 内容..."
          className="font-mono-code w-full rounded-xl border border-slate-300 bg-white p-3 text-xs leading-5 text-slate-800 focus:border-blue-500 focus:outline-none"
        />
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleImport}
            disabled={importing || !jsonInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
          >
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>校验并导入</span>
          </button>
        </div>
      </div>

      {/* One-Click Reset */}
      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="dt-focal text-rose-950">一键重置演示环境</div>
            <p className="mt-1 text-sm leading-6 text-slate-700">
              清空当前会话的全部修改与变更，回滚至{' '}
              <code className="font-mono-code text-slate-900">2026-11-18 18:00</code> 基线。
            </p>
            <div className="mt-3 flex items-center gap-2">
              {!confirmResetArmed ? (
                <button
                  type="button"
                  data-testid="inspector-reset-arm-btn"
                  onClick={() => setConfirmResetArmed(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-[13px] font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>重置至初始基线</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={resetting}
                    data-testid="inspector-reset-confirm-btn"
                    onClick={() => void handleReset()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    {resetting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    <span>确认清空并回滚</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetArmed(false)}
                    className="rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-white cursor-pointer"
                  >
                    取消
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
