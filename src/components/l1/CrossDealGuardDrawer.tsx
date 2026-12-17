'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  GitCompareArrows,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import { MonoTag } from '../shared/Badge';
import { AccessibleDialog } from '../shared/AccessibleDialog';

const COMPARISON_ROWS = [
  {
    dim: '客户部门',
    opp101: '企业技术部（沈澄 / 郁宁 / 周启屿）',
    opp102: '门店运营事业部（华东 12 店 · 许行）',
  },
  {
    dim: '采购立项号',
    opp101: 'PR-TECH-06（签约凭据强校验）',
    opp102: 'PR-STORE-19（独立审批，互不通用）',
  },
  {
    dim: '金额与状态',
    opp101: '¥48.6万（首版报价待签）；转述测算 30–35 万未过会',
    opp102: '¥16.8万（原报登记，待 12 月上旬区域预算会）',
  },
  {
    dim: '部署形态',
    opp101: '专属环境 / 客户侧部署（网络与运维待补齐）',
    opp102: '标准托管试点（不涉总部专属环境）',
  },
  {
    dim: '试用样本',
    opp101: '120 条草稿已遭否认，缺参考答案与验收人',
    opp102: '60 条门店制度题，仅初步演示、验收人未定',
  },
  {
    dim: '我方负责人',
    opp101: '林乔（客户主责）· 总部外部群',
    opp102: '傅琳（门店线经理）· 门店外部群',
  },
];

const CROSS_NODES = [
  {
    id: 'G-02',
    name: '内部推进群',
    detail: '横跨两笔商机，已关闭默认归属，新消息按实体特征严格消歧。',
  },
  {
    id: 'C-04',
    name: '顾苒 · 采购经理',
    detail: '总部单仅经沈澄转述；门店单直接推进 16.8 万区域预算会。',
  },
  {
    id: 'C-02',
    name: '周启屿 · 架构师',
    detail: '总部单主责技术选型；门店单仅协助查看日志字段。',
  },
  {
    id: 'C-05',
    name: '许行 · 门店运营',
    detail: '门店试点核心负责人，60 条演示认可不可复用于总部验收。',
  },
  {
    id: 'S-02',
    name: '贺言 · 售前架构',
    detail: '同时支持三群，协办单统一带商机隔离标防混料。',
  },
];

export function CrossDealGuardDrawer() {
  const open = useWorkbenchStore((s) => s.crossDealDrawerOpen);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const switchRole = useWorkbenchStore((s) => s.switchRole);

  const close = () => setModalOpen('crossDealDrawerOpen', false);

  return (
    <AccessibleDialog
      open={open}
      onClose={close}
      variant="drawer"
      sizeClass="max-w-3xl"
      ariaLabel="远岚零售科技双商机防串线隔离面板"
      dataTestId="cross-deal-guard-drawer"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50/90 px-6 py-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700">
            <GitCompareArrows className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[18px] font-semibold text-[#111827]">
                远岚零售科技 · 双商机隔离比对
              </h2>
              <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-600">
                防串线边界
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              同客户两笔独立审批商机，方案与审批物理隔离
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭双商机隔离面板"
          onClick={close}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium">
                <th className="w-28 px-4 py-3 font-medium text-slate-600">维度</th>
                <th className="px-4 py-3 font-medium text-blue-800">
                  OPP-101 · 总部平台线{' '}
                  <span className="font-mono-code font-normal">(PR-TECH-06)</span>
                </th>
                <th className="px-4 py-3 font-medium text-slate-800">
                  OPP-102 · 华东门店{' '}
                  <span className="font-mono-code font-normal">(PR-STORE-19)</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.dim} className="align-top">
                  <td className="bg-slate-50/50 px-4 py-3 text-xs font-medium text-slate-600">
                    {row.dim}
                  </td>
                  <td className="px-4 py-3 leading-6 text-slate-800">{row.opp101}</td>
                  <td className="bg-slate-50/40 px-4 py-3 leading-6 text-slate-800">
                    {row.opp102}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-3">
          <h3 className="dt-focal flex items-center gap-2 text-[#111827]">
            <Shield className="h-4 w-4 text-slate-600" />
            <span>5 个高危交叉节点</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CROSS_NODES.map((node) => (
              <div
                key={node.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
                  <MonoTag tone={node.id === 'G-02' ? 'amber' : 'neutral'}>{node.id}</MonoTag>
                  <span>{node.name}</span>
                </div>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">{node.detail}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm leading-6 text-amber-950">
          <AlertTriangle className="mt-1 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            录入内部群门店预算会消息时，系统将自动拦截并转归 OPP-102 派单傅琳。
          </span>
        </div>
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
        <button
          type="button"
          onClick={() => {
            close();
            void switchRole('S-05');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Users className="h-4 w-4" />
          <span>傅琳门店线视角</span>
        </button>

        <button
          type="button"
          onClick={() => {
            close();
            setViewMode('L2');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
        >
          <span>进入 OPP-101 工作台</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </AccessibleDialog>
  );
}
