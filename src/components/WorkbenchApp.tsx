'use client';

import React, { useEffect } from 'react';
import { AlertTriangle, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { TopNav } from './TopNav';
import { ChangeRecoveryBanner } from './ChangeRecoveryBanner';
import { StatusOverlays } from './StatusOverlays';
import { PortfolioCockpit } from './l1/PortfolioCockpit';
import { QuickAuditDrawer } from './l1/QuickAuditDrawer';
import { CrossDealGuardDrawer } from './l1/CrossDealGuardDrawer';
import { DealWorkspace } from './l2/DealWorkspace';
import { IngestChangeModal } from './modals/IngestChangeModal';
import { ProgressionModal } from './modals/ProgressionModal';
import { FeishuCardPreviewModal } from './modals/FeishuCardPreviewModal';
import { DevInspectorDrawer } from './inspector/DevInspectorDrawer';

export function WorkbenchApp() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const loadingBootstrap = useWorkbenchStore((s) => s.loadingBootstrap);
  const bootstrapError = useWorkbenchStore((s) => s.bootstrapError);
  const initBootstrap = useWorkbenchStore((s) => s.initBootstrap);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const toggleDevInspector = useWorkbenchStore((s) => s.toggleDevInspector);

  useEffect(() => {
    void initBootstrap();
  }, [initBootstrap]);

  // Global Cmd+. / Ctrl+. shortcut to toggle L3 Engine Diagnostics drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault();
        toggleDevInspector();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleDevInspector]);

  if (loadingBootstrap && !bootstrap) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#F8F9FB] px-4">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-7 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#111827] text-white">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2 text-base font-semibold text-[#111827]">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>正在加载 DealTruth 工作台...</span>
          </div>
          <p className="text-xs text-slate-500">同步商机档案与沟通原文</p>
        </div>
      </div>
    );
  }

  if (bootstrapError && !bootstrap) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#F8F9FB] px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-600" />
          <h1 className="mt-3 text-base font-semibold text-[#111827]">工作区加载异常</h1>
          <p className="mt-1.5 text-sm text-rose-700">{bootstrapError}</p>
          <button
            type="button"
            onClick={() => void initBootstrap()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重新加载</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F8F9FB] text-[#111827]">
      <TopNav />
      <ChangeRecoveryBanner />
      <StatusOverlays />

      <div className="min-h-0 flex-1 overflow-hidden">
        {viewMode === 'L1' ? <PortfolioCockpit /> : <DealWorkspace />}
      </div>

      {/* Drawers */}
      <QuickAuditDrawer />
      <CrossDealGuardDrawer />
      <DevInspectorDrawer />

      {/* Modals */}
      <IngestChangeModal />
      <ProgressionModal />
      <FeishuCardPreviewModal />
    </div>
  );
}
