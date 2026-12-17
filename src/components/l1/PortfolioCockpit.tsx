'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Clock,
  GitCompareArrows,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useWorkbenchStore } from '@/store/workbench-store';
import type { RiskFilterCategory } from '@/lib/types';
import { polishBusinessText } from '@/lib/text-polish';
import {
  formatCnyWan,
  getOpportunityNextStep,
  RISK_FILTER_CONFIG,
} from '../shared/ui-helpers';
import { TruthStageBadge } from '../shared/Badge';
import { PortfolioKpiCards } from './PortfolioKpiCards';

const QUICK_SEARCH_TERMS = ['远岚', '顾苒', '周启屿', '贺言', 'Langfuse', 'PR-STORE-19'];
const RECENT_SEARCH_KEY = 'dt_l1_recent_searches_v4';

const CROSS_DEAL_PERSON_HINTS: Record<
  string,
  { name: string; code: string; opp101Role: string; opp102Role: string; risk: string }
> = {
  顾苒: {
    name: '顾苒',
    code: 'C-04',
    opp101Role: '采购流程窗口（未进群、未开正式会，30–35 万系沈澄转述）',
    opp102Role: '门店群直接发言，登记 PR-STORE-19 16.8 万并推 12 月区域预算会',
    risk: '勿将门店 12 月区域预算会与 16.8 万并入总部平台单',
  },
  周启屿: {
    name: '周启屿',
    code: 'C-02',
    opp101Role: '核心技术架构选型人（对比 Langfuse / 自研 / 衡准，待收字段清单）',
    opp102Role: '仅协助门店团队看日志字段，不替运营做采购拍板',
    risk: '日志字段发言须区分门店日志与总部客服/知识链路',
  },
  贺言: {
    name: '贺言',
    code: 'S-02',
    opp101Role: '负责总部平台端到端演示、OTEL 字段清单与 PoC 技术方案',
    opp102Role: '参与华东 12 店 60 条托管演示与报告支持',
    risk: '售前协办单统一标明商机编号，严防测试材料混用',
  },
  许行: {
    name: '许行',
    code: 'C-05',
    opp101Role: '仅参加早期平台访谈，非总部平台线签认人',
    opp102Role: '门店运营负责人，牵头华东 12 店 60 条托管试点',
    risk: '60 条门店演示认可仅限门店单，不可复用于总部验收',
  },
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function PortfolioCockpit() {
  const bootstrap = useWorkbenchStore((s) => s.bootstrap);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const setQuickAuditOppId = useWorkbenchStore((s) => s.setQuickAuditOppId);
  const setModalOpen = useWorkbenchStore((s) => s.setModalOpen);
  const switchRole = useWorkbenchStore((s) => s.switchRole);

  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<RiskFilterCategory>('ALL');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentTerms, setRecentTerms] = useState<string[]>([]);
  const [focusedRowIndex, setFocusedRowIndex] = useState<number>(-1);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_SEARCH_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentTerms(parsed.filter((x): x is string => typeof x === 'string').slice(0, 5));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const recordRecentTerm = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentTerms((prev) => {
      const next = [clean, ...prev.filter((t) => t !== clean)].slice(0, 5);
      try {
        window.localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const summaries = bootstrap?.portfolio_summaries ?? [];
  const kpis = bootstrap?.portfolio_kpis;

  const filterCounts = useMemo(() => {
    const map: Record<RiskFilterCategory, number> = {
      ALL: summaries.length,
      CLAIM_CONFLICT: 0,
      CROSS_DEAL: 0,
      SECURITY_GOVERNANCE: 0,
      STAKEHOLDER_GAP: 0,
      COMPETITOR_PRESSURE: 0,
    };
    for (const s of summaries) {
      for (const cat of s.risk_categories) {
        if (cat !== 'ALL') map[cat] = (map[cat] ?? 0) + 1;
      }
    }
    return map;
  }, [summaries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summaries.filter((item) => {
      if (activeFilter !== 'ALL' && !item.risk_categories.includes(activeFilter)) {
        return false;
      }
      if (!q) return true;
      return item.searchable_text.toLowerCase().includes(q);
    });
  }, [summaries, activeFilter, query]);

  useEffect(() => {
    setFocusedRowIndex((prev) => {
      if (filtered.length === 0) return -1;
      if (prev >= filtered.length) return filtered.length - 1;
      return prev;
    });
  }, [filtered.length]);

  // P2-7: Keyboard navigation J / K / Enter on portfolio table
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
        state.quickAuditOppId ||
        state.feishuPreviewTaskId
      ) {
        return;
      }

      if (filtered.length === 0) return;

      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        setFocusedRowIndex((prev) => {
          const next = prev < filtered.length - 1 ? prev + 1 : 0;
          const opp = filtered[next];
          if (opp) {
            rowRefs.current[opp.opportunity_id]?.scrollIntoView({ block: 'nearest' });
          }
          return next;
        });
        return;
      }

      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        setFocusedRowIndex((prev) => {
          const next = prev > 0 ? prev - 1 : filtered.length - 1;
          const opp = filtered[next];
          if (opp) {
            rowRefs.current[opp.opportunity_id]?.scrollIntoView({ block: 'nearest' });
          }
          return next;
        });
        return;
      }

      if (e.key === 'Enter' && focusedRowIndex >= 0 && focusedRowIndex < filtered.length) {
        e.preventDefault();
        const opp = filtered[focusedRowIndex];
        if (opp.opportunity_id === 'OPP-101') {
          setViewMode('L2');
        } else {
          setQuickAuditOppId(opp.opportunity_id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filtered, focusedRowIndex, setQuickAuditOppId, setViewMode]);

  const trimmedQuery = query.trim();
  const matchedCrossPerson = useMemo(() => {
    if (!trimmedQuery) return null;
    for (const [k, v] of Object.entries(CROSS_DEAL_PERSON_HINTS)) {
      if (trimmedQuery.includes(k) || trimmedQuery.toUpperCase() === v.code) {
        return v;
      }
    }
    return null;
  }, [trimmedQuery]);

  const showsDualYuanlan =
    filtered.some((o) => o.opportunity_id === 'OPP-101') &&
    filtered.some((o) => o.opportunity_id === 'OPP-102') &&
    (trimmedQuery.includes('远岚') ||
      activeFilter === 'CROSS_DEAL' ||
      Boolean(matchedCrossPerson));

  const opp102RoutedTasksCount = (bootstrap?.colleague_tasks ?? []).filter(
    (t) => t.opportunity_id === 'OPP-102'
  ).length;

  if (!bootstrap || !kpis) return null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1600px] space-y-5 px-6 py-6">
        {/* P1-8: Clean Page Header (removed redundant top-right workspace & compare buttons) */}
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="dt-page-title xl:text-[26px] text-[#111827]">
              商机实证看板
            </h1>
            <span className="tabular-nums text-[13px] text-slate-500">
              {kpis.total_accounts} 客户 · {kpis.total_opportunities} 商机 · 截至{' '}
              <span className="font-mono-code">
                {bootstrap.snapshot_at.slice(5, 16).replace('T', ' ')}
              </span>
            </span>
          </div>

          <div className="hidden items-center gap-2 text-xs text-slate-500 md:flex">
            <kbd className="font-mono-code rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600">
              J / K
            </kbd>
            <span>切行</span>
            <kbd className="font-mono-code rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600">
              Enter
            </kbd>
            <span>打开</span>
          </div>
        </div>

        {/* High-Signal 3-Card KPI Funnel */}
        <PortfolioKpiCards kpis={kpis} summaries={summaries} />

        {/* Search (with focus dropdown for quick/recent filters) & Risk Filter Bar */}
        <div className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex flex-wrap items-center gap-3">
            <div ref={searchContainerRef} className="relative min-w-[260px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchFocused(false);
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Enter' && query.trim()) {
                    recordRecentTerm(query);
                    setSearchFocused(false);
                  }
                }}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="portfolio-search-input"
                aria-label="检索客户、人物、采购号或竞品"
                placeholder="搜索客户、联系人、采购号或竞品"
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-9 text-sm text-[#111827] placeholder:text-slate-500 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {/* P1-8: Search Suggestions Dropdown (Quick Filters + Recent Searches) */}
              {searchFocused && (
                <div
                  data-testid="search-suggestions-dropdown"
                  className="absolute left-0 right-0 top-full z-30 mt-1.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg ring-1 ring-slate-900/5"
                >
                  {recentTerms.length > 0 && (
                    <div className="mb-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                        <Clock className="h-3.5 w-3.5" />
                        <span>最近检索</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {recentTerms.map((term) => (
                          <button
                            key={`recent-${term}`}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setQuery(term);
                              setSearchFocused(false);
                            }}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 text-xs font-medium text-slate-500">
                      快捷筛选
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_SEARCH_TERMS.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            const nextVal = query === term ? '' : term;
                            setQuery(nextVal);
                            if (nextVal) recordRecentTerm(nextVal);
                            setSearchFocused(false);
                          }}
                          className={clsx(
                            'font-mono-code rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                            query === term
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          )}
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {RISK_FILTER_CONFIG.map((f) => {
                const count = filterCounts[f.id] ?? 0;
                const selected = activeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFilter(f.id)}
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-all cursor-pointer',
                      selected
                        ? 'border-[#111827] bg-[#111827] text-white shadow-2xs'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white'
                    )}
                  >
                    <span>{f.label}</span>
                    <span
                      className={clsx(
                        'tabular-nums rounded px-1.5 py-0.5 text-xs font-medium leading-none',
                        selected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Dynamic Cross-Deal Search Alerts */}
        {showsDualYuanlan && (
          <div
            data-testid="dual-deal-search-alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/85 px-5 py-4 text-sm text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-semibold">
                  远岚零售科技存在 2 笔独立审批商机（严防串线）
                </div>
                <div className="mt-1 text-xs leading-5 text-amber-900/90">
                  <span className="font-mono-code font-medium">OPP-101</span>（PR-TECH-06 · ¥48.6万 · 林乔）与{' '}
                  <span className="font-mono-code font-medium">OPP-102</span>（PR-STORE-19 · ¥16.8万 · 傅琳）共用内部群并有 4 位交叉人物
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen('crossDealDrawerOpen', true)}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-medium text-amber-900 shadow-2xs hover:bg-amber-100 cursor-pointer"
            >
              并排比对
            </button>
          </div>
        )}

        {matchedCrossPerson && (
          <div
            data-testid="cross-person-search-alert"
            className="rounded-xl border border-blue-200 bg-blue-50/75 px-5 py-4 text-sm text-blue-950"
          >
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <Users className="h-4 w-4 text-blue-700" />
              <span>跨商机人物消歧 · {matchedCrossPerson.name}</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
              <div className="rounded-lg border border-blue-200/70 bg-white/85 p-3">
                <div className="font-mono-code text-xs font-medium text-blue-800">
                  OPP-101 · PR-TECH-06
                </div>
                <div className="mt-1 leading-6 text-slate-700">{matchedCrossPerson.opp101Role}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white/85 p-3">
                <div className="font-mono-code text-xs font-medium text-slate-700">
                  OPP-102 · PR-STORE-19
                </div>
                <div className="mt-1 leading-6 text-slate-700">{matchedCrossPerson.opp102Role}</div>
              </div>
            </div>
            <div className="mt-2.5 text-xs font-medium text-amber-800">
              {matchedCrossPerson.risk}
            </div>
          </div>
        )}

        {/* Full 10-Opportunity Table with "下一步" column & hover-only row actions */}
        <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[13px] font-medium text-slate-600">
                  <th className="px-3 py-3 font-medium xl:px-4 whitespace-nowrap">商机</th>
                  <th className="px-2.5 py-3 font-medium xl:px-3">客户与负责</th>
                  <th className="px-2.5 py-3 font-medium xl:px-3">下一步</th>
                  <th className="px-2.5 py-3 font-medium xl:px-3 whitespace-nowrap">CRM / 结单</th>
                  <th className="px-2.5 py-3 font-medium xl:px-3 whitespace-nowrap">实证水位</th>
                  <th className="px-2.5 py-3 text-right font-medium xl:px-3 whitespace-nowrap">金额</th>
                  <th className="px-2.5 py-3 font-medium xl:px-3">风险焦点</th>
                  <th className="px-3 py-3 text-right font-medium xl:px-4 whitespace-nowrap" aria-label="操作" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                      未匹配到符合「{query}」的商机记录
                    </td>
                  </tr>
                ) : (
                  filtered.map((opp, rowIdx) => {
                    const isMain = opp.opportunity_id === 'OPP-101';
                    const isYuanlanSibling = opp.opportunity_id === 'OPP-102';
                    const isKeyboardFocused = focusedRowIndex === rowIdx;
                    const primaryTag = opp.risk_tags[0] ? polishBusinessText(opp.risk_tags[0]) : '';
                    const overflowTagCount = Math.max(0, opp.risk_tags.length - 1);
                    const isCrossDealTag =
                      opp.is_cross_deal_account && primaryTag.includes('防串线');
                    const isCriticalTodayTag =
                      !isCrossDealTag &&
                      (primaryTag.includes('越权') || primaryTag.includes('越界'));

                    return (
                      <tr
                        key={opp.opportunity_id}
                        ref={(el) => {
                          rowRefs.current[opp.opportunity_id] = el;
                        }}
                        data-testid={`portfolio-row-${opp.opportunity_id}`}
                        data-focused={isKeyboardFocused ? 'true' : undefined}
                        onClick={() => {
                          if (isMain) {
                            setViewMode('L2');
                          } else {
                            setQuickAuditOppId(opp.opportunity_id);
                          }
                        }}
                        className={clsx(
                          'group transition-colors cursor-pointer',
                          isKeyboardFocused
                            ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-300'
                            : isMain
                              ? 'bg-blue-50/25 hover:bg-blue-50/55'
                              : isYuanlanSibling && showsDualYuanlan
                                ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                : 'hover:bg-slate-50/85'
                        )}
                      >
                        {/* ID + PO (demoted subtle styling) */}
                        <td className="px-3 py-3.5 align-middle xl:px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              title={
                                isMain
                                  ? '重点协同商机 · 同客户双单'
                                  : opp.is_cross_deal_account
                                    ? '同客户双商机'
                                    : undefined
                              }
                              className={clsx(
                                'h-2 w-2 rounded-full shrink-0',
                                isMain
                                  ? 'bg-blue-600'
                                  : opp.is_cross_deal_account
                                    ? 'bg-slate-400'
                                    : 'bg-slate-300'
                              )}
                            />
                            <span className="font-mono-code text-[13px] font-medium text-slate-700">
                              {opp.opportunity_id}
                            </span>
                          </div>
                          <div className="font-mono-code mt-0.5 pl-4 text-xs text-slate-500">
                            {opp.po_request_id}
                          </div>
                        </td>

                        {/* Account + BU & Owner sub-line (P1-8) */}
                        <td
                          className="px-2.5 py-3.5 align-middle xl:px-3"
                          title={`${opp.account_name} · ${opp.name}`}
                        >
                          <div className="text-sm font-medium text-[#111827]">
                            {opp.account_name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span className="max-w-[190px] truncate xl:max-w-[230px]">
                              {opp.business_unit} · {opp.owner_name}
                              {opp.owner_mismatch_with_account
                                ? `（主责${opp.account_owner_name}）`
                                : ''}
                            </span>
                            {isYuanlanSibling && opp102RoutedTasksCount > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void switchRole('S-05');
                                }}
                                className="text-xs font-medium text-blue-700 underline hover:text-blue-900 cursor-pointer"
                              >
                                转归 {opp102RoutedTasksCount}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* P1-8: Next Step Column */}
                        <td
                          data-testid={`portfolio-next-step-${opp.opportunity_id}`}
                          className="max-w-[200px] px-2.5 py-3.5 align-middle xl:max-w-[240px] xl:px-3"
                        >
                          <div className="truncate text-sm font-medium text-slate-800">
                            {getOpportunityNextStep(opp)}
                          </div>
                        </td>

                        {/* CRM Stage & Expected Close */}
                        <td className="px-2.5 py-3.5 align-middle xl:px-3 whitespace-nowrap">
                          <div className="text-sm font-medium text-slate-800">{opp.crm_stage}</div>
                          <div className="tabular-nums mt-0.5 text-xs text-slate-500">
                            <span className="font-mono-code">{opp.expected_close_date.slice(5)}</span>
                            <span className="ml-1.5 text-slate-600">
                              剩 {opp.days_to_expected_close} 天
                            </span>
                          </div>
                        </td>

                        {/* P1-2: Truth Stage — amber highlight ONLY when CRM & Truth have gap; neutral grey otherwise */}
                        <td className="px-2.5 py-3.5 align-middle xl:px-3 whitespace-nowrap">
                          <TruthStageBadge
                            stage={opp.truth_stage}
                            inflated={false}
                            compact
                            muted={!opp.is_stage_inflated}
                          />
                        </td>

                        {/* Amount & Quote (WCAG AA contrast on "估算") */}
                        <td className="px-2.5 py-3.5 text-right align-middle xl:px-3 whitespace-nowrap">
                          <div className="tabular-nums font-mono-code text-sm font-semibold text-[#111827]">
                            {formatCnyWan(opp.amount_cny)}
                          </div>
                          <div className="mt-0.5 text-xs">
                            {opp.has_formal_quote ? (
                              <span
                                className="text-amber-700"
                                title={opp.amount_reference_id || undefined}
                              >
                                {opp.quote_accepted ? '报价已签' : '报价待签'}
                              </span>
                            ) : (
                              <span className="text-slate-500">估算</span>
                            )}
                          </div>
                        </td>

                        {/* Primary Risk Focus (Dual-Deal clickable neutral grey tag; red strictly <= 2 rows) */}
                        <td
                          className="max-w-[175px] px-2.5 py-3.5 align-middle xl:max-w-[220px] xl:px-3"
                          title={opp.risk_tags.map((t) => polishBusinessText(t)).join(' · ')}
                        >
                          <div className="flex items-center gap-1.5">
                            {isCrossDealTag ? (
                              <button
                                type="button"
                                data-testid={isMain ? 'open-cross-deal-drawer' : undefined}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setModalOpen('crossDealDrawerOpen', true);
                                }}
                                title="点击并排比对远岚两笔独立商机"
                                className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-slate-200 bg-slate-100/80 px-2 py-0.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-200/70 cursor-pointer"
                              >
                                <GitCompareArrows className="h-3 w-3 shrink-0 text-slate-500" />
                                <span className="truncate">{primaryTag}</span>
                              </button>
                            ) : primaryTag ? (
                              <span
                                className={clsx(
                                  'truncate rounded-md border px-2 py-0.5 text-xs font-medium',
                                  isCriticalTodayTag
                                    ? 'border-rose-200 bg-rose-50/75 text-rose-700'
                                    : 'border-slate-200 bg-slate-50 text-slate-600'
                                )}
                              >
                                {primaryTag}
                              </span>
                            ) : null}
                            {overflowTagCount > 0 && (
                              <span className="shrink-0 tabular-nums text-xs text-slate-500">
                                +{overflowTagCount}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Action: Primary button on OPP-101; clean hover-reveal hint on other 9 rows */}
                        <td className="px-3 py-3.5 text-right align-middle xl:px-4 whitespace-nowrap">
                          {isMain ? (
                            <button
                              type="button"
                              data-testid="enter-opp101-workspace"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewMode('L2');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-[13px] font-medium text-white shadow-2xs hover:bg-[#1E40AF] cursor-pointer"
                            >
                              <span>进入工作台</span>
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span
                              className={clsx(
                                'inline-flex items-center gap-1 text-[13px] font-medium text-blue-700 transition-opacity',
                                isKeyboardFocused
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100'
                              )}
                            >
                              <span>快报</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
