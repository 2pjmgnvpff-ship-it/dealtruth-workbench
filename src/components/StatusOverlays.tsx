'use client';

import React, { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';

const SSE_STEPS = [
  { index: 1, label: '防串线路由' },
  { index: 2, label: '真模型推理' },
  { index: 3, label: '锚点与红线校验' },
  { index: 4, label: '事务落盘' },
];

export function StatusOverlays() {
  const agentProgress = useWorkbenchStore((s) => s.agentProgress);
  const cancelActiveAgentRun = useWorkbenchStore((s) => s.cancelActiveAgentRun);
  const errorBanner = useWorkbenchStore((s) => s.errorBanner);
  const dismissErrorBanner = useWorkbenchStore((s) => s.dismissErrorBanner);
  const openDevInspector = useWorkbenchStore((s) => s.openDevInspector);
  const runEvidenceAudit = useWorkbenchStore((s) => s.runEvidenceAudit);
  const runPlaybookOrchestration = useWorkbenchStore((s) => s.runPlaybookOrchestration);
  const runChangeAnalysis = useWorkbenchStore((s) => s.runChangeAnalysis);
  const lastIngestPayload = useWorkbenchStore((s) => s.lastIngestPayload);
  const toast = useWorkbenchStore((s) => s.toast);
  const dismissToast = useWorkbenchStore((s) => s.dismissToast);

  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!agentProgress?.active) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - agentProgress.startedAt) / 1000)));
    }, 300);
    return () => window.clearInterval(timer);
  }, [agentProgress]);

  const handleRetry = (allowOfflineFallback: boolean) => {
    if (!errorBanner?.lastAction) return;
    if (errorBanner.lastAction === 'playbook') {
      void runPlaybookOrchestration({ allowOfflineFallback });
    } else if (errorBanner.lastAction === 'audit') {
      void runEvidenceAudit({ allowOfflineFallback });
    } else if (errorBanner.lastAction === 'ingest' && lastIngestPayload) {
      void runChangeAnalysis({
        ...lastIngestPayload,
        allowOfflineFallback,
      });
    }
  };

  return (
    <>
      {agentProgress?.active && (
        <div
          data-testid="sse-progress-bar"
          className="shrink-0 border-b border-blue-200 bg-blue-50/90 px-4 py-2.5"
        >
          <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-blue-950">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600 shrink-0" />
                <span>{agentProgress.taskTitle}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SSE_STEPS.map((step) => {
                  const done = agentProgress.stageIndex > step.index;
                  const current = agentProgress.stageIndex === step.index;
                  return (
                    <span
                      key={step.index}
                      className={clsx(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                        done
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : current
                            ? 'border-blue-400 bg-white text-blue-800 shadow-2xs font-semibold'
                            : 'border-blue-200/70 bg-blue-100/40 text-blue-700/60'
                      )}
                    >
                      {done ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : current ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-pulse" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-300" />
                      )}
                      <span>
                        {step.index}. {step.label}
                      </span>
                    </span>
                  );
                })}
              </div>

              {agentProgress.detailText && (
                <span className="hidden truncate text-xs text-blue-800/85 xl:inline">
                  {agentProgress.detailText}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <span className="font-mono-code tabular-nums text-xs font-medium text-blue-800">
                {elapsedSec}s
              </span>
              {agentProgress.cancellable && (
                <button
                  type="button"
                  data-testid="cancel-agent-run"
                  onClick={cancelActiveAgentRun}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>取消</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {errorBanner && (
        <div className="shrink-0 border-b border-rose-200 bg-rose-50 px-4 py-3">
          <div className="mx-auto flex max-w-[1920px] flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="min-w-0 text-sm">
                <div className="font-semibold text-rose-950">{errorBanner.title}</div>
                <div className="mt-0.5 text-rose-800">{errorBanner.message}</div>
                {errorBanner.details && (
                  <div className="font-mono-code mt-1.5 max-h-16 overflow-y-auto rounded bg-rose-100/80 px-2.5 py-1.5 text-xs text-rose-900">
                    {errorBanner.details}
                  </div>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {errorBanner.lastAction && (
                <button
                  type="button"
                  onClick={() => handleRetry(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重试</span>
                </button>
              )}
              {errorBanner.showModelSettings && (
                <button
                  type="button"
                  onClick={() => openDevInspector('model')}
                  className="inline-flex items-center gap-1 rounded-md bg-[#111827] px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>检查模型</span>
                </button>
              )}
              {errorBanner.canOfflineFallback && errorBanner.lastAction && (
                <button
                  type="button"
                  onClick={() => handleRetry(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>离线规则兜底</span>
                </button>
              )}
              <button
                type="button"
                aria-label="关闭错误提示"
                onClick={dismissErrorBanner}
                className="rounded p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="workbench-toast"
          className="pointer-events-none fixed bottom-3 left-1/2 z-50 w-max max-w-[min(92vw,560px)] -translate-x-1/2 toast-enter"
        >
          <div
            className={clsx(
              'pointer-events-auto flex items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] shadow-md ring-1 ring-slate-900/5 backdrop-blur-sm',
              toast.type === 'success' && 'border-emerald-200 bg-white/95 text-emerald-950',
              toast.type === 'warning' && 'border-amber-300 bg-amber-50/95 text-amber-950',
              toast.type === 'error' && 'border-rose-200 bg-rose-50/95 text-rose-950',
              toast.type === 'info' && 'border-slate-200 bg-white/95 text-slate-900'
            )}
          >
            {toast.type === 'success' && (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            )}
            {toast.type === 'warning' && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            )}
            {toast.type === 'error' && (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
            )}
            {toast.type === 'info' && (
              <Info className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            )}

            <span className="max-w-[360px] truncate leading-5 font-medium">{toast.message}</span>

            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  dismissToast();
                }}
                className="ml-0.5 shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                {toast.action.label}
              </button>
            )}
            {toast.secondaryAction && (
              <button
                type="button"
                onClick={() => {
                  toast.secondaryAction?.onClick();
                  dismissToast();
                }}
                className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {toast.secondaryAction.label}
              </button>
            )}

            <button
              type="button"
              aria-label="关闭通知"
              onClick={dismissToast}
              className="ml-0.5 rounded-full p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
