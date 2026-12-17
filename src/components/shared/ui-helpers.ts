import type {
  ChangeImpactReport,
  ColleagueTask,
  EvidenceGrade,
  OpportunityPortfolioSummary,
  ProgressionProofType,
  RiskFilterCategory,
  SourceRecordKind,
  StakeholderEngagementStatus,
  TruthStage,
  WorkbenchRole,
  WorkspaceBootstrapPayload,
} from '@/lib/types';
import { computeChangeReconfirmCounts } from '@/lib/dependency-graph';
import { polishBusinessText } from '@/lib/text-polish';

export function formatCnyWan(amountCny: number): string {
  const wan = amountCny / 10000;
  return `¥${wan.toFixed(1)}万`;
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const normalized = iso.replace('T', ' ');
  if (normalized.length >= 16) {
    return normalized.slice(5, 16);
  }
  return normalized.slice(0, 16);
}

export function formatFullDate(iso?: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16);
}

export const STAGE_ORDER: Record<TruthStage, number> = {
  S1: 1,
  S2: 2,
  S3: 3,
  S4: 4,
  S5: 5,
};

/** 单一事实源计算当前商机的实证推进阶段，保证左栏、体检与交接视图 100% 同源 */
export function computeCurrentTruthStage(
  bootstrap: WorkspaceBootstrapPayload,
  oppId = 'OPP-101'
): TruthStage {
  const oppSummary = bootstrap.portfolio_summaries.find((o) => o.opportunity_id === oppId);
  let stage: TruthStage =
    oppId === bootstrap.active_dossier.opportunity_id
      ? bootstrap.active_dossier.truth_stage
      : (oppSummary?.truth_stage ?? 'S1');

  for (const rec of bootstrap.progression_records) {
    if (rec.opportunity_id === oppId && rec.gate_passed) {
      if (STAGE_ORDER[rec.verified_stage] > STAGE_ORDER[stage]) {
        stage = rec.verified_stage;
      }
    }
  }
  return stage;
}

/**
 * V4 统一 4 档语义状态色表（P0-2 / P1-2）：
 * - 红：今天必须由你处理（会前待纠偏口径、阻塞、跨单拦截）
 * - 琥珀：在等别人 / 待确认（S1/S2、待签认、待重确认、仅转述）
 * - 绿：已完成 / 已书面确认（S3/S4/S5、已签认、客户亲口 L1、已纠正）
 * - 灰：背景与边界信息（防串线提醒、历史口径、估算金额、无落差常规阶段）
 */
export const TRUTH_STAGE_META: Record<
  TruthStage,
  {
    code: TruthStage;
    label: string;
    shortLabel: string;
    proofType: ProgressionProofType;
    requirement: string;
    colorClass: string;
    dotClass: string;
    textClass: string;
  }
> = {
  S1: {
    code: 'S1',
    label: 'S1 · 口头意向',
    shortLabel: 'S1 口头意向',
    proofType: 'verbal_intent',
    requirement: '客户口头关注或同事转述（不可作为正式推进凭据）',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
  },
  S2: {
    code: 'S2',
    label: 'S2 · 待确认方案',
    shortLabel: 'S2 待确认方案',
    proofType: 'draft_pending',
    requirement: '已外发方案、报价或试用草稿，尚未获得客户书面确认',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
  },
  S3: {
    code: 'S3',
    label: 'S3 · 已确认下一步',
    shortLabel: 'S3 已确认下一步',
    proofType: 'committed_next_step',
    requirement: '须绑定客户书面确认原文、明确客户确认人与具体里程碑范围',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700',
  },
  S4: {
    code: 'S4',
    label: 'S4 · PoC 验收通过',
    shortLabel: 'S4 PoC 验收通过',
    proofType: 'poc_formal_acceptance',
    requirement: '须挂接客户指定验收人签认的 PoC 验收报告及固定测试样本集',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700',
  },
  S5: {
    code: 'S5',
    label: 'S5 · 签约凭据已归档',
    shortLabel: 'S5 签约已归档',
    proofType: 'formal_receipt',
    requirement: '须归档正式 PO、用印合同或中标回执，且采购立项号严格匹配当前商机',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
  },
};

export const PROOF_TYPE_LABELS: Record<ProgressionProofType, string> = {
  verbal_intent: '口头意向 / 群内或微信转述（最高记为 S1）',
  draft_pending: '我方方案 / 报价 / 试用草稿（最高记为 S2）',
  committed_next_step: '客户书面确认范围与下一步里程碑（支撑 S3）',
  poc_formal_acceptance: '客户验收人签认的 PoC 验收报告（支撑 S4）',
  formal_receipt: '正式 PO / 用印合同 / 采购立项回执（支撑 S5）',
};

export const EVIDENCE_GRADE_META: Record<
  EvidenceGrade,
  {
    grade: EvidenceGrade;
    label: string;
    shortLabel: string;
    bgClass: string;
    dotClass: string;
    description: string;
  }
> = {
  L1: {
    grade: 'L1',
    label: '客户亲口确认',
    shortLabel: '客户亲口',
    bgClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    description: '客户本人在外部群聊或正式会议中直接表态（含同意事项与边界要求）',
  },
  L2: {
    grade: 'L2',
    label: '同事或中间人转述',
    shortLabel: '二手转述',
    bgClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    description: '经中间人转述或销售手写跟进记录，需与客户原话交叉核对',
  },
  L3: {
    grade: 'L3',
    label: '待核实草稿 / 推断',
    shortLabel: '待核实',
    bgClass: 'bg-slate-100 text-slate-700 border-slate-200 border-dashed',
    dotClass: 'bg-slate-400',
    description: '销售预测、尚未确认的方案草稿或待补齐材料，不可作为推进凭据',
  },
  L4: {
    grade: 'L4',
    label: '口径冲突 · 需先纠偏',
    shortLabel: '需先纠偏',
    bgClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
    description: '此前对外表述与内部核定边界不一致，建议会前礼貌对齐修正',
  },
};

export interface RoleMeta {
  role: WorkbenchRole;
  name: string;
  title: string;
  shortTag: string;
  scopeNote: string;
  accentClass: string;
  isCrossOppRole?: boolean;
}

export const WORKBENCH_ROLES: RoleMeta[] = [
  {
    role: 'S-01',
    name: '林乔',
    title: '大客户销售 AE（主视角）',
    shortTag: '销售 AE',
    scopeNote: '全盘推进商机、定制对客话术、发起协办与确认方案修订',
    accentClass: 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100',
  },
  {
    role: 'S-02',
    name: '贺言',
    title: '售前架构师 SA',
    shortTag: '售前 SA',
    scopeNote: '负责演示准备、接入字段清单与 PoC 技术范围确认（跨三群防混料）',
    accentClass: 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100',
  },
  {
    role: 'S-03',
    name: '邱时',
    title: '交付经理',
    shortTag: '交付经理',
    scopeNote: '把关数据出境边界、环境排期与需求变动后的重新签认',
    accentClass: 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100',
  },
  {
    role: 'S-04',
    name: '陶遥',
    title: '商务经理',
    shortTag: '商务经理',
    scopeNote: '把关首期范围拆分与正式报价审批，守住报价底线',
    accentClass: 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100',
  },
  {
    role: 'HANDOFF',
    name: '接手同事',
    title: '30 秒商机交接简报',
    shortTag: '交接简报',
    scopeNote: '一屏速览真实阶段、会前防踩雷要点、待办闭环与同客户边界',
    accentClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  {
    role: 'S-05',
    name: '傅琳',
    title: '门店线客户经理（OPP-102）',
    shortTag: '门店线联动',
    scopeNote: '独立承接华东 12 店托管试点（PR-STORE-19）转归事项，避免串单',
    accentClass: 'bg-slate-100 text-slate-800 border-slate-300',
    isCrossOppRole: true,
  },
];

export function getRoleMeta(role: WorkbenchRole): RoleMeta {
  return WORKBENCH_ROLES.find((r) => r.role === role) ?? WORKBENCH_ROLES[0];
}

export const TASK_STATUS_META: Record<
  ColleagueTask['status'],
  { label: string; className: string; dotClass: string }
> = {
  DRAFT: {
    label: '草稿',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClass: 'bg-slate-400',
  },
  ASSIGNED: {
    label: '待确认',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  CONFIRMED: {
    label: '已确认',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  NEEDS_RECONFIRM: {
    label: '待重确认',
    className: 'bg-amber-50 text-amber-800 border-amber-300 font-medium',
    dotClass: 'bg-amber-500',
  },
  BLOCKED: {
    label: '已阻塞',
    className: 'bg-rose-50 text-rose-700 border-rose-200 font-medium',
    dotClass: 'bg-rose-500',
  },
};

export const STAKEHOLDER_STATUS_META: Record<
  StakeholderEngagementStatus,
  { label: string; dotClass: string; textClass: string; badgeClass: string }
> = {
  ACTIVE: {
    label: '已沟通',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  RELAYED_ONLY: {
    label: '仅转述',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  GHOST_UNREACHED: {
    label: '未触达',
    dotClass: 'border border-slate-400 bg-white',
    textClass: 'text-slate-500',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export const SOURCE_KIND_LABELS: Record<SourceRecordKind, string> = {
  crm_account: 'CRM 客户档案',
  crm_opportunity: 'CRM 商机主表',
  sales_followup: 'CRM 跟进记录（转述）',
  feishu_message: '飞书群聊消息',
  feishu_meeting: '飞书会议纪要',
  feishu_meeting_excerpt: '飞书会议原话摘录',
  artifact: '报价 / 方案材料',
  ingested_record: '新录入沟通记录',
  hengzhun_spec: '衡准产品能力边界',
  hengzhun_case: '衡准客户案例范围',
  verified_competitor: '独立核实官方资料',
  progression_proof: '推进确认凭据',
};

export const RISK_FILTER_CONFIG: Array<{
  id: RiskFilterCategory;
  label: string;
  shortLabel: string;
}> = [
  { id: 'ALL', label: '全部', shortLabel: '全部' },
  { id: 'CLAIM_CONFLICT', label: '待纠偏', shortLabel: '待纠偏' },
  { id: 'CROSS_DEAL', label: '双商机', shortLabel: '双商机' },
  { id: 'SECURITY_GOVERNANCE', label: '安全卡点', shortLabel: '安全卡点' },
  { id: 'STAKEHOLDER_GAP', label: '关键人缺位', shortLabel: '关键人缺位' },
  { id: 'COMPETITOR_PRESSURE', label: '竞品', shortLabel: '竞品' },
];

// ==================== P0-1 同屏计数绝对单一真相源 ====================

export interface UnifiedWaitingItem {
  key: string;
  side: 'INTERNAL' | 'CLIENT';
  personName: string;
  role: string;
  taskId?: string;
  reason?: string;
  waitingFor: string;
  dueAt: string;
  status: 'WAITING' | 'RESOLVED';
}

/** 合并并按人员去重 needs_reconfirm 与 waiting_on_board */
export function buildMergedWaitingList(change: ChangeImpactReport): UnifiedWaitingItem[] {
  const map = new Map<string, UnifiedWaitingItem>();

  for (const item of change.impact_matrix.needs_reconfirm) {
    const key = `INTERNAL:${item.assignee_name.trim()}`;
    map.set(key, {
      key,
      side: 'INTERNAL',
      personName: item.assignee_name,
      role: item.assignee_role,
      taskId: item.task_id,
      reason: polishBusinessText(item.why_affected),
      waitingFor: polishBusinessText(item.waiting_for_result),
      dueAt: item.suggested_due_at,
      status: 'WAITING',
    });
  }

  for (const w of change.waiting_on_board) {
    const key = `${w.side}:${w.person_name.trim()}`;
    const existing = map.get(key);
    if (existing) {
      if (w.status === 'RESOLVED') existing.status = 'RESOLVED';
      if (!existing.waitingFor && w.waiting_for_result) {
        existing.waitingFor = polishBusinessText(w.waiting_for_result);
      }
      continue;
    }
    map.set(key, {
      key,
      side: w.side,
      personName: w.person_name,
      role: w.role,
      waitingFor: polishBusinessText(w.waiting_for_result),
      dueAt: w.due_at,
      status: w.status,
    });
  }

  return Array.from(map.values());
}

export interface ReconfirmCountSummary {
  total: number;
  internal: number;
  client: number;
}

/**
 * P0-1 单一真相源 Selector：直接复用前后端共享的 computeChangeReconfirmCounts，
 * 顶部恢复横幅、Tab 3 数字卡、Tab 5 交接页全部从此函数取值，彻底杜绝“横幅 3 vs 卡片 4”。
 */
export function selectChangeReconfirmCounts(
  bootstrap: WorkspaceBootstrapPayload,
  changeId?: string | null
): ReconfirmCountSummary {
  const targetId =
    changeId ?? bootstrap.recovery_banner?.change_id ?? bootstrap.change_events[0]?.change_id;
  const change = targetId
    ? bootstrap.change_events.find((c) => c.change_id === targetId)
    : undefined;

  if (change) {
    const counts = computeChangeReconfirmCounts(change, bootstrap.colleague_tasks);
    return {
      total: counts.total_reconfirm_count,
      internal: counts.internal_reconfirm_count,
      client: counts.client_reconfirm_count,
    };
  }

  const banner = bootstrap.recovery_banner;
  if (banner) {
    return {
      total: banner.total_reconfirm_count,
      internal: banner.internal_reconfirm_count,
      client: banner.client_reconfirm_count,
    };
  }

  return { total: 0, internal: 0, client: 0 };
}

export function formatReconfirmSummaryText(counts: ReconfirmCountSummary): string {
  if (counts.client > 0) {
    return `${counts.total} 待确认（含客户 ${counts.client}）`;
  }
  return `${counts.total} 待确认`;
}

// ==================== P1-8 看板「下一步」真实事实读取 ====================

const FALLBACK_NEXT_STEPS: Record<string, string> = {
  'OPP-101': '11-19 复盘三件套',
  'OPP-102': '12 月上旬区域预算会',
  'OPP-103': '补齐安全架构图待复审',
  'OPP-104': '补齐 26 条残缺样本',
  'OPP-105': '补齐数学评分与验收人',
  'OPP-106': '拆清模型与集群成本账单',
  'OPP-107': '撤回免费交付并重报价',
  'OPP-108': '约见总监重排复会',
  'OPP-109': '双账号权限隔离实测',
  'OPP-110': '确认虚构制度样本与评分人',
};

export function getOpportunityNextStep(opp: OpportunityPortfolioSummary): string {
  if (opp.next_step_label && opp.next_step_label.trim()) {
    return polishBusinessText(opp.next_step_label);
  }
  return FALLBACK_NEXT_STEPS[opp.opportunity_id] ?? '待对齐下一步里程碑';
}

export { cleanBusinessCopy } from '@/lib/diff-utils';
export { polishBusinessText } from '@/lib/text-polish';
