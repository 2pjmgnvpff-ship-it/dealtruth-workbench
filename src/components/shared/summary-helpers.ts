import type {
  CompetitorComparisonCard,
  EvidenceClaim,
  OpportunityBlocker,
} from '@/lib/types';
import { polishBusinessText, polishHeadline } from '@/lib/text-polish';

/** 通用短句提炼：去前缀标签、按句首自然切分并平滑截断，兼容动态 LLM 实时输出 */
export function extractFocalHeadline(text: string, maxChars = 24): string {
  const cleaned = polishHeadline(text)
    .replace(/^(11-19\s*必须第一时间止血纠偏[。:：]?|严禁承诺|立刻|需|注意)[:：\s]*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned.replace(/[。！!；;，,]+$/, '');

  const firstSentence = cleaned.split(/[。！？!?\n；;]/)[0]?.trim() ?? cleaned;
  if (firstSentence.length <= maxChars && firstSentence.length >= Math.min(8, maxChars)) {
    return firstSentence.replace(/[，,：:]+$/, '');
  }

  return `${cleaned.slice(0, maxChars - 1).replace(/[，,：:、；;]+$/, '')}…`;
}

/** 预览截断：用于渐进披露默认折叠态，避免长段全文平铺在首屏 DOM 中 */
export function truncatePreview(text: string, maxChars = 72): string {
  const normalized = polishBusinessText(text).replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 1).replace(/[，,、；;：:\s]+$/, '')}…`;
}

const BASELINE_INFLATION_SHORTS: Array<{ match: string; short: string }> = [
  { match: '2026-11-30', short: '11-30 无客户采购承诺' },
  { match: '唐问溪', short: '安全未入场，部署说明缺 4 栏' },
  { match: '120 条', short: '120 条草稿遭否认，缺验收人' },
  { match: 'Q-101-R1', short: '48.6 万未接受，R2 已锁死' },
];

export function getShortInflationReasons(reasons: string[]): string[] {
  return reasons.map((r) => {
    const hit = BASELINE_INFLATION_SHORTS.find((m) => r.includes(m.match));
    return hit ? hit.short : extractFocalHeadline(r, 16);
  });
}

const BASELINE_L4_HEADLINES: Record<string, { focal: string; handoff: string }> = {
  'E-08': {
    focal: '补齐六环数据流，切忌口头承诺「境内即不出境」',
    handoff: '补齐六环数据流，切忌口头承诺不出境',
  },
  'E-09': {
    focal: '拆分「托管两周试用 + 客户侧另排期」，禁用两周可用',
    handoff: '拆分为托管两周与客户侧另排期',
  },
  'E-13': {
    focal: '撤销 120 条草稿，改签小样本四定责任矩阵',
    handoff: '撤回 120 条草稿，签四定责任矩阵',
  },
};

export function getL4FocalHeadline(claim: EvidenceClaim): string {
  const preset = BASELINE_L4_HEADLINES[claim.claim_id];
  if (preset) return preset.focal;
  return extractFocalHeadline(claim.action_constraint || claim.statement, 24);
}

export function getL4HandoffHeadline(claim: EvidenceClaim): string {
  const preset = BASELINE_L4_HEADLINES[claim.claim_id];
  if (preset) return preset.handoff;
  return extractFocalHeadline(claim.action_constraint || claim.statement, 18);
}

const BASELINE_BLOCKER_SHORTS: Record<string, string> = {
  'BLK-01': '补齐六环数据边界、纠偏「两周可用」并约安全入场',
  'BLK-02': '补交拖欠 12 天 OTEL 字段清单与差评回溯演示',
  'BLK-03': '撤销 120 条草稿，锁定小样本四定责任人',
  'BLK-04': '给首期范围拆分菜单，解锁商务 R2 报价',
  'BLK-05': '应对 Langfuse 与自研脚本的 TCO 及治理对比',
};

export function getBlockerShortTitle(blocker: OpportunityBlocker): string {
  return BASELINE_BLOCKER_SHORTS[blocker.blocker_id] ?? extractFocalHeadline(blocker.title, 22);
}

export function getCompetitorOneLiner(card: CompetitorComparisonCard): string {
  if (card.competitor.toLowerCase().includes('langfuse')) {
    return '聚焦生产 EE 付费墙、无中国节点与 6 组件运维 TCO';
  }
  if (card.competitor.includes('自研')) {
    return '算清 2 人年底机会成本与运维黑洞，先补字段清单';
  }
  return extractFocalHeadline(card.hengzhun_guidance, 24);
}

export function getShortClaimSummary(claim: EvidenceClaim): string {
  return extractFocalHeadline(claim.statement, 26);
}

export function getShortStakeholderTitle(title: string): string {
  return title
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}
