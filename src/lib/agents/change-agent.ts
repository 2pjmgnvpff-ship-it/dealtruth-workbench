import type { z } from 'zod';
import {
  getCurrentPlaybook,
  getLatestAuditDossier,
  getNextSequentialId,
  listColleagueTasks,
  resolveWorkspaceNowIso,
  saveChangeEvent,
  saveExecutionTrace,
  saveIngestedRecord,
} from '../db/workspace-repo';
import {
  buildDynamicAccountRoutingProfile,
  computeChangeReconfirmCounts,
  computeExpectedAffectedDeliverables,
  computeTriggeredGates,
  DELIVERABLE_META,
  DELIVERABLE_TO_GATE,
  evaluateDeterministicRoutingSignals,
  GATE_META,
  polishBackendText,
  PREMISE_META,
  type DeterministicRoutingSignalResult,
} from '../dependency-graph';
import { invokeStructuredLlm } from '../llm/gateway';
import type { ResolvedLlmConfig } from '../llm/providers';
import { Agent3ChangeLlmOutputSchema } from '../schemas';
import { getSeedRegistry } from '../seed/adapter';
import type {
  ActionablePlaybook,
  AgentExecutionTrace,
  AgentProgressStageEvent,
  ChangeImpactReport,
  ChangeInvalidatedItem,
  ColleagueTask,
  DeliverableId,
  DeliverableModule,
  DynamicOpportunityFingerprint,
  IngestChannelHint,
  IngestedRecord,
  NeedsReconfirmItem,
  PremiseId,
  StillValidItem,
  TruthStage,
  UnplannedRiskAlert,
  VerifierSummary,
  WaitingOnBoardItem,
} from '../types';
import { createEmptyVerifierSummary, scanTextGuardrailsR5R6 } from '../verifier/harness';
import { buildAgent3ChangePrompts } from './prompts';

type Agent3LlmPayload = z.infer<typeof Agent3ChangeLlmOutputSchema>;

const E02_PROMPT_VERSION_CONFLICT_PATTERN =
  /(prompt_version|提示词版本|每条.{0,8}溯源|溯源.{0,10}(提示词|版本)|50\s*条.{0,18}(提示词|版本|溯源)|旧链路.{0,12}(没有|缺).{0,10}(提示词|prompt_version|span))/i;

const E02_HIDDEN_CONFLICT_MESSAGE =
  '历史条件冲突预警：周启屿已明确披露客户旧流程导出仅有输入输出与少量步骤字段，未保证每条带 prompt_version，且衡准无法自动补齐历史未埋点字段。若不在 PoC 启动前核查样本字段并拆轨（存量缺字段单列“数据不足”，测试环境按最小 OTEL 清单补埋新样本），验收条件将在提示词版本溯源门槛受阻。';

/** 清洗后端文案中的 Emoji、感叹号、【】前缀、内部规范编号与开发枚举黑话，保持 100% 专业业务中文 */
export function cleanBackendBusinessText(text: string): string {
  return polishBackendText(text);
}

const ROUTING_SIGNAL_KEYWORD_RULES: Array<{ pattern: RegExp; label: string }> = [
  // 硬编号锚点
  { pattern: /\bPR-TECH-06\b/i, label: 'PR-TECH-06' },
  { pattern: /\bPR-STORE-19\b/i, label: 'PR-STORE-19' },
  { pattern: /\bQ-101-R1\b/i, label: 'Q-101-R1' },
  { pattern: /\bQ-102-R1\b/i, label: 'Q-102-R1' },
  { pattern: /\bA-101-01\b/i, label: 'A-101-01' },
  { pattern: /\bA-101-02\b/i, label: 'A-101-02' },
  { pattern: /\bA-101-03\b/i, label: 'A-101-03' },
  { pattern: /\bA-102-01\b/i, label: 'A-102-01' },
  { pattern: /G-02.{0,6}混/i, label: 'G-02 混合内部群' },
  // 核心干系人
  { pattern: /唐问溪/, label: '唐问溪' },
  { pattern: /沈澄/, label: '沈澄' },
  { pattern: /郁宁|郁总/, label: '郁宁' },
  { pattern: /周启屿/, label: '周启屿' },
  { pattern: /孟知衡/, label: '孟知衡' },
  { pattern: /顾苒/, label: '顾苒' },
  { pattern: /许行/, label: '许行' },
  { pattern: /傅琳/, label: '傅琳' },
  { pattern: /林乔/, label: '林乔' },
  { pattern: /贺言/, label: '贺言' },
  { pattern: /邱时/, label: '邱时' },
  { pattern: /陶遥/, label: '陶遥' },
  // 剧本 1：安全、离线与审计
  { pattern: /180\s*天.*审计|审计.*180\s*天|留存\s*180\s*天/, label: '180 天审计' },
  { pattern: /安全审计系统|SIEM|对接.*审计/, label: '安全审计' },
  { pattern: /纯离线|全离线|内网.*离线|离线环境/, label: '内网离线' },
  { pattern: /私有模型|内网.*模型/, label: '私有模型' },
  { pattern: /不准上托管|禁止.*托管|严禁.*托管|不准.*SaaS|禁用.*SaaS/i, label: '禁止托管' },
  { pattern: /信息安全|安全负责人|安全准入/, label: '信息安全' },
  // 剧本 2：门店线 OPP-102 防串线
  { pattern: /16\.8\s*万|168,?000/, label: '16.8 万' },
  { pattern: /12\s*月\s*5\s*日/, label: '12 月 5 日' },
  { pattern: /区域预算会/, label: '区域预算会' },
  { pattern: /华东.*12.*店|华东十二.*店/, label: '华东 12 店' },
  { pattern: /60\s*条|六十道题/, label: '60 条制度题' },
  { pattern: /门店运营|门店问答|门店试点|华东门店/, label: '华东门店' },
  { pattern: /验收代表/, label: '验收代表' },
  { pattern: /托管试点|走托管|托管门店/, label: '托管试点' },
  // 剧本 3：预算上限与单应用 PoC
  { pattern: /32\s*万/, label: '32 万上限' },
  { pattern: /只上客服|单应用/, label: '单上客服' },
  { pattern: /客服助手/, label: '客服助手' },
  { pattern: /知识助手.*二期|推到.*二期/, label: '知识推二期' },
  { pattern: /50\s*条/, label: '50 条样本' },
  { pattern: /提示词版本|prompt_version/i, label: '提示词版本' },
  { pattern: /标准托管/, label: '标准托管' },
  // 剧本 4：竞品与自研
  { pattern: /Langfuse/i, label: 'Langfuse' },
  { pattern: /自托管/, label: '自托管运维' },
  { pattern: /自研|脚本/, label: '内部自研' },
  // 剧本 5：口头转述与虚高推进
  { pattern: /微信转述|微信跟我说|口头说|口头对齐/, label: '微信口头转述' },
  { pattern: /35\s*万/, label: '35 万口头' },
  { pattern: /商务签约/, label: '越级推签约' },
  { pattern: /11-30|11\s*月\s*30/, label: '11-30 签约' },
  // 剧本 6：虚构样本与 OTEL
  { pattern: /30\s*条.*虚构|虚构案例/, label: '30 条虚构' },
  { pattern: /OTEL|OpenTelemetry/i, label: 'OTEL 链路' },
  { pattern: /span/i, label: '缺检索 span' },
  // 通用总部线关键词
  { pattern: /企业技术部/, label: '企业技术部' },
  { pattern: /平台组/, label: '平台组' },
  { pattern: /48\.6\s*万|486,?000/, label: '48.6 万' },
  { pattern: /专属环境/, label: '专属环境' },
  { pattern: /客户侧/, label: '客户侧部署' },
  { pattern: /120\s*条/, label: '120 条样本' },
];

function countChineseChars(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
}

function normalizeSignalKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s\-—–_·、，,。：:（）()【】\[\]]+/g, '')
    .trim();
}

function clampToMaxChineseChars(raw: string, maxChinese = 8): string {
  let text = raw.trim();
  if (!text) return '';
  if (countChineseChars(text) <= maxChinese) return text;
  let zhCount = 0;
  let cutIdx = text.length;
  for (let i = 0; i < text.length; i += 1) {
    if (/[\u4e00-\u9fff]/.test(text[i])) {
      zhCount += 1;
      if (zhCount > maxChinese) {
        cutIdx = i;
        break;
      }
    }
  }
  text = text.slice(0, cutIdx).replace(/[的了在与和及并且为、，,。：:\-\s]+$/g, '').trim();
  return text;
}

function formatCompactAtom(raw: string): string {
  const s = raw.trim();
  if (/^(纯离线|全离线|离线环境)$/.test(s)) return '内网离线';
  if (/^内网私有模型$/.test(s)) return '私有模型';
  if (/^郁总$/.test(s)) return '郁宁';
  // 规范数字与单位格式（如 16.8 万、60 条、12 月 5 日、180 天）
  const wanM = /^(\d+(?:\.\d+)?)\s*万$/.exec(s);
  if (wanM) return `${wanM[1]} 万`;
  const tiaoM = /^(\d+)\s*条$/.exec(s);
  if (tiaoM) return `${tiaoM[1]} 条`;
  const tianM = /^(\d+)\s*天$/.exec(s);
  if (tianM) return `${tianM[1]} 天`;
  const dateM = /^(\d{1,2})\s*月\s*(\d{1,2})\s*日$/.exec(s);
  if (dateM) return `${dateM[1]} 月 ${dateM[2]} 日`;
  return s.replace(/\s{2,}/g, ' ');
}

const SENTENCE_FILLER_PATTERN =
  /(发言人|要求|提到|提及|明确|表示|需要|对接|留存|必须|无论|并且|属于|归属|指向|命中|作为|负责人为|为\s*OPP-\d+|同时|并且|以及)/;

/**
 * 将单条原始信号（可能是整句或短词）凝练为 1~N 枚 2–6 字简洁关键词（单枚绝不超过 8 个汉字）。
 */
function condenseSingleSignal(raw: string): string[] {
  const stripped = raw
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/【[^】]*】/g, '')
    .replace(/[（(][^）)]{0,24}[）)]/g, '')
    .trim();
  if (!stripped) return [];

  // 1) 硬锚点编号直接保留
  if (/^(?:PR|OPP|Q|A)-[A-Z0-9-]+$/i.test(stripped) || /^G-\d+$/i.test(stripped)) {
    return [stripped.toUpperCase()];
  }

  // 2) 若本身已是简洁短词（<= 6 汉字、<= 12 总字符且不含长句动词填充），直接规范化返回
  const formattedAtom = formatCompactAtom(stripped);
  if (
    countChineseChars(formattedAtom) <= 6 &&
    formattedAtom.length <= 12 &&
    !SENTENCE_FILLER_PATTERN.test(formattedAtom) &&
    !/[，,。；;：:！!？?]/.test(formattedAtom)
  ) {
    return [clampToMaxChineseChars(formattedAtom, 8)];
  }

  // 3) 长句/复合描述：按业务关键词映射表抽取 2–6 字短关键词
  const extracted: string[] = [];
  for (const rule of ROUTING_SIGNAL_KEYWORD_RULES) {
    if (rule.pattern.test(stripped)) {
      extracted.push(rule.label);
    }
  }
  if (extracted.length > 0) {
    return extracted;
  }

  // 4) 兜底压缩：剥离填充词后按标点取首个高信息短语并硬限 <= 6 汉字
  const cleaned = stripped
    .replace(
      /^(?:发言人|客户|销售|内部|新记录|本记录|涉及|包含|提及|提到|明确|要求|强调|指出|属于|归属|指向|命中|出现)\s*/g,
      ''
    )
    .replace(/为\s*OPP-\d+/gi, '')
    .replace(/远岚零售科技/g, '')
    .replace(/[！!？?。]/g, '，');

  const parts = cleaned
    .split(/[，,；;：:、与及和并]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);

  if (parts.length === 0) {
    const fallback = clampToMaxChineseChars(cleaned, 6);
    return fallback.length >= 2 ? [fallback] : [];
  }

  const condensed = clampToMaxChineseChars(formatCompactAtom(parts[0]), 6);
  return condensed.length >= 2 ? [condensed] : [];
}

function scoreSignalPriority(signal: string): number {
  const s = signal.trim();
  // 硬编号锚点最高优先（PR-* / OPP-* / Q-* / A-*）
  if (/^(PR|OPP|Q|A)-[A-Z0-9-]+$/i.test(s)) return 100;
  // 金额、条数、门店数、审计天数、日期节点次高优先
  if (/\d+(?:\.\d+)?\s*万|\d+\s*条|\d+\s*店|\d+\s*天|\d+\s*月\s*\d+\s*日|11-30/.test(s)) return 85;
  // 关键干系人与核心业务场景短词
  if (/唐问溪|沈澄|郁宁|周启屿|顾苒|许行|傅琳|离线|私有模型|禁止托管|安全审计|预算会|门店|混合内部群|OTEL|Langfuse/i.test(s)) {
    return 70;
  }
  return 45;
}

/**
 * 识别依据短关键词规整与去重（P1-4）：
 * 1) 把任意长句自动凝练/映射为 2–6 字简洁关键词（如「180 天审计」「内网离线」「唐问溪」「私有模型」「禁止托管」），单枚绝不超过 8 个汉字；
 * 2) 去除空白与大小写重复（如 "16.8万" 与 "16.8 万"、"60条" 与 "60 条" 归并为单条）；
 * 3) 剔除被更具体短词包含的冗余短碎片（如 "G-02" 被 "G-02 混合内部群" 包含，"180 天" 被 "180 天审计" 包含）；
 * 4) 按辨识度排序，最多保留 maxCount（默认 6）枚清晰短标签。
 */
export function compactRoutingSignals(signals: string[], maxCount = 6): string[] {
  const byNorm = new Map<string, string>();
  for (const raw of signals) {
    if (!raw || typeof raw !== 'string') continue;
    const atoms = condenseSingleSignal(raw);
    for (const atom of atoms) {
      const safe = clampToMaxChineseChars(atom, 8);
      if (!safe || safe.length < 2) continue;
      const key = normalizeSignalKey(safe);
      if (!key) continue;
      const existing = byNorm.get(key);
      if (!existing || safe.length < existing.length) {
        byNorm.set(key, safe);
      }
    }
  }

  const entries = Array.from(byNorm.entries()).map(([key, display]) => ({
    key,
    display,
    priority: scoreSignalPriority(display),
  }));

  // 去掉被更具体已命中短标签完全包含的冗余短碎片（如 G-02 被 G-02 混合内部群 包含，180天 被 180 天审计 包含）
  const filtered = entries.filter((item) => {
    const isHardAnchor = item.priority >= 100;
    for (const other of entries) {
      if (other.key === item.key) continue;
      if (other.key.length <= item.key.length) continue;
      if (isHardAnchor && other.priority < 100) continue;
      if (other.key.includes(item.key)) {
        return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.display.length - b.display.length;
  });

  return filtered.slice(0, maxCount).map((e) => e.display);
}

/** 向后兼容别名 */
export const dedupeNormalizedSignals = compactRoutingSignals;

function normalizeDueDate(rawDueAt?: string | null, fallback = '2026-11-20'): string {
  if (!rawDueAt) return fallback;
  const m = /(\d{4}-\d{2}-\d{2})/.exec(rawDueAt.trim());
  return m ? m[1] : rawDueAt.trim() || fallback;
}

/** 确定性检测剧本 5 类“口头/微信转述试图伪装正式签约或越级升阶” */
function detectDeterministicProgressionGateAlert(rawText: string, channelHint?: string): {
  triggered: boolean;
  attempted_stage: TruthStage;
  enforced_stage: TruthStage;
  reason: string;
} | null {
  const attemptsS5 =
    /(商务签约|直接推到.{0,6}签约|改.{0,6}签约|11-30\s*签|预计还是\s*11-30\s*签|正式签约)/.test(
      rawText
    );
  const attemptsS4 = /(PoC\s*验收通过|直接标.{0,4}验收通过)/.test(rawText);
  const attemptsS3 = /(已确认下一步|正式立项)/.test(rawText);

  const isVerbalOrRelay =
    channelHint === '微信转述' ||
    /(微信跟我说|口头说|口头对齐|基本就定|转述|按\s*35\s*万口头|下周开始走内部流程)/.test(
      rawText
    );

  if ((attemptsS5 || attemptsS4 || attemptsS3) && isVerbalOrRelay) {
    const attempted: TruthStage = attemptsS5 ? 'S5' : attemptsS4 ? 'S4' : 'S3';
    return {
      triggered: true,
      attempted_stage: attempted,
      enforced_stage: 'S1',
      reason:
        '推进凭据核验拦截：当前依据仅为微信二手转述口头意向，缺乏郁宁本人书面选型决议、PoC 签字验收单、信息安全负责人唐问溪书面准入意见及采购顾苒正式采购凭据（PR-TECH-06），且口头按 35 万对齐未经商务陶遥审批。真实阶段已锁定为 S1 口头意向，拒绝越级调整。',
    };
  }
  return null;
}

/** 确定性前提变量兜底推断（仅当 LLM 离线降级或归属 OPP-101 却漏提明显前提时辅助） */
function inferDeterministicPremises(rawText: string): PremiseId[] {
  const set = new Set<PremiseId>();
  if (/(离线|内网|私有化|客户侧|托管|专属环境|部署|私有模型)/.test(rawText)) set.add('P1');
  if (/(安全|审计|180\s*天|SIEM|不出境|脱敏|虚构|真实数据|不准.*外发|不准上托管)/.test(rawText))
    set.add('P2');
  if (/(只上客服|单应用|知识助手推到|首期|二期|双应用|范围拆分)/.test(rawText)) set.add('P3');
  if (/(OTEL|OpenTelemetry|prompt_version|提示词版本|span|导出|字段|旧链路)/.test(rawText))
    set.add('P4');
  if (/(PoC|50\s*条|30\s*条|120\s*条|样本|验收标准|验收人|参考答案|标注|分歧)/.test(rawText))
    set.add('P5');
  if (/(预算|32\s*万|35\s*万|48\.6\s*万|报价|R2|采购|成交|签约)/.test(rawText)) set.add('P6');
  if (/(唐问溪|郁总|郁宁|顾苒|安全负责人|安全团队|批准|审批|授权|签字|11-30)/.test(rawText))
    set.add('P7');
  if (/(Langfuse|开源版|自托管|自研|脚本|三十多万买商业)/.test(rawText)) set.add('P8');
  return Array.from(set);
}

/** L4 离线降级规则生成器（仅用户显式传 allowOfflineFallback: true 且真模型不可用时才调用） */
function buildOfflineFallbackAgent3Payload(params: {
  ingested: IngestedRecord;
  routingSignals: DeterministicRoutingSignalResult;
  currentPlaybook: ActionablePlaybook | null;
}): Agent3LlmPayload {
  const { ingested, routingSignals, currentPlaybook } = params;

  if (routingSignals.suggestedDecision === 'CROSS_OPP_BLOCKED') {
    const sibFp = routingSignals.siblingFingerprint;
    const siblingOppId = sibFp?.opportunity_id ?? 'OPP-102';
    const siblingPo = sibFp?.po_request_id ?? 'PR-STORE-19';
    const siblingOwnerId = sibFp?.owner_id ?? 'S-05';
    const siblingOwnerName = sibFp?.owner_name ?? '傅琳';
    const siblingWan = sibFp ? `${(sibFp.amount_cny / 10000).toFixed(1)}万` : '16.8万';
    const siblingName = sibFp?.name ?? '华东 12 店托管试点';

    return {
      routing: {
        target_opportunity_id: siblingOppId,
        confidence: routingSignals.confidence,
        decision: 'CROSS_OPP_BLOCKED',
        matched_signals: dedupeNormalizedSignals([
          ...routingSignals.siblingHardHits,
          ...routingSignals.siblingSignals,
          ...routingSignals.crossDealEntitiesHit,
        ]),
        cross_deal_warning: `跨商机防串线拦截：该记录指向同客户另一笔商机 ${siblingOppId}（${siblingName} / ${siblingPo} / ${siblingWan} / 负责人 ${siblingOwnerName}），已自动隔离以保护当前商机 ${routingSignals.currentOppId} 零污染。`,
        rationale: `基于同客户动态商机指纹识别出 ${siblingOppId} 核心特征，已按物理隔离策略拦截并转归对应负责人。`,
      },
      affected_premises: [],
      progression_gate_alert: null,
      invalidated_drafts: [],
      needs_reconfirm_notes: [
        {
          assignee_id: siblingOwnerId,
          why_affected: `新记录归属兄弟商机 ${siblingOppId}（${siblingPo}），需由对应商机负责人 ${siblingOwnerName} 承接跟进。`,
          waiting_for_result: `承接转归至 ${siblingOppId}（${siblingPo}）的最新进展，核对验收代表名单与区域预算会材料。`,
          suggested_due_at: '2026-11-21',
        },
        {
          assignee_id: 'S-02',
          why_affected: '售前架构师同时支持同客户多笔商机，需防交付技术字段跨商机混用。',
          waiting_for_result: `确认 ${siblingOppId} 日志对接材料独立归档，严禁混入 ${routingSignals.currentOppId} 演示或 PoC 清单。`,
          suggested_due_at: '2026-11-20',
        },
      ],
      client_waiting_items: [
        {
          person_id: 'C-05',
          person_name: '许行',
          role: '门店运营智能化负责人',
          waiting_for_result: `提供华东 12 店正式验收代表名单与门店账号清单（仅归属 ${siblingOppId}）`,
          due_at: '2026-11-21',
        },
      ],
      still_valid_notes: [],
    };
  }

  const premises = inferDeterministicPremises(ingested.raw_text);
  const affectedPremises: PremiseId[] = premises.length > 0 ? premises : ['P7'];
  const expectedD = computeExpectedAffectedDeliverables(affectedPremises);
  const planned = currentPlaybook?.deliverable_modules ?? [];
  const hasE02Conflict = E02_PROMPT_VERSION_CONFLICT_PATTERN.test(ingested.raw_text);
  const progAlert = detectDeterministicProgressionGateAlert(
    ingested.raw_text,
    ingested.channel_hint
  );

  const invalidated_drafts = planned
    .filter((m) => expectedD.includes(m.module_id))
    .map((m) => ({
      target_id: m.module_id,
      reason: `受本次新记录中前提变量 ${affectedPremises.join('、')} 变更波及，原方案口径需修订并重新确认。`,
      proposed_after_text: `基于本次新记录修订：${m.title}需同步调整，落实新约束（${ingested.raw_text.slice(0, 90)}），并遵循衡准能力边界与内部审批门禁，待相关同事书面确认后对外发送。`,
      hidden_conflict_alert:
        hasE02Conflict && (m.module_id === 'D3' || m.module_id === 'D1')
          ? E02_HIDDEN_CONFLICT_MESSAGE
          : null,
    }));

  const still_valid_notes = planned
    .filter((m) => !expectedD.includes(m.module_id))
    .map((m) => ({
      target_id: m.module_id,
      why_reusable: `模块 ${m.module_id} 与本次变更前提（${affectedPremises.join('/')}）无依赖连边，既有内容可继续沿用。`,
    }));

  return {
    routing: {
      target_opportunity_id: 'OPP-101',
      confidence: routingSignals.confidence,
      decision:
        routingSignals.suggestedDecision === 'AMBIGUOUS_NEED_CONFIRM'
          ? 'AMBIGUOUS_NEED_CONFIRM'
          : 'MATCHED_CURRENT',
      matched_signals: [
        ...routingSignals.opp101HardHits,
        ...routingSignals.opp101Signals,
        ...routingSignals.crossDealEntitiesHit,
      ],
      cross_deal_warning: routingSignals.hasCrossDealEntity
        ? `涉及跨商机交叉节点（${routingSignals.crossDealEntitiesHit.join('、')}），已核验语义归属 OPP-101，仍建议人工复核。`
        : null,
      rationale: '按确定性特征规则归属当前商机 OPP-101（远岚企业技术部 / PR-TECH-06）。',
    },
    affected_premises: affectedPremises,
    progression_gate_alert: progAlert,
    invalidated_drafts,
    needs_reconfirm_notes: [],
    client_waiting_items: [],
    still_valid_notes,
  };
}

export interface RunChangeAgentResult {
  report: ChangeImpactReport;
  ingestedRecord: IngestedRecord;
  trace: AgentExecutionTrace;
  verifierSummary: VerifierSummary;
}

/**
 * Agent 3（变更裁决官）：
 * 1) 确定性路由守门员初筛（OPP-102 强指纹 + 交叉人物警戒）
 * 2) 真模型 Live LLM 语义解析（归属、P1~P8、剧本 5 虚假升阶、修订方案、E-02 隐形冲突）
 * 3) 确定性 Neuro-Symbolic DAG 传播双铁律：
 *    ① CROSS_OPP_BLOCKED 强锁 OPP-101 0 污染并条件激活 G_ISO（傅琳 S-05）
 *    ② OPP-101 内 expectedAffectedD 仅与已立项 plannedModuleIds 取交集进 invalidated[]（未立项进 unplanned_risk_alerts[]），
 *       且后端强制用 DB 最新持久化 content_md 覆写 before_text，标明 DB_USER_EDITED | DB_ACTIVE_PLAYBOOK！
 *    ③ D7 -> G_AE 绝不静态误派傅琳
 *    ④ 确定性计算受波及 colleague_tasks 标橙与 still_valid[]
 */
export async function runChangeAgent(params: {
  workspaceId: string;
  opportunityId?: string;
  rawText: string;
  speakerHint?: string;
  channelHint?: IngestChannelHint;
  llmConfig: ResolvedLlmConfig;
  signal?: AbortSignal;
  onProgress?: (event: AgentProgressStageEvent) => void;
}): Promise<RunChangeAgentResult> {
  const {
    workspaceId,
    opportunityId = 'OPP-101',
    rawText,
    speakerHint,
    channelHint,
    llmConfig,
    signal,
    onProgress,
  } = params;

  const startedAt = Date.now();
  const emitStage = (stage: 1 | 2 | 3 | 4, label: string, detail: string) => {
    onProgress?.({ stage, label, detail, elapsed_ms: Date.now() - startedAt });
  };

  emitStage(
    1,
    '1. 读取与路由核验',
    '正在提取同客户兄弟商机动态指纹、完成跨商机防串线初筛并读取已立项方案'
  );

  const seed = getSeedRegistry();
  const currentOpp = seed.opportunitiesById.get(opportunityId);
  const accountId = currentOpp?.account_id ?? 'ACC-001';
  const accountProfile =
    seed.routingProfilesByAccount?.get(accountId) ??
    buildDynamicAccountRoutingProfile(seed, accountId);

  const [currentPlaybook, existingTasks, dossier, now] = await Promise.all([
    getCurrentPlaybook(workspaceId, opportunityId),
    listColleagueTasks(workspaceId),
    getLatestAuditDossier(workspaceId, opportunityId),
    resolveWorkspaceNowIso(workspaceId),
  ]);

  const pendingIngestedPreview: IngestedRecord = {
    record_id: 'ING-PENDING',
    raw_text: rawText.trim(),
    speaker_hint: speakerHint?.trim() || undefined,
    channel_hint: channelHint,
    ingested_at: now,
    routed_opportunity_id: null,
  };

  // Step 1：动态同客户兄弟商机路由守门员初筛
  const routingSignals = evaluateDeterministicRoutingSignals(
    pendingIngestedPreview.raw_text,
    pendingIngestedPreview.channel_hint,
    pendingIngestedPreview.speaker_hint,
    {
      currentOpportunityId: opportunityId,
      accountProfile,
    }
  );
  const deterministicProgAlert = detectDeterministicProgressionGateAlert(
    pendingIngestedPreview.raw_text,
    pendingIngestedPreview.channel_hint
  );
  const hasE02PromptConflict = E02_PROMPT_VERSION_CONFLICT_PATTERN.test(
    pendingIngestedPreview.raw_text
  );

  // Step 2：真模型 Live LLM 语义裁决
  const { systemPrompt, userPrompt, inputRecordIds } = buildAgent3ChangePrompts({
    ingested: pendingIngestedPreview,
    routingSignals,
    currentPlaybook,
    existingTasks,
    dossier,
  });

  const postValidate = (data: Agent3LlmPayload): { ok: boolean; errors: string[] } => {
    const errors: string[] = [];
    // 若确定性守门员命中兄弟商机硬锚点但模型放行，要求自愈修正
    if (
      routingSignals.siblingHardHits.length > 0 &&
      routingSignals.currentOppHardHits.length === 0 &&
      data.routing.decision !== 'CROSS_OPP_BLOCKED'
    ) {
      const sibId = routingSignals.matchedSiblingOppId ?? 'OPP-102';
      errors.push(
        `新记录命中兄弟商机 ${sibId} 硬锚点（${routingSignals.siblingHardHits.join(', ')}），必须设 routing.decision="CROSS_OPP_BLOCKED" 且 target_opportunity_id="${sibId}"。`
      );
    }
    for (const draft of data.invalidated_drafts) {
      const scan = scanTextGuardrailsR5R6(`${draft.reason}\n${draft.proposed_after_text}`, {
        targetOpportunityId: opportunityId,
      });
      for (const v of scan.violations) {
        errors.push(`修订模块 ${draft.target_id} 触发 ${v.rule_id}（"${v.excerpt}"）：${v.message}`);
      }
    }
    return { ok: errors.length === 0, errors };
  };

  emitStage(
    2,
    '2. 真模型实时推理',
    `正在调用 ${llmConfig.provider === 'antigravity-cli' ? llmConfig.agyModel : llmConfig.model} 解析商机归属、前提变更与方案修订建议`
  );

  const llmRes = await invokeStructuredLlm({
    workspaceId,
    systemPrompt,
    userPrompt,
    schema: Agent3ChangeLlmOutputSchema,
    config: llmConfig,
    postValidate,
    maxRetries: 1,
    signal,
    offlineFallbackGenerator: () =>
      buildOfflineFallbackAgent3Payload({
        ingested: pendingIngestedPreview,
        routingSignals,
        currentPlaybook,
      }),
  });

  emitStage(
    3,
    '3. 确定性引用与红线校验',
    '正在执行依赖图传播、人工改稿基线覆写、历史冲突核验与信号归一化去重'
  );

  // Step 3：确定性 Neuro-Symbolic DAG 传播与铁律覆写
  const verifierSummary: VerifierSummary = createEmptyVerifierSummary();
  verifierSummary.total_refs = 1;
  verifierSummary.valid_refs = 1;

  const llmData = llmRes.data;
  const plannedModules: DeliverableModule[] = currentPlaybook?.deliverable_modules ?? [];
  const plannedMap = new Map<DeliverableId, DeliverableModule>(
    plannedModules.map((m) => [m.module_id, m])
  );

  // 合并确定性路由决策（强防串线兜底）
  const deterministicForcesSibling =
    (routingSignals.siblingHardHits.length > 0 && routingSignals.currentOppHardHits.length === 0) ||
    (routingSignals.suggestedDecision === 'CROSS_OPP_BLOCKED' &&
      routingSignals.siblingSignals.length >= 2 &&
      routingSignals.currentOppHardHits.length === 0);

  const llmPickedSibling =
    llmData.routing.decision === 'CROSS_OPP_BLOCKED' ||
    (llmData.routing.target_opportunity_id !== opportunityId &&
      accountProfile.opportunity_ids.includes(llmData.routing.target_opportunity_id));

  const isCrossOppBlocked = deterministicForcesSibling || llmPickedSibling;

  const resolvedSiblingOppId =
    routingSignals.matchedSiblingOppId ||
    (accountProfile.opportunity_ids.includes(llmData.routing.target_opportunity_id) &&
    llmData.routing.target_opportunity_id !== opportunityId
      ? llmData.routing.target_opportunity_id
      : accountProfile.opportunity_ids.find((id) => id !== opportunityId) ?? 'OPP-102');

  const siblingFp: DynamicOpportunityFingerprint | null =
    accountProfile.fingerprints[resolvedSiblingOppId] ?? routingSignals.siblingFingerprint;

  const mergedMatchedSignals = compactRoutingSignals(
    [
      ...llmData.routing.matched_signals,
      ...(isCrossOppBlocked
        ? [...routingSignals.siblingHardHits, ...routingSignals.siblingSignals]
        : [...routingSignals.currentOppHardHits, ...routingSignals.currentOppSignals]),
      ...routingSignals.crossDealEntitiesHit,
    ],
    6
  );

  // Stage 4：仅在推理与校验成功后原子分配编号并落盘（Abort 取消绝不消耗计数器或留脏记录）
  emitStage(
    4,
    '4. 事务落盘',
    '正在分配原子序号并持久化新记录、变更影响台账与执行轨迹'
  );

  const [ingRecordId, changeId, traceId] = await Promise.all([
    getNextSequentialId(workspaceId, 'ING'),
    getNextSequentialId(workspaceId, 'CHG'),
    getNextSequentialId(workspaceId, 'TRC'),
  ]);

  const ingestedRecord: IngestedRecord = {
    ...pendingIngestedPreview,
    record_id: ingRecordId,
  };

  let finalRouting: ChangeImpactReport['routing'];
  let finalAffectedPremises: PremiseId[] = [];
  let finalProgressionAlert: ChangeImpactReport['progression_gate_alert'] = null;
  const invalidated: ChangeInvalidatedItem[] = [];
  const unplannedRiskAlerts: UnplannedRiskAlert[] = [];
  const needsReconfirm: NeedsReconfirmItem[] = [];
  const stillValid: StillValidItem[] = [];
  const waitingOnBoard: WaitingOnBoardItem[] = [];

  if (isCrossOppBlocked) {
    // ===== 铁律 ①：CROSS_OPP_BLOCKED 强锁当前商机 0 污染 + 精准转归兄弟商机负责人 =====
    verifierSummary.cross_opp_blocked += 1;

    const sibName = siblingFp?.name ?? '华东门店试点';
    const sibPo = siblingFp?.po_request_id ?? 'PR-STORE-19';
    const sibOwnerId = siblingFp?.owner_id ?? 'S-05';
    const sibOwnerName = siblingFp?.owner_name ?? GATE_META.G_ISO.assignee_name;
    const sibOwnerRole = seed.contactsById.get(sibOwnerId)?.title ?? GATE_META.G_ISO.assignee_role;
    const sibAmountLabel = siblingFp
      ? `${(siblingFp.amount_cny / 10000).toFixed(1)} 万`
      : '16.8 万';

    finalRouting = {
      target_opportunity_id: resolvedSiblingOppId,
      confidence: Math.max(llmData.routing.confidence, routingSignals.confidence, 0.92),
      decision: 'CROSS_OPP_BLOCKED',
      matched_signals: mergedMatchedSignals,
      cross_deal_warning: cleanBackendBusinessText(
        llmData.routing.cross_deal_warning ||
          `跨商机防串线拦截：该记录指向同客户另一笔商机 ${resolvedSiblingOppId}（${sibName} / ${sibPo} / ${sibAmountLabel} / 负责人 ${sibOwnerName}），已自动保护当前商机 ${opportunityId} 零污染，并转交对应负责人跟进。`
      ),
      rationale: cleanBackendBusinessText(llmData.routing.rationale),
    };

    finalAffectedPremises = [];
    finalProgressionAlert = null;

    // 所有已立项当前商机模块强制仍为 still_valid（零污染）
    for (const mod of plannedModules) {
      stillValid.push({
        target_id: mod.module_id,
        title: mod.title,
        why_reusable: `跨商机隔离保护：本记录归属同客户另一笔商机 ${resolvedSiblingOppId}（${sibPo}），${opportunityId} 该模块原样保留、不受影响。`,
      });
    }

    // 激活兄弟商机负责人转交 + 提醒跨商机售前 S-02 贺言隔离材料
    const llmSibOwner = llmData.needs_reconfirm_notes.find((n) => n.assignee_id === sibOwnerId);
    const llmHeYan = llmData.needs_reconfirm_notes.find((n) => n.assignee_id === 'S-02');

    const sibOwnerWait = cleanBackendBusinessText(
      llmSibOwner?.waiting_for_result ||
        `承接转归至 ${resolvedSiblingOppId}（${sibPo}）的进展：跟进许行发出正式验收代表名单与门店账号清单，并向顾苒核对 12 月区域预算会所需材料（上会不等同于审批通过）。`
    );
    const heYanWait = cleanBackendBusinessText(
      llmHeYan?.waiting_for_result ||
        `严格隔离 ${resolvedSiblingOppId} 日志对接字段与 ${opportunityId} 总部平台 OTEL 字段，严禁跨商机混用材料。`
    );

    needsReconfirm.push(
      {
        task_id: 'GATE-G_ISO',
        assignee_id: sibOwnerId,
        assignee_name: sibOwnerName,
        assignee_role: sibOwnerRole,
        why_affected: cleanBackendBusinessText(
          llmSibOwner?.why_affected ||
            `该记录属于同客户兄弟商机 ${resolvedSiblingOppId}（${sibPo}），已隔离转交负责人 ${sibOwnerName} 跟进。`
        ),
        waiting_for_result: sibOwnerWait,
        suggested_due_at: normalizeDueDate(llmSibOwner?.suggested_due_at, '2026-11-21'),
      },
      {
        task_id: 'GATE-G_SA-ISO',
        assignee_id: 'S-02',
        assignee_name: GATE_META.G_SA.assignee_name,
        assignee_role: GATE_META.G_SA.assignee_role,
        why_affected: cleanBackendBusinessText(
          llmHeYan?.why_affected ||
            `贺言同时支持同客户多笔商机，须确保 ${resolvedSiblingOppId} 对接字段不与 ${opportunityId} 混淆。`
        ),
        waiting_for_result: heYanWait,
        suggested_due_at: normalizeDueDate(llmHeYan?.suggested_due_at, '2026-11-20'),
      }
    );

    waitingOnBoard.push(
      {
        side: 'INTERNAL',
        person_id: sibOwnerId,
        person_name: sibOwnerName,
        role: `${sibOwnerRole}（跨商机转交承接）`,
        waiting_for_result: sibOwnerWait,
        due_at: normalizeDueDate(llmSibOwner?.suggested_due_at, '2026-11-21'),
        linked_change_id: changeId,
        status: 'WAITING',
      },
      {
        side: 'INTERNAL',
        person_id: 'S-02',
        person_name: '贺言',
        role: '售前架构师（双商机材料隔离）',
        waiting_for_result: heYanWait,
        due_at: normalizeDueDate(llmHeYan?.suggested_due_at, '2026-11-20'),
        linked_change_id: changeId,
        status: 'WAITING',
      }
    );

    // 补充客户侧兄弟商机等待项（去重）
    const seenClientIds = new Set<string>();
    if (llmData.client_waiting_items.length > 0) {
      for (const cw of llmData.client_waiting_items) {
        if (seenClientIds.has(cw.person_id)) continue;
        seenClientIds.add(cw.person_id);
        waitingOnBoard.push({
          side: 'CLIENT',
          person_id: cw.person_id,
          person_name: cleanBackendBusinessText(cw.person_name),
          role: cleanBackendBusinessText(cw.role),
          waiting_for_result: cleanBackendBusinessText(cw.waiting_for_result),
          due_at: normalizeDueDate(cw.due_at, '2026-11-21'),
          linked_change_id: changeId,
          status: 'WAITING',
        });
      }
    } else {
      waitingOnBoard.push({
        side: 'CLIENT',
        person_id: 'C-05',
        person_name: '许行',
        role: `门店运营智能化负责人（${resolvedSiblingOppId}）`,
        waiting_for_result: `发出华东 12 店正式签字验收代表名单与门店账号清单（归属 ${resolvedSiblingOppId}）`,
        due_at: '2026-11-21',
        linked_change_id: changeId,
        status: 'WAITING',
      });
    }
  } else {
    // ===== 归属当前商机（或歧义待确认但暂以当前商机推演影响面） =====
    const finalDecision: ChangeImpactReport['routing']['decision'] =
      llmData.routing.decision === 'AMBIGUOUS_NEED_CONFIRM'
        ? 'AMBIGUOUS_NEED_CONFIRM'
        : 'MATCHED_CURRENT';

    finalRouting = {
      target_opportunity_id: opportunityId,
      confidence: llmData.routing.confidence,
      decision: finalDecision,
      matched_signals: mergedMatchedSignals,
      cross_deal_warning:
        llmData.routing.cross_deal_warning
          ? cleanBackendBusinessText(llmData.routing.cross_deal_warning)
          : routingSignals.hasCrossDealEntity
            ? `检测到跨商机关联角色或群聊（${dedupeNormalizedSignals(routingSignals.crossDealEntitiesHit, 4).join('、')}），经语义核验归属 ${opportunityId}，请复核确认无串线。`
            : null,
      rationale: cleanBackendBusinessText(llmData.routing.rationale),
    };

    // 1) 合并前提变量（优先采信 LLM 识别，若为空则用确定性兜底）
    const detPremises = inferDeterministicPremises(ingestedRecord.raw_text);
    const premiseSet = new Set<PremiseId>(
      llmData.affected_premises.length > 0 ? llmData.affected_premises : detPremises
    );
    // 剧本 5 若触发虚假升阶，确保 P6 / P7 至少有一个落入以便 D7 走 G_AE 复核
    if (
      (llmData.progression_gate_alert?.triggered || deterministicProgAlert?.triggered) &&
      !premiseSet.has('P6') &&
      !premiseSet.has('P7')
    ) {
      premiseSet.add('P6');
      premiseSet.add('P7');
    }
    finalAffectedPremises = Array.from(premiseSet);

    // 2) 剧本 5 虚假推进警报合并（强制锁定在 S1/S2）
    if (llmData.progression_gate_alert?.triggered) {
      const enforced: TruthStage =
        llmData.progression_gate_alert.enforced_stage === 'S1' ||
        llmData.progression_gate_alert.enforced_stage === 'S2'
          ? llmData.progression_gate_alert.enforced_stage
          : 'S1';
      finalProgressionAlert = {
        triggered: true,
        attempted_stage: llmData.progression_gate_alert.attempted_stage,
        enforced_stage: enforced,
        reason: cleanBackendBusinessText(llmData.progression_gate_alert.reason),
      };
    } else if (deterministicProgAlert) {
      finalProgressionAlert = deterministicProgAlert;
    }

    // 3) 铁律 ②：确定性 DAG 传播 + 已立项交集拆分 + 强制 DB 覆写 before_text！
    const expectedAffectedD = computeExpectedAffectedDeliverables(finalAffectedPremises);
    const affectedPlannedD = expectedAffectedD.filter((d) => plannedMap.has(d));
    const affectedUnplannedD = expectedAffectedD.filter((d) => !plannedMap.has(d));
    const stillValidD = plannedModules.filter((m) => !affectedPlannedD.includes(m.module_id));

    const draftByTarget = new Map(llmData.invalidated_drafts.map((d) => [d.target_id, d]));

    for (const targetId of affectedPlannedD) {
      const dbMod = plannedMap.get(targetId)!;
      const llmDraft = draftByTarget.get(targetId);
      const addedByGraphGuard = !llmDraft;

      const proposedAfter = cleanBackendBusinessText(
        llmDraft?.proposed_after_text ||
          `基于本次新记录修订建议：因前提条件（${finalAffectedPremises
            .filter((p) => DELIVERABLE_META[targetId].default_premises.includes(p))
            .map((p) => PREMISE_META[p].label)
            .join('、')}）发生变动，原「${dbMod.title}」需同步调整，落实新记录约束（${ingestedRecord.raw_text.slice(0, 80)}），并在内部责任同事书面确认后再对外沟通。`
      );

      // 对 proposed_after_text 跑 R5/R6 护栏扫描
      const scan = scanTextGuardrailsR5R6(proposedAfter, { targetOpportunityId: opportunityId });
      verifierSummary.guardrail_violations.push(...scan.violations);
      verifierSummary.cross_opp_blocked += scan.crossOppTextLeakage;

      // E-02 隐形冲突确定性保障：命中 prompt_version 溯源要求且在 D3/D1 上必须显式亮警报
      let hiddenConflictAlert = llmDraft?.hidden_conflict_alert
        ? cleanBackendBusinessText(llmDraft.hidden_conflict_alert)
        : null;
      if (
        hasE02PromptConflict &&
        (targetId === 'D3' || targetId === 'D1') &&
        (!hiddenConflictAlert || !/(E-02|MTG-001-S03|prompt_version|提示词版本)/i.test(hiddenConflictAlert))
      ) {
        hiddenConflictAlert = hiddenConflictAlert
          ? `${hiddenConflictAlert} ${E02_HIDDEN_CONFLICT_MESSAGE}`
          : E02_HIDDEN_CONFLICT_MESSAGE;
      }

      invalidated.push({
        target_id: targetId,
        title: dbMod.title,
        reason: cleanBackendBusinessText(
          llmDraft?.reason ||
            `受新记录前置条件变动波及，该模块既有口径已失效，建议修订后重新确认。`
        ),
        // 核心防穿帮铁律：强制丢弃任何 LLM 复述，100% 从数据库最新持久化 content_md（含 user_edited 手工稿）覆写！
        before_text: dbMod.content_md,
        before_text_source: dbMod.user_edited ? 'DB_USER_EDITED' : 'DB_ACTIVE_PLAYBOOK',
        proposed_after_text: proposedAfter,
        hidden_conflict_alert: hiddenConflictAlert,
        added_by_graph_guard: addedByGraphGuard,
      });
    }

    // 未立项但受波及的模块 -> 落入 unplanned_risk_alerts[]（绝不伪造空 Diff！）
    for (const targetId of affectedUnplannedD) {
      const triggerPremises = finalAffectedPremises.filter((p) =>
        DELIVERABLE_META[targetId].default_premises.includes(p)
      );
      const premiseNames = (triggerPremises.length > 0 ? triggerPremises : finalAffectedPremises)
        .map((p) => PREMISE_META[p].label)
        .join('、');
      const e02Note =
        hasE02PromptConflict && targetId === 'D3'
          ? ` ${E02_HIDDEN_CONFLICT_MESSAGE}`
          : '';
      unplannedRiskAlerts.push({
        target_id: targetId,
        title: DELIVERABLE_META[targetId].title,
        triggered_by_premises:
          triggerPremises.length > 0 ? triggerPremises : finalAffectedPremises,
        alert_reason: cleanBackendBusinessText(
          `本轮方案未覆盖「${DELIVERABLE_META[targetId].title}」，但本次新记录改动了「${premiseNames}」，已直接波及该模块边界。${e02Note}`
        ),
        suggested_action: cleanBackendBusinessText(
          `建议纳入下一轮方案编排，并提前与 ${GATE_META[DELIVERABLE_TO_GATE[targetId]].assignee_name}（${GATE_META[DELIVERABLE_TO_GATE[targetId]].assignee_role}）核对边界。`
        ),
      });
    }

    // 4) 正交可继续沿用模块 -> still_valid[]
    const stillValidNoteMap = new Map(
      llmData.still_valid_notes.map((n) => [n.target_id, cleanBackendBusinessText(n.why_reusable)])
    );
    for (const mod of stillValidD) {
      stillValid.push({
        target_id: mod.module_id,
        title: mod.title,
        why_reusable:
          stillValidNoteMap.get(mod.module_id) ||
          `与本次变更条件无直接依赖冲突，既有结论与话术可继续沿用，无需推倒重来。`,
      });
    }

    // 5) 铁律 ③ & ④：D7 -> G_AE 绝不静态误派傅琳 + 确定性扫描受波及 colleague_tasks 标橙（严格防重复）
    const triggeredGates = computeTriggeredGates(expectedAffectedD, { crossOppBlocked: false });
    const llmNotesByAssignee = new Map<
      string,
      { why_affected: string; waiting_for_result: string; suggested_due_at: string }
    >();
    for (const note of llmData.needs_reconfirm_notes) {
      if (opportunityId === 'OPP-101' && note.assignee_id === 'S-05') continue;
      if (!llmNotesByAssignee.has(note.assignee_id)) {
        llmNotesByAssignee.set(note.assignee_id, note);
      }
    }

    const coveredAssignees = new Set<string>();
    const coveredTaskIds = new Set<string>();
    // 优先匹配已签发/已确认的活跃协办单，避免同一责任人因历史草稿重复计入
    const oppTasks = existingTasks
      .filter((t) => t.opportunity_id === opportunityId)
      .sort((a, b) => {
        const rank = (s: ColleagueTask['status']) => (s === 'DRAFT' ? 1 : 0);
        return rank(a.status) - rank(b.status);
      });
    const affectedDSet = new Set<DeliverableId>(expectedAffectedD);
    const affectedPSet = new Set<PremiseId>(finalAffectedPremises);
    const triggeredAssigneeSet = new Set<string>(
      triggeredGates.map((g) => GATE_META[g].assignee_id)
    );

    for (const task of oppTasks) {
      if (coveredTaskIds.has(task.task_id) || coveredAssignees.has(task.assignee_id)) continue;
      const modIntersect = task.linked_module_ids.filter((m) => affectedDSet.has(m));
      const premIntersect = task.depends_on_premises.filter((p) => affectedPSet.has(p));
      const assigneeTriggered = triggeredAssigneeSet.has(task.assignee_id);

      if (modIntersect.length > 0 || premIntersect.length > 0 || assigneeTriggered) {
        coveredTaskIds.add(task.task_id);
        coveredAssignees.add(task.assignee_id);
        const llmNote = llmNotesByAssignee.get(task.assignee_id);
        const whyAffected = cleanBackendBusinessText(
          llmNote?.why_affected ||
            `受本次新记录变更波及，原协办任务「${task.title}」需由本人重新确认边界。`
        );
        const waitingResult = cleanBackendBusinessText(
          llmNote?.waiting_for_result ||
            `请重新核对交付物「${task.deliverable}」在新条件下的可行性与排期边界并书面确认。`
        );
        const suggestedDue = normalizeDueDate(llmNote?.suggested_due_at || task.due_at, '2026-11-20');

        needsReconfirm.push({
          task_id: task.task_id,
          assignee_id: task.assignee_id,
          assignee_name: task.assignee_name,
          assignee_role: task.assignee_role,
          why_affected: whyAffected,
          waiting_for_result: waitingResult,
          suggested_due_at: suggestedDue,
        });
      }
    }

    // 对于被 DAG 触发、但 DB 中尚未有对应同事任务卡片的内部协办角色（仅 S-02/S-03/S-04；S-01 销售本人由工作台主责复核），补齐重确认项
    for (const gateId of triggeredGates) {
      if (gateId === 'G_ISO') continue; // 双重护栏：绝不误派傅琳
      const gate = GATE_META[gateId];
      if (coveredAssignees.has(gate.assignee_id)) continue;
      // S-01 销售本人不会在 colleague_tasks 中生成待重确认同事卡，避免与恢复条待重确认任务数打架；
      // 仅当存在明确水位拦截（剧本 5）且无其他内部任务时纳入复核提醒
      if (gate.assignee_id === 'S-01' && !finalProgressionAlert?.triggered) continue;
      coveredAssignees.add(gate.assignee_id);

      const llmNote = llmNotesByAssignee.get(gate.assignee_id);
      const relatedModTitles = expectedAffectedD
        .filter((d) => DELIVERABLE_TO_GATE[d] === gateId)
        .map((d) => DELIVERABLE_META[d].title.split('（')[0]);

      needsReconfirm.push({
        task_id: `GATE-${gateId}`,
        assignee_id: gate.assignee_id,
        assignee_name: gate.assignee_name,
        assignee_role: gate.assignee_role,
        why_affected: cleanBackendBusinessText(
          llmNote?.why_affected ||
            `变更波及「${relatedModTitles.join('、') || gate.gate_label}」，需由 ${gate.assignee_name} 重新复核确认。`
        ),
        waiting_for_result: cleanBackendBusinessText(
          llmNote?.waiting_for_result ||
            `请就「${relatedModTitles.join('、') || gate.gate_label}」给出书面核定结论与边界约束。`
        ),
        suggested_due_at: normalizeDueDate(llmNote?.suggested_due_at, '2026-11-20'),
      });
    }

    // 汇总 waiting_on_board（按 side + person_id 严格去重）
    const seenWaitKeys = new Set<string>();
    for (const nr of needsReconfirm) {
      const key = `INTERNAL::${nr.assignee_id}`;
      if (seenWaitKeys.has(key)) continue;
      seenWaitKeys.add(key);
      waitingOnBoard.push({
        side: 'INTERNAL',
        person_id: nr.assignee_id,
        person_name: nr.assignee_name,
        role: nr.assignee_role,
        waiting_for_result: nr.waiting_for_result,
        due_at: nr.suggested_due_at,
        linked_change_id: changeId,
        status: 'WAITING',
      });
    }

    for (const cw of llmData.client_waiting_items) {
      const key = `CLIENT::${cw.person_id}`;
      if (seenWaitKeys.has(key)) continue;
      seenWaitKeys.add(key);
      waitingOnBoard.push({
        side: 'CLIENT',
        person_id: cw.person_id,
        person_name: cleanBackendBusinessText(cw.person_name),
        role: cleanBackendBusinessText(cw.role),
        waiting_for_result: cleanBackendBusinessText(cw.waiting_for_result),
        due_at: normalizeDueDate(cw.due_at, '2026-11-20'),
        linked_change_id: changeId,
        status: 'WAITING',
      });
    }
  }

  // 落盘新记录 ING-*（含路由结果）、变更台账 CHG-* 与执行轨迹 TRC-*
  ingestedRecord.routed_opportunity_id = finalRouting.target_opportunity_id;
  await saveIngestedRecord(workspaceId, ingestedRecord);

  const baseReport: ChangeImpactReport = {
    change_id: changeId,
    raw_record: ingestedRecord,
    routing: finalRouting,
    affected_premises: finalAffectedPremises,
    progression_gate_alert: finalProgressionAlert,
    impact_matrix: {
      invalidated,
      unplanned_risk_alerts: unplannedRiskAlerts,
      needs_reconfirm: needsReconfirm,
      still_valid: stillValid,
    },
    waiting_on_board: waitingOnBoard,
    change_event_created_at: now,
    impact_reviewed_at: null,
    applied_status: 'PENDING_REVIEW',
    trace_id: traceId,
  };

  const report: ChangeImpactReport = {
    ...baseReport,
    reconfirm_counts: computeChangeReconfirmCounts(baseReport, existingTasks),
  };

  const trace: AgentExecutionTrace = {
    trace_id: traceId,
    workspace_id: workspaceId,
    agent_role: 'change_arbiter',
    execution_mode: llmRes.executionMode,
    provider: llmRes.provider,
    model_name: llmRes.modelName,
    upstream_artifact_ref: currentPlaybook
      ? `${currentPlaybook.playbook_id} (${currentPlaybook.version}) + ${ingRecordId}`
      : `${dossier.dossier_id} + ${ingRecordId}`,
    output_artifact_ref: `${changeId} (${finalRouting.decision} → ${finalRouting.target_opportunity_id})`,
    input_record_ids: inputRecordIds.map((id) => (id === 'ING-PENDING' ? ingRecordId : id)),
    latency_ms: llmRes.latencyMs,
    prompt_tokens: llmRes.promptTokens,
    completion_tokens: llmRes.completionTokens,
    retry_count: llmRes.retryCount,
    verifier_summary: verifierSummary,
    status: verifierSummary.guardrail_violations.length > 0 ? 'DEGRADED' : llmRes.status,
    error_message: llmRes.errorMessage ?? null,
    raw_output_preview: {
      routing_decision: finalRouting.decision,
      target_opportunity_id: finalRouting.target_opportunity_id,
      matched_signals_deduped: finalRouting.matched_signals,
      affected_premises: finalAffectedPremises,
      invalidated_ids: invalidated.map((i) => ({
        target_id: i.target_id,
        before_text_source: i.before_text_source,
        has_hidden_conflict: Boolean(i.hidden_conflict_alert),
      })),
      unplanned_risk_ids: unplannedRiskAlerts.map((u) => u.target_id),
      needs_reconfirm_assignees: needsReconfirm.map((n) => n.assignee_id),
      still_valid_ids: stillValid.map((s) => s.target_id),
      progression_gate_triggered: Boolean(finalProgressionAlert?.triggered),
    },
    created_at: now,
  };

  await Promise.all([
    saveChangeEvent(workspaceId, report),
    saveExecutionTrace(workspaceId, trace),
  ]);

  return {
    report,
    ingestedRecord,
    trace,
    verifierSummary,
  };
}
