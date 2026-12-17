'use client';

import React, { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from 'lucide-react';
import { useWorkbenchStore, type LlmTestResult } from '@/store/workbench-store';
import type { LlmSettingsConfig } from '@/lib/types';

const OPENAI_PRESETS = [
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  {
    label: 'Gemini 兼容端点',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    model: 'gemini-2.5-flash',
  },
  {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-3.7-sonnet',
  },
];

export function InspectorModelTab() {
  const llmSettings = useWorkbenchStore((s) => s.llmSettings);
  const setLlmSettings = useWorkbenchStore((s) => s.setLlmSettings);
  const llmRuntimeStatus = useWorkbenchStore((s) => s.llmRuntimeStatus);
  const refreshLlmStatus = useWorkbenchStore((s) => s.refreshLlmStatus);
  const testLlmConnection = useWorkbenchStore((s) => s.testLlmConnection);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [draft, setDraft] = useState<LlmSettingsConfig>(llmSettings);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LlmTestResult | null>(null);

  useEffect(() => {
    setDraft(llmSettings);
    void refreshLlmStatus();
  }, [llmSettings, refreshLlmStatus]);

  const agyModels = llmRuntimeStatus?.agyModels ?? [
    { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low · 默认高速)', description: '响应快，适合交互演示' },
    { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)', description: '均衡推理深度与速度' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)', description: '高密度复杂逻辑分析' },
    { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)', description: '轻量敏捷模型' },
    { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)', description: '精准结构化表达' },
  ];

  const handleSave = () => {
    setLlmSettings(draft);
    showToast(
      'success',
      draft.provider === 'antigravity-cli'
        ? `已切换至 Antigravity CLI (${draft.agyModel || 'gemini-4-hydrogen-low'})`
        : `已保存 OpenAI-Compatible 配置 (${draft.model || '默认模型'})`
    );
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setLlmSettings(draft);
    const res = await testLlmConnection(draft);
    setTestResult(res);
    setTesting(false);
  };

  return (
    <div data-dev-inspector="true" className="space-y-5">
      {/* Channel Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setDraft({ ...draft, provider: 'antigravity-cli' })}
          className={clsx(
            'flex flex-col items-start rounded-xl border p-4 text-left transition-all cursor-pointer',
            draft.provider === 'antigravity-cli'
              ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-100'
              : 'border-slate-200 bg-white hover:border-slate-300'
          )}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-blue-700" />
              <span className="dt-focal text-[#111827]">Antigravity CLI</span>
            </div>
            <span
              className={clsx(
                'rounded-md px-2 py-0.5 text-xs font-medium',
                llmRuntimeStatus?.agyAvailable
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-500'
              )}
            >
              {llmRuntimeStatus?.agyAvailable ? '已就绪' : '未探测到'}
            </span>
          </div>
          <p className="mt-2 text-[13px] leading-5 text-slate-600">
            本机零配置直连 <code className="font-mono-code">agy</code>，无需手动填写 API Key。
          </p>
        </button>

        <button
          type="button"
          onClick={() => setDraft({ ...draft, provider: 'openai-compatible' })}
          className={clsx(
            'flex flex-col items-start rounded-xl border p-4 text-left transition-all cursor-pointer',
            draft.provider === 'openai-compatible'
              ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-100'
              : 'border-slate-200 bg-white hover:border-slate-300'
          )}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-indigo-700" />
              <span className="dt-focal text-[#111827]">OpenAI 兼容 API</span>
            </div>
            <span
              className={clsx(
                'rounded-md px-2 py-0.5 text-xs font-medium',
                llmRuntimeStatus?.openaiConfigured || draft.apiKey?.trim()
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-50 text-amber-800'
              )}
            >
              {draft.apiKey?.trim()
                ? '自定义 Key'
                : llmRuntimeStatus?.openaiConfigured
                  ? '服务端配置'
                  : '需填 Key'}
            </span>
          </div>
          <p className="mt-2 text-[13px] leading-5 text-slate-600">
            兼容 DeepSeek、OpenAI、Gemini 端点与 OpenRouter。
          </p>
        </button>
      </div>

      {/* Channel Configuration */}
      {draft.provider === 'antigravity-cli' ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-800">选择 Antigravity CLI 真模型</span>
            <span className="font-mono-code text-xs text-slate-500">
              CLI: {llmRuntimeStatus?.agyCliPath || '本机 agy CLI'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {agyModels.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setDraft({ ...draft, agyModel: m.id })}
                className={clsx(
                  'rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer',
                  draft.agyModel === m.id
                    ? 'border-blue-600 bg-white shadow-2xs'
                    : 'border-slate-200 bg-white/70 hover:border-slate-300'
                )}
              >
                <div className="font-mono-code text-[13px] font-semibold text-[#111827]">
                  {m.id}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">{m.label}</div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-800">端点参数</span>
            <div className="flex flex-wrap gap-1.5">
              {OPENAI_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setDraft({ ...draft, baseUrl: p.baseUrl, model: p.model })}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Base URL</label>
              <input
                type="text"
                value={draft.baseUrl ?? ''}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder={llmRuntimeStatus?.openaiBaseUrl || 'https://api.deepseek.com/v1'}
                className="font-mono-code w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Model Name</label>
              <input
                type="text"
                value={draft.model ?? ''}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                placeholder={llmRuntimeStatus?.openaiDefaultModel || 'deepseek-chat'}
                className="font-mono-code w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600">
              <span>API Key（留空使用服务端配置）</span>
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                仅存 sessionStorage
              </span>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey ?? ''}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder="sk-..."
                className="font-mono-code w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <button
                type="button"
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Fallback Toggle */}
      <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-4 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(draft.allowOfflineFallback)}
          onChange={(e) => setDraft({ ...draft, allowOfflineFallback: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <div>
          <div className="text-sm font-medium text-slate-800">
            允许真模型不可用时启用离线规则兜底（默认关闭）
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            若触发兜底，轨迹中会显式标记为 FALLBACK_RULE_ONLY。
          </div>
        </div>
      </label>

      {/* Connectivity Test Result */}
      {testResult && (
        <div
          className={clsx(
            'flex items-start gap-2.5 rounded-xl border p-4 text-sm',
            testResult.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          )}
        >
          {testResult.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <span>{testResult.ok ? '连通性测试通过' : '连通性测试失败'}</span>
              {testResult.model_name && (
                <span className="font-mono-code rounded bg-white/80 px-2 py-0.5 text-xs">
                  {testResult.model_name}
                </span>
              )}
              {typeof testResult.latency_ms === 'number' && (
                <span className="font-mono-code tabular-nums rounded bg-white/80 px-2 py-0.5 text-xs">
                  {testResult.latency_ms} ms
                </span>
              )}
            </div>
            <div className="mt-1 text-xs opacity-90">
              {testResult.ok ? testResult.message : testResult.error}
            </div>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3.5">
        <button
          type="button"
          onClick={handleTest}
          disabled={testing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-[13px] font-medium text-slate-800 shadow-2xs hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
        >
          {testing ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          ) : (
            <Zap className="h-4 w-4 text-amber-500" />
          )}
          <span>{testing ? '正在探测...' : '测试连通性'}</span>
        </button>

        <button
          type="button"
          onClick={handleSave}
          className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-[13px] font-medium text-white shadow-2xs hover:bg-[#1E40AF] cursor-pointer"
        >
          应用模型配置
        </button>
      </div>
    </div>
  );
}
