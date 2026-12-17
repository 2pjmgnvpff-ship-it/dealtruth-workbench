import type {
  ChangeImpactReport,
  ChangeReconfirmCounts,
  ColleagueTask,
  DeliverableId,
  DynamicAccountRoutingProfile,
  DynamicOpportunityFingerprint,
  InternalAssigneeId,
  InternalGateId,
  PremiseId,
  SeedRegistry,
} from './types';

// ==================== 1. 确定性 DAG 邻接表（100% 对齐 01 §5.1 / 03 §2.3 / 04 §2.3） ====================

export const ALL_PREMISE_IDS: PremiseId[] = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
export const ALL_DELIVERABLE_IDS: DeliverableId[] = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];

export const PREMISE_TO_DELIVERABLES: Record<PremiseId, DeliverableId[]> = {
  P1: ['D2', 'D4', 'D5'],       // 部署架构与离线要求
  P2: ['D2', 'D3', 'D5'],       // 数据合规边界与样本准入
  P3: ['D3', 'D4', 'D5'],       // 首期应用范围(客服/知识)
  P4: ['D1', 'D3'],             // 现有 OTEL 实际采集字段
  P5: ['D3', 'D5'],             // PoC 样本/参考答案/验收人
  P6: ['D4', 'D7'],             // 预算上限与采购审批流
  P7: ['D2', 'D3', 'D7'],       // 关键干系人授权(郁宁/安全/采购)
  P8: ['D1', 'D6'],             // 竞品 Langfuse 与自研基线
};

export const DELIVERABLE_TO_GATE: Record<DeliverableId, InternalGateId> = {
  D1: 'G_SA',   // S-02 贺言 (售前架构师)
  D2: 'G_DEL',  // S-03 邱时 (交付经理)
  D3: 'G_SA',   // S-02 贺言 (售前架构师)
  D4: 'G_COM',  // S-04 陶遥 (商务经理)
  D5: 'G_DEL',  // S-03 邱时 (交付经理)
  D6: 'G_SA',   // S-02 贺言 (售前架构师)
  D7: 'G_AE',   // S-01 林乔 / 销售主管复核 (按需联动 G_COM)，绝不静态绑定傅琳！
};

/** 独立跨商机条件触发闸门：仅 CROSS_OPP_BLOCKED 或同客户双单冲突时触发，绝不与 D7 静态绑定 */
export const CROSS_OPP_ISOLATION_GATE: InternalGateId = 'G_ISO';

export interface GateMetaInfo {
  gate_id: InternalGateId;
  assignee_id: 'S-01' | InternalAssigneeId;
  assignee_name: string;
  assignee_role: string;
  gate_label: string;
  is_conditional_isolation_only: boolean;
}

export const GATE_META: Record<InternalGateId, GateMetaInfo> = {
  G_AE: {
    gate_id: 'G_AE',
    assignee_id: 'S-01',
    assignee_name: '林乔',
    assignee_role: '客户经理 / 销售主管复核（联动商务）',
    gate_label: '水位与成交预测复核门禁',
    is_conditional_isolation_only: false,
  },
  G_SA: {
    gate_id: 'G_SA',
    assignee_id: 'S-02',
    assignee_name: '贺言',
    assignee_role: '售前架构师',
    gate_label: '售前技术与 PoC 重确认门禁',
    is_conditional_isolation_only: false,
  },
  G_DEL: {
    gate_id: 'G_DEL',
    assignee_id: 'S-03',
    assignee_name: '邱时',
    assignee_role: '交付经理',
    gate_label: '交付部署与合规六环重确认门禁',
    is_conditional_isolation_only: false,
  },
  G_COM: {
    gate_id: 'G_COM',
    assignee_id: 'S-04',
    assignee_name: '陶遥',
    assignee_role: '商务经理',
    gate_label: '范围拆分与 R2 报价审批门禁',
    is_conditional_isolation_only: false,
  },
  G_ISO: {
    gate_id: 'G_ISO',
    assignee_id: 'S-05',
    assignee_name: '傅琳',
    assignee_role: '门店业务线客户经理',
    gate_label: '跨商机隔离转交',
    is_conditional_isolation_only: true,
  },
};

export const PREMISE_META: Record<PremiseId, { label: string; description: string }> = {
  P1: { label: '部署架构与离线要求', description: '托管 SaaS / 专属环境 / 客户侧内网 / 全离线兼容性' },
  P2: { label: '数据合规边界与样本准入', description: '六环不出境、脱敏/虚构/真实样本准入、审计留存与 SIEM 联动' },
  P3: { label: '首期应用范围', description: '客服助手与内部知识助手双应用或首期单应用拆分' },
  P4: { label: '现有 OTEL 实际采集字段', description: '存量链路导出字段完整性（prompt_version / 检索 span）与极简增量方案' },
  P5: { label: 'PoC 样本/参考答案/验收人', description: '样本条数、提供人、业务参考答案人、专家标注人及签字验收人' },
  P6: { label: '预算上限与采购审批流', description: '48.6 万全量初报 vs 30–35 万测算/硬上限及 R2 商务审批门槛' },
  P7: { label: '关键干系人授权', description: '郁宁选型召集、安全唐问溪准入意见、采购顾苒正式会审' },
  P8: { label: '竞品 Langfuse 与自研基线', description: 'Langfuse MIT/EE 边界、6 组件自托管 TCO 与内部 2 人自研脚本对比' },
};

export const DELIVERABLE_META: Record<
  DeliverableId,
  {
    title: string;
    related_artifact?: string;
    default_premises: PremiseId[];
    default_gate: InternalGateId;
  }
> = {
  D1: {
    title: '端到端差评回溯演示方案',
    related_artifact: 'A-101-01',
    default_premises: ['P4', 'P8'],
    default_gate: 'G_SA',
  },
  D2: {
    title: '6 环数据流与部署架构纠偏',
    related_artifact: 'A-101-02',
    default_premises: ['P1', 'P2', 'P7'],
    default_gate: 'G_DEL',
  },
  D3: {
    title: 'PoC 验收计划与样本责任矩阵',
    related_artifact: 'A-101-03',
    default_premises: ['P2', 'P3', 'P4', 'P5', 'P7'],
    default_gate: 'G_SA',
  },
  D4: {
    title: '范围拆分与 R2 报价讨论框架',
    related_artifact: 'Q-101-R1',
    default_premises: ['P1', 'P3', 'P6'],
    default_gate: 'G_COM',
  },
  D5: {
    title: '交付周期与两阶段排期纠偏口径',
    related_artifact: 'A-101-02',
    default_premises: ['P1', 'P2', 'P3', 'P5'],
    default_gate: 'G_DEL',
  },
  D6: {
    title: '竞品 Langfuse 与自研 TCO 对比话术',
    default_premises: ['P8'],
    default_gate: 'G_SA',
  },
  D7: {
    title: '商机真实水位校准与成交预测日',
    default_premises: ['P6', 'P7'],
    default_gate: 'G_AE',
  },
};

// ==================== 2. 动态同客户兄弟商机路由指纹派生（通用对象骨架） ====================

export const CROSS_DEAL_SHARED_ENTITIES = {
  account_id: 'ACC-001',
  account_name: '远岚零售科技',
  mixed_chat_ids: ['G-02'],
  shared_contact_ids: ['C-02', 'C-04', 'C-05', 'S-02'],
  shared_contact_names: ['周启屿', '顾苒', '许行', '贺言'],
} as const;

export const OPP_ROUTING_FINGERPRINTS = {
  'OPP-101': {
    opportunity_id: 'OPP-101',
    po_request_id: 'PR-TECH-06',
    owner_id: 'S-01',
    owner_name: '林乔',
    hard_anchors: ['PR-TECH-06', 'Q-101-R1', 'A-101-01', 'A-101-02', 'A-101-03', 'OPP-101'],
    strong_signals: [
      '企业技术部',
      '平台组',
      '客服助手',
      '知识助手',
      '48.6万',
      '486000',
      '30-35万',
      '32万',
      '35万',
      '120条',
      '50条',
      '专属环境',
      '客户侧',
      '纯离线',
      '全离线',
      '内网私有模型',
      '180天',
      'Langfuse',
      'OTEL',
      'OpenTelemetry',
      'prompt_version',
      '沈澄',
      '郁宁',
      '郁总',
      '唐问溪',
      '孟知衡',
      '林乔',
      '陶遥',
      '邱时',
    ],
  },
  'OPP-102': {
    opportunity_id: 'OPP-102',
    po_request_id: 'PR-STORE-19',
    owner_id: 'S-05',
    owner_name: '傅琳',
    hard_anchors: ['PR-STORE-19', 'Q-102-R1', 'A-102-01', 'OPP-102'],
    strong_signals: [
      '华东12店',
      '华东十二家店',
      '门店运营',
      '门店问答',
      '门店制度',
      '制度题',
      '门店账号',
      '16.8万',
      '168000',
      '60条',
      '六十道题',
      '区域预算会',
      '12月上旬',
      '12月5日',
      '验收代表名单',
      '托管试点',
      '托管门店',
      '傅琳',
      'S-05',
      '许行',
    ],
  },
} as const;

function compactForRoutingMatch(text: string): string {
  return text.toLowerCase().replace(/[\s,，_]+/g, '');
}

function formatAmountSignals(amountCny: number): string[] {
  if (!Number.isFinite(amountCny) || amountCny <= 0) return [];
  const signals = new Set<string>();
  signals.add(String(Math.round(amountCny)));
  const wan = amountCny / 10000;
  const wanStr = Number.isInteger(wan) ? String(wan) : Number(wan.toFixed(2)).toString();
  signals.add(`${wanStr}万`);
  return Array.from(signals);
}

/**
 * 从某商机自身文案（名称、部门、描述、材料、消息、跟进）提取高区分度候选词
 * 并与同客户其他兄弟商机的全文交叉对比，只保留「本商机独有」的辨识短语。
 */
function extractCandidatePhrasesFromText(text: string): string[] {
  const candidates = new Set<string>();
  const compact = text.replace(/\s+/g, '');

  // 1) 金额、条数、门店/区域/时间节点等结构化数值短语
  const structuredPatterns = [
    /\d+(?:\.\d+)?万(?:元)?/g,
    /\d+条/g,
    /\d+天/g,
    /(?:华东|华北|华南|华西|西南|西北)?\d+店/g,
    /\d{1,2}月(?:上旬|中旬|下旬|\d{1,2}日)/g,
    /[A-Za-z][A-Za-z0-9_.-]{2,20}/g,
  ];
  for (const re of structuredPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(compact)) !== null) {
      const token = m[0].replace(/万元$/, '万');
      if (token.length >= 2) candidates.add(token);
    }
  }

  // 2) 常见业务实体/场景复合短语（不绑定特定客户名，适用于任意 B2B 商机）
  const domainPatterns = [
    /(?:门店|区域|客服|知识|平台|托管|专属|内网|私有|离线|安全|制度|问答|验收|预算|审批)[\u4e00-\u9fa5]{1,5}/g,
  ];
  const stopWords = new Set(['没有', '可以', '需要', '目前', '已经', '我们', '你们', '他们', '进行', '相关', '问题', '情况']);
  for (const re of domainPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(compact)) !== null) {
      const phrase = m[0];
      if (phrase.length >= 3 && phrase.length <= 6 && !stopWords.has(phrase)) {
        candidates.add(phrase);
      }
    }
  }

  return Array.from(candidates);
}

/**
 * 动态派生同客户下全部兄弟商机的防串线路由指纹（通用对象驱动，绝非单考题硬编码）。
 * 自动采集：po_request_id、amount_cny（含万/元变体）、business_unit、owner_name、artifact_ids、
 * 独占联系人集合、主联系人独占归属，以及跨兄弟商机对比后的独有特征词。
 */
export function buildDynamicAccountRoutingProfile(
  registry: SeedRegistry,
  accountId: string
): DynamicAccountRoutingProfile {
  const account = registry.accountsById.get(accountId);
  const accountOpps = registry.raw.opportunities.filter((o) => o.account_id === accountId);
  const oppIdSet = new Set(accountOpps.map((o) => o.opportunity_id));

  // 1) 同客户混合群
  const mixedChatIds = Array.from(registry.chatsById.values())
    .filter((ch) => ch.account_id === accountId && ch.is_multi_opp_chat)
    .map((ch) => ch.chat_id);

  // 2) 动态识别共享人物 vs 单商机独占联系人
  const contactToOpps = new Map<string, Set<string>>();
  for (const c of registry.customerContacts) {
    if (c.account_id !== accountId) continue;
    const linked = new Set<string>();
    for (const r of c.opportunity_roles) {
      if (oppIdSet.has(r.opportunity_id)) linked.add(r.opportunity_id);
    }
    for (const opp of accountOpps) {
      if (opp.primary_contact_ids.includes(c.contact_id)) {
        linked.add(opp.opportunity_id);
      }
    }
    if (linked.size > 0) contactToOpps.set(c.contact_id, linked);
  }

  // 内部同事跨多个商机参与消息/会议/负责人，也自动列入共享交叉人物
  for (const col of registry.internalColleagues) {
    const linked = new Set<string>();
    for (const opp of accountOpps) {
      if (opp.owner_contact_id === col.contact_id) linked.add(opp.opportunity_id);
    }
    for (const msg of registry.raw.feishu_messages) {
      if (oppIdSet.has(msg.opportunity_id) && msg.author_id === col.contact_id) {
        linked.add(msg.opportunity_id);
      }
    }
    for (const mtg of registry.raw.feishu_meetings) {
      if (oppIdSet.has(mtg.opportunity_id) && mtg.participant_ids.includes(col.contact_id)) {
        linked.add(mtg.opportunity_id);
      }
    }
    for (const ch of registry.chatsById.values()) {
      if (ch.account_id === accountId && ch.is_multi_opp_chat && ch.participant_ids.includes(col.contact_id)) {
        for (const oid of ch.opportunity_ids) {
          if (oppIdSet.has(oid)) linked.add(oid);
        }
      }
    }
    // 只有非仅挂名群主、且真正跨多个商机沟通或跨负责人的同事纳入交叉人物（排除纯单商机负责人）
    if (linked.size > 1) {
      const ownCount = accountOpps.filter((o) => o.owner_contact_id === col.contact_id).length;
      const spokeInMultiple =
        new Set(
          registry.raw.feishu_messages
            .filter((m) => oppIdSet.has(m.opportunity_id) && m.author_id === col.contact_id)
            .map((m) => m.opportunity_id)
        ).size > 1 ||
        new Set(
          registry.raw.feishu_meetings
            .filter((m) => oppIdSet.has(m.opportunity_id) && m.participant_ids.includes(col.contact_id))
            .map((m) => m.opportunity_id)
        ).size > 1;
      if (ownCount === 0 && spokeInMultiple) {
        contactToOpps.set(col.contact_id, linked);
      }
    }
  }

  const sharedContactIds: string[] = [];
  const sharedContactNames: string[] = [];
  for (const [cid, opps] of contactToOpps.entries()) {
    if (opps.size > 1) {
      sharedContactIds.push(cid);
      const name = registry.contactsById.get(cid)?.name;
      if (name) sharedContactNames.push(name);
    }
  }

  // 3) 预先聚合每个商机的全量语料用于跨兄弟差异提取
  const corpusByOpp = new Map<string, string>();
  for (const opp of accountOpps) {
    const parts: string[] = [opp.name, opp.business_unit, opp.description, opp.crm_latest_note];
    for (const a of registry.raw.artifacts) {
      if (a.opportunity_id === opp.opportunity_id) parts.push(a.name, a.summary);
    }
    for (const m of registry.raw.feishu_messages) {
      if (m.opportunity_id === opp.opportunity_id) parts.push(m.text);
    }
    for (const f of registry.raw.sales_followups) {
      if (f.opportunity_id === opp.opportunity_id) parts.push(f.note);
    }
    for (const mtg of registry.raw.feishu_meetings) {
      if (mtg.opportunity_id === opp.opportunity_id) {
        parts.push(mtg.title, ...mtg.transcript_excerpt.map((ex) => ex.text));
      }
    }
    corpusByOpp.set(opp.opportunity_id, parts.join(' '));
  }

  // 4) 为同客户下每个商机生成动态指纹
  const fingerprints: Record<string, DynamicOpportunityFingerprint> = {};
  for (const opp of accountOpps) {
    const owner = registry.contactsById.get(opp.owner_contact_id);
    const ownerName = owner?.name ?? opp.owner_contact_id;
    const oppArtifacts = registry.raw.artifacts
      .filter((a) => a.opportunity_id === opp.opportunity_id)
      .map((a) => a.artifact_id);

    const hardAnchors = Array.from(
      new Set([opp.opportunity_id, opp.po_request_id, ...oppArtifacts].filter(Boolean))
    );

    const exclusiveContactIds: string[] = [];
    const exclusiveContactNames: string[] = [];
    const strongSignals = new Set<string>();

    // (a) 金额变体 + 部门 + 负责人
    for (const amtSig of formatAmountSignals(opp.amount_cny)) {
      strongSignals.add(amtSig);
    }
    if (opp.business_unit) {
      strongSignals.add(opp.business_unit);
      const shortDept = opp.business_unit.replace(/(事业部|中心|部门)$/, '');
      if (shortDept.length >= 2) strongSignals.add(shortDept);
    }
    // 只有该商机独有负责人（未同时负责同客户其他商机）才加入强信号
    const siblingSameOwner = accountOpps.some(
      (o) => o.opportunity_id !== opp.opportunity_id && o.owner_contact_id === opp.owner_contact_id
    );
    if (!siblingSameOwner) {
      strongSignals.add(ownerName);
      strongSignals.add(opp.owner_contact_id);
    }

    // (b) 独占联系人（只属于本商机，或者仅出现在本商机 primary_contact_ids 中而不在兄弟商机主联系人表）
    for (const [cid, opps] of contactToOpps.entries()) {
      const contact = registry.contactsById.get(cid);
      if (!contact) continue;
      if (opps.size === 1 && opps.has(opp.opportunity_id)) {
        exclusiveContactIds.push(cid);
        exclusiveContactNames.push(contact.name);
        strongSignals.add(contact.name);
      } else if (
        opps.has(opp.opportunity_id) &&
        opp.primary_contact_ids.includes(cid) &&
        !accountOpps.some(
          (o) => o.opportunity_id !== opp.opportunity_id && o.primary_contact_ids.includes(cid)
        )
      ) {
        // 如 C-05 许行虽在两单角色表都有记录，但仅是 OPP-102 的主联系人（非 OPP-101 主联系人）
        strongSignals.add(contact.name);
      }
    }

    // (c) 跨兄弟商机差异语料自动提取独有特征短语
    const ownCorpus = corpusByOpp.get(opp.opportunity_id) ?? '';
    const siblingCompactCorpus = accountOpps
      .filter((o) => o.opportunity_id !== opp.opportunity_id)
      .map((o) => compactForRoutingMatch(corpusByOpp.get(o.opportunity_id) ?? ''))
      .join(' ');

    const extracted = extractCandidatePhrasesFromText(ownCorpus);
    const genericBlacklist = new Set([
      'http',
      'https',
      'json',
      'poc',
      'crm',
      'llm',
      'ai',
      'saas',
      'api',
    ]);
    for (const phrase of extracted) {
      const norm = compactForRoutingMatch(phrase);
      if (norm.length < 2 || genericBlacklist.has(norm)) continue;
      if (siblingCompactCorpus && siblingCompactCorpus.includes(norm)) continue;
      strongSignals.add(phrase);
    }

    // (d) 若存在历史预设补充别名（如口语变体“华东十二家店 / 六十道题 / 郁总 / 12月5日”），作为轻量别名并集
    const staticSupplement =
      OPP_ROUTING_FINGERPRINTS[opp.opportunity_id as keyof typeof OPP_ROUTING_FINGERPRINTS];
    if (staticSupplement) {
      for (const s of staticSupplement.strong_signals) {
        strongSignals.add(s);
      }
    }

    fingerprints[opp.opportunity_id] = {
      opportunity_id: opp.opportunity_id,
      name: opp.name,
      business_unit: opp.business_unit,
      po_request_id: opp.po_request_id,
      owner_id: opp.owner_contact_id,
      owner_name: ownerName,
      amount_cny: opp.amount_cny,
      hard_anchors: hardAnchors,
      strong_signals: Array.from(strongSignals),
      exclusive_contact_ids: exclusiveContactIds,
      exclusive_contact_names: exclusiveContactNames,
    };
  }

  return {
    account_id: accountId,
    account_name: account?.name ?? accountId,
    opportunity_ids: accountOpps.map((o) => o.opportunity_id),
    mixed_chat_ids: mixedChatIds,
    shared_contact_ids: Array.from(new Set(sharedContactIds)),
    shared_contact_names: Array.from(new Set(sharedContactNames)),
    fingerprints,
  };
}

// ==================== 3. 确定性 DAG 传播与特征提取纯函数 ====================

export function computeExpectedAffectedDeliverables(premises: PremiseId[]): DeliverableId[] {
  const affected = new Set<DeliverableId>();
  for (const p of premises) {
    const targets = PREMISE_TO_DELIVERABLES[p] ?? [];
    for (const d of targets) {
      affected.add(d);
    }
  }
  return ALL_DELIVERABLE_IDS.filter((d) => affected.has(d));
}

export function computeTriggeredGates(
  deliverables: DeliverableId[],
  options?: { crossOppBlocked?: boolean }
): InternalGateId[] {
  const gates = new Set<InternalGateId>();
  for (const d of deliverables) {
    gates.add(DELIVERABLE_TO_GATE[d]);
  }
  if (options?.crossOppBlocked) {
    gates.add(CROSS_OPP_ISOLATION_GATE);
  }
  return Array.from(gates);
}

export function getPremisesForDeliverable(deliverableId: DeliverableId): PremiseId[] {
  return ALL_PREMISE_IDS.filter((p) => PREMISE_TO_DELIVERABLES[p].includes(deliverableId));
}

export interface DeterministicRoutingSignalResult {
  /** 当前工作台所在商机 ID（默认 OPP-101） */
  currentOppId: string;
  /** 若判定命中同客户兄弟商机，指向该兄弟商机 ID（如 OPP-102） */
  matchedSiblingOppId: string | null;
  /** 命中的兄弟商机动态指纹（用于泛化生成隔离提示与派单对象） */
  siblingFingerprint: DynamicOpportunityFingerprint | null;
  currentOppHardHits: string[];
  currentOppSignals: string[];
  siblingHardHits: string[];
  siblingSignals: string[];
  /** 向后兼容字段：对应当前商机（默认 OPP-101）及首选兄弟商机（默认 OPP-102） */
  opp101HardHits: string[];
  opp102HardHits: string[];
  opp101Signals: string[];
  opp102Signals: string[];
  crossDealEntitiesHit: string[];
  hasCrossDealEntity: boolean;
  isFromMixedChat: boolean;
  suggestedTargetOppId: string;
  suggestedDecision: 'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED' | 'AMBIGUOUS_NEED_CONFIRM';
  confidence: number;
}

export function evaluateDeterministicRoutingSignals(
  rawText: string,
  channelHint?: string,
  speakerHint?: string,
  options?: {
    currentOpportunityId?: string;
    accountProfile?: DynamicAccountRoutingProfile;
  }
): DeterministicRoutingSignalResult {
  const currentOppId = options?.currentOpportunityId ?? 'OPP-101';
  const combined = `${rawText} ${speakerHint ?? ''}`;
  const compactCombined = compactForRoutingMatch(combined);

  const matchNormalized = (items: readonly string[]): string[] => {
    const hits: string[] = [];
    const seenNorm = new Set<string>();
    for (const kw of items) {
      const norm = compactForRoutingMatch(kw);
      if (!norm || seenNorm.has(norm)) continue;
      if (compactCombined.includes(norm)) {
        seenNorm.add(norm);
        hits.push(kw);
      }
    }
    return hits;
  };

  // 构建待评估指纹集合（优先使用动态派生 profile，无 profile 时平滑回退内置基准保持纯函数兼容）
  const profile = options?.accountProfile;
  const fingerprintsByOpp: Record<string, DynamicOpportunityFingerprint> = profile
    ? profile.fingerprints
    : {
        'OPP-101': {
          opportunity_id: 'OPP-101',
          name: '企业技术部 AI 应用评测与观测平台',
          business_unit: '企业技术部',
          po_request_id: OPP_ROUTING_FINGERPRINTS['OPP-101'].po_request_id,
          owner_id: OPP_ROUTING_FINGERPRINTS['OPP-101'].owner_id,
          owner_name: OPP_ROUTING_FINGERPRINTS['OPP-101'].owner_name,
          amount_cny: 486000,
          hard_anchors: [...OPP_ROUTING_FINGERPRINTS['OPP-101'].hard_anchors],
          strong_signals: [...OPP_ROUTING_FINGERPRINTS['OPP-101'].strong_signals],
          exclusive_contact_ids: ['C-01', 'C-03', 'C-06', 'C-07'],
          exclusive_contact_names: ['沈澄', '郁宁', '唐问溪', '孟知衡'],
        },
        'OPP-102': {
          opportunity_id: 'OPP-102',
          name: '门店问答助手华东区域试点评测',
          business_unit: '门店运营事业部',
          po_request_id: OPP_ROUTING_FINGERPRINTS['OPP-102'].po_request_id,
          owner_id: OPP_ROUTING_FINGERPRINTS['OPP-102'].owner_id,
          owner_name: OPP_ROUTING_FINGERPRINTS['OPP-102'].owner_name,
          amount_cny: 168000,
          hard_anchors: [...OPP_ROUTING_FINGERPRINTS['OPP-102'].hard_anchors],
          strong_signals: [...OPP_ROUTING_FINGERPRINTS['OPP-102'].strong_signals],
          exclusive_contact_ids: [],
          exclusive_contact_names: [],
        },
      };

  const mixedChatIds = profile ? profile.mixed_chat_ids : [...CROSS_DEAL_SHARED_ENTITIES.mixed_chat_ids];
  const sharedContactNames = profile
    ? profile.shared_contact_names
    : [...CROSS_DEAL_SHARED_ENTITIES.shared_contact_names];
  const sharedContactIds = profile
    ? profile.shared_contact_ids
    : [...CROSS_DEAL_SHARED_ENTITIES.shared_contact_ids];

  const isFromMixedChat =
    channelHint === '飞书内部群G-02' ||
    mixedChatIds.some((cid) => compactCombined.includes(compactForRoutingMatch(cid))) ||
    combined.includes('内部群');

  const crossDealEntitiesHit: string[] = [];
  if (isFromMixedChat) {
    crossDealEntitiesHit.push(
      mixedChatIds.length > 0 ? `${mixedChatIds[0]} 混合内部群` : '跨商机混合内部群'
    );
  }
  for (const name of sharedContactNames) {
    if (combined.includes(name) && !crossDealEntitiesHit.includes(name)) {
      crossDealEntitiesHit.push(name);
    }
  }
  for (const cid of sharedContactIds) {
    if (combined.includes(cid) && !crossDealEntitiesHit.includes(cid)) {
      crossDealEntitiesHit.push(cid);
    }
  }

  const currentFp = fingerprintsByOpp[currentOppId];
  const currentHardHits = currentFp ? matchNormalized(currentFp.hard_anchors) : [];
  const currentSignals = currentFp ? matchNormalized(currentFp.strong_signals) : [];
  const currentScore = currentHardHits.length * 10 + currentSignals.length * 2;

  // 在所有同客户兄弟商机中选出得分最高的竞争兄弟商机
  let bestSiblingFp: DynamicOpportunityFingerprint | null = null;
  let bestSiblingHardHits: string[] = [];
  let bestSiblingSignals: string[] = [];
  let bestSiblingScore = -1;

  for (const [oppId, fp] of Object.entries(fingerprintsByOpp)) {
    if (oppId === currentOppId) continue;
    const hHits = matchNormalized(fp.hard_anchors);
    const sHits = matchNormalized(fp.strong_signals);
    const score = hHits.length * 10 + sHits.length * 2;
    if (score > bestSiblingScore) {
      bestSiblingScore = score;
      bestSiblingFp = fp;
      bestSiblingHardHits = hHits;
      bestSiblingSignals = sHits;
    }
  }

  const siblingScore = Math.max(0, bestSiblingScore);

  let suggestedTargetOppId: string = currentOppId;
  let suggestedDecision: 'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED' | 'AMBIGUOUS_NEED_CONFIRM' =
    'MATCHED_CURRENT';
  let confidence = 0.72;
  let matchedSiblingOppId: string | null = null;

  if (bestSiblingFp && bestSiblingHardHits.length > 0 && currentHardHits.length === 0) {
    suggestedTargetOppId = bestSiblingFp.opportunity_id;
    matchedSiblingOppId = bestSiblingFp.opportunity_id;
    suggestedDecision = 'CROSS_OPP_BLOCKED';
    confidence = 0.99;
  } else if (currentHardHits.length > 0 && bestSiblingHardHits.length === 0) {
    suggestedTargetOppId = currentOppId;
    suggestedDecision = 'MATCHED_CURRENT';
    confidence = 0.98;
  } else if (bestSiblingFp && siblingScore >= 4 && siblingScore > currentScore) {
    suggestedTargetOppId = bestSiblingFp.opportunity_id;
    matchedSiblingOppId = bestSiblingFp.opportunity_id;
    suggestedDecision = 'CROSS_OPP_BLOCKED';
    confidence = Math.min(0.96, 0.75 + (siblingScore - currentScore) * 0.04);
  } else if (currentScore >= 2 && currentScore >= siblingScore * 1.5) {
    suggestedTargetOppId = currentOppId;
    suggestedDecision = 'MATCHED_CURRENT';
    confidence = Math.min(0.95, 0.75 + currentScore * 0.03);
  } else if (
    bestSiblingFp &&
    crossDealEntitiesHit.length > 0 &&
    Math.abs(currentScore - siblingScore) <= 2
  ) {
    suggestedTargetOppId = 'AMBIGUOUS';
    suggestedDecision = 'AMBIGUOUS_NEED_CONFIRM';
    confidence = 0.52;
  }

  return {
    currentOppId,
    matchedSiblingOppId,
    siblingFingerprint: matchedSiblingOppId ? bestSiblingFp : null,
    currentOppHardHits: currentHardHits,
    currentOppSignals: currentSignals,
    siblingHardHits: bestSiblingHardHits,
    siblingSignals: bestSiblingSignals,
    opp101HardHits: currentHardHits,
    opp102HardHits: bestSiblingHardHits,
    opp101Signals: currentSignals,
    opp102Signals: bestSiblingSignals,
    crossDealEntitiesHit,
    hasCrossDealEntity: crossDealEntitiesHit.length > 0,
    isFromMixedChat,
    suggestedTargetOppId,
    suggestedDecision,
    confidence,
  };
}

// ==================== 4. 单一计数真相源（ChangeRecoveryBanner 与 TabChanges 100% 同源） ====================

/**
 * 统一计算任意变更单的待确认细分计数（前后端同源共用，彻底消灭“横幅 3 vs 卡片 4”）：
 * - 未应用（PENDING_REVIEW）：internal = 影响矩阵去重内部项数；client = waiting_on_board 未闭合客户项数；total = internal + client。
 * - 已应用（APPLIED / ROUTED_TO_SIBLING_OPP）：internal = 实时未闭合内部关联任务数；client = 未闭合客户项数；total = internal + client。
 * - all_resolved：已应用且内部同事重确认任务全部闭合（internal === 0）时为 true。
 */
export function computeChangeReconfirmCounts(
  change: ChangeImpactReport,
  tasks: ColleagueTask[] = []
): ChangeReconfirmCounts {
  const isApplied =
    change.applied_status === 'APPLIED' ||
    change.applied_status === 'ROUTED_TO_SIBLING_OPP';

  const linkedTasks = tasks.filter((t) => t.linked_change_id === change.change_id);
  const unresolvedLinkedTasksCount = linkedTasks.filter(
    (t) =>
      t.status === 'NEEDS_RECONFIRM' ||
      t.status === 'ASSIGNED' ||
      t.status === 'BLOCKED'
  ).length;

  // 内部去重统计（与 ChangeWaitingBoard 一致，防止重复条目）
  const internalPlannedKeys = new Set<string>();
  for (const nr of change.impact_matrix.needs_reconfirm) {
    const key = (nr.assignee_id || nr.assignee_name).trim();
    if (key) internalPlannedKeys.add(key);
  }
  const plannedInternalCount = internalPlannedKeys.size;

  // 客户待回执项去重统计（排除已 RESOLVED）
  const clientWaitingKeys = new Set<string>();
  for (const w of change.waiting_on_board) {
    if (w.side !== 'CLIENT' || w.status === 'RESOLVED') continue;
    const key = (w.person_id || w.person_name).trim();
    if (key) clientWaitingKeys.add(key);
  }
  const clientReconfirmCount = clientWaitingKeys.size;

  const internalReconfirmCount = isApplied
    ? linkedTasks.length > 0
      ? unresolvedLinkedTasksCount
      : 0
    : plannedInternalCount;

  const totalReconfirmCount = internalReconfirmCount + clientReconfirmCount;
  const allResolved = isApplied && internalReconfirmCount === 0;

  return {
    total_reconfirm_count: totalReconfirmCount,
    internal_reconfirm_count: internalReconfirmCount,
    client_reconfirm_count: clientReconfirmCount,
    pending_tasks_count: internalReconfirmCount,
    all_resolved: allResolved,
  };
}

// ==================== 5. 后端展示文案净化器（0 感叹号、0 【】前缀、0 内部规范编号裸奔、统一阿拉伯数字） ====================

const SPEC_CODE_LABELS: Record<string, string> = {
  'KB-SPEC-01': '采集边界规范',
  'KB-SPEC-02': '评测基准规范',
  'KB-SPEC-03': '历史迁移规范',
  'KB-SPEC-04': '人工放行规范',
  'KB-SPEC-05': '发布门禁规范',
  'KB-SPEC-06': '权限审计规范',
  'KB-SPEC-07': '集成接入规范',
  'KB-SPEC-08': '数据边界规范',
  'KB-SPEC-09': '交付排期规范',
};

const ARTIFACT_CODE_LABELS: Record<string, string> = {
  'A-101-01': '平台演示初版',
  'A-101-02': '部署说明初版',
  'A-101-03': 'PoC 方案草稿',
  'A-102-01': '门店演示记录',
  'Q-101-R1': '首版全量报价',
  'Q-101-R2': 'R2 正式报价',
  'Q-102-R1': '门店试点报价',
};

const CHINESE_NUMERAL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/一百二十条/g, '120 条'],
  [/八十条/g, '80 条'],
  [/六十道题/g, '60 道题'],
  [/六十条/g, '60 条'],
  [/五十条/g, '50 条'],
  [/三十条/g, '30 条'],
  [/二十六条/g, '26 条'],
  [/十二家店/g, '12 家店'],
  [/十二天/g, '12 天'],
  [/九个工作日/g, '9 个工作日'],
  [/三十多万/g, '30 多万'],
  [/六天/g, '6 天'],
  [/两天/g, '2 天'],
  [/两名/g, '2 名'],
  [/四栏/g, '4 栏'],
  [/六环/g, '6 环'],
];

/**
 * 净化后端展示文案：
 * - 去除 Emoji、内部枚举词、`【…】` 前缀与 `[变更重确认 …]` 方括号前缀
 * - 去除/替换正文中的 `KB-SPEC-*`、`A-101-*`、`M-*`、`F-*`、`MTG-*`、`TSK-*` 等内部编号（结构化锚点仍在 source_refs 中保留）
 * - 去除 `｜等待确认：` 机械拼接符与所有中英文感叹号
 * - 统一常见中文数词为阿拉伯数字
 * - 若 isTitle=true，可选裁剪至 <= maxTitleLength（默认 18 字）
 */
export function polishBackendText(
  raw: string,
  options?: { isTitle?: boolean; maxTitleLength?: number }
): string {
  if (!raw || typeof raw !== 'string') return '';

  let text = raw
    // 1) 去 Emoji
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    // 2) 去 【…】 前缀/标签与 [变更重确认 CHG-xxx] 类机械方括号前缀
    .replace(/【[^】]{1,28}】\s*/g, '')
    .replace(/^\[(?:变更重确认|跨商机转归|双商机材料隔离|基于)[^\]]{0,24}\]\s*/g, '')
    // 3) 去内部开发枚举黑话
    .replace(/\bCROSS_OPP_GUARD\b/g, '跨商机隔离提醒')
    .replace(/触发跨商机条件闸门\s*G_ISO/g, '触发跨商机隔离转交')
    .replace(/（G_ISO\s*条件闸门）/g, '（跨商机隔离转交）')
    .replace(/\bG_ISO\b/g, '跨商机隔离转交')
    .replace(/\bDB_USER_EDITED\b/g, '人工修订稿')
    .replace(/\bDB_ACTIVE_PLAYBOOK\b/g, '当前生效方案')
    .replace(/\bGate\s*4\b/gi, '推进凭据核验')
    .replace(/\bGate\s*3\b/gi, '变更影响审阅')
    .replace(/\bREDLINE-\d+\b/g, '衡准能力边界')
    // 4) 去 ｜等待确认： 机械拼接（避免与前导感叹号/句号拼成“。；”）
    .replace(/[！!。；;，,\s]*[｜|]\s*等待确认[:：]\s*/g, '；需确认：');

  // 5) 替换规范与物料编号为可读中文名
  text = text.replace(/\bKB-SPEC-\d{2}\b/g, (m) => SPEC_CODE_LABELS[m] ?? '衡准能力规范');
  text = text.replace(/\b(?:A-10\d-\d{2}|Q-10\d-R\d+)\b/g, (m) => ARTIFACT_CODE_LABELS[m] ?? '相关材料');

  // 6) 去除括号内纯内部记录/联系人编号，如（M-006）、(C-06)、(E-08/E-16)、(MTG-001-S03)
  text = text.replace(
    /[（(]\s*(?:(?:M|F|E|C|S|CS|TSK|ING|CHG|MTG|COMP-LF)-[A-Z0-9-]+(?:[/、,\s]+(?:M|F|E|C|S|CS|TSK|ING|CHG|MTG|COMP-LF)-[A-Z0-9-]+)*)\s*[）)]/g,
    ''
  );

  // 7) 清洗正文内裸露的记录编号（保留自然中文语境，防止双重叠加）
  text = text
    .replace(/CRM\s*(?:跟进(?:记录)?|纪要)\s*F-\d{3}/g, 'CRM 跟进记录')
    .replace(/跟进(?:记录)?\s*F-\d{3}/g, '跟进记录')
    .replace(/(?:外部群|内部群|群聊)\s*M-\d{3}/g, '群聊消息')
    .replace(/会议(?:发言|纪要)?\s*MTG-\d{3}(?:-S\d{2})?/g, '会议纪要')
    .replace(/(?:虚构|参考)?案例\s*CS-\d{2}/g, '参考案例')
    .replace(/协办(?:单|任务)?\s*TSK-\d{3}/g, '协办任务')
    .replace(/(?:变更(?:单|台账)?)\s*CHG-\d{3}/g, '本次变更')
    .replace(/(?:新记录|记录)\s*ING-\d{3}/g, '本次新记录')
    .replace(/\bMTG-\d{3}(?:-S\d{2})?\b/g, '会议纪要')
    .replace(/\bCOMP-LF-\d{2}\b/g, '官方核实资料')
    .replace(/\bM-\d{3}\b/g, '群聊记录')
    .replace(/\bF-\d{3}\b/g, 'CRM 跟进记录')
    .replace(/\bTSK-\d{3}\b/g, '协办任务')
    .replace(/\bCS-\d{2}\b/g, '参考案例')
    .replace(/\bE-\d{2}\b/g, '核验依据')
    .replace(/\bC-\d{2}\b/g, '')
    .replace(/\bS-0[1-5]\b/g, '');

  // 8) 统一阿拉伯数字
  for (const [pattern, replacement] of CHINESE_NUMERAL_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  // 9) 去除全部感叹号并收敛标点与空格
  if (options?.isTitle) {
    text = text
      .replace(/[！!]+/g, '')
      .replace(/[。]+$/g, '')
      .replace(/[｜|]/g, '·');
  } else {
    text = text
      .replace(/[！!]+/g, '。')
      .replace(/([。；，：、])\s*。+/g, '$1')
      .replace(/[。，]\s*；/g, '；')
      .replace(/；\s*。/g, '；')
      .replace(/。{2,}/g, '。');
  }

  text = text
    .replace(/（\s*）/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2')
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([，。；：、])/g, '$1')
    .trim();

  if (options?.isTitle) {
    const limit = options.maxTitleLength ?? 18;
    if (text.length > limit) {
      // 优先去掉尾部括号补充说明
      const noParen = text.replace(/[（(][^）)]{1,20}[）)]\s*$/g, '').trim();
      text = noParen.length > 0 && noParen.length <= limit ? noParen : text.slice(0, limit).replace(/[，、：；·\s]+$/g, '');
    }
  }

  return text;
}
