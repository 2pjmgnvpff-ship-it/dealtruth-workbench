import {
  DELIVERABLE_META,
  type DeterministicRoutingSignalResult,
} from '../dependency-graph';
import { getSeedRegistry } from '../seed/adapter';
import type {
  ActionablePlaybook,
  AuditDossier,
  ColleagueTask,
  DeliverableId,
  IngestedRecord,
  OpportunityBlocker,
  UniversalRecordItem,
} from '../types';

/** 依据 Gate 1 勾选的卡点，确定性地推荐本轮优先立项的 D* 模块集合 */
export function inferTargetDeliverablesFromBlockers(
  selectedBlockers: OpportunityBlocker[]
): DeliverableId[] {
  const result = new Set<DeliverableId>();
  for (const b of selectedBlockers) {
    if (b.blocker_id === 'BLK-01') {
      result.add('D2');
      result.add('D5');
    } else if (b.blocker_id === 'BLK-02') {
      result.add('D1');
    } else if (b.blocker_id === 'BLK-03') {
      result.add('D3');
    } else if (b.blocker_id === 'BLK-04') {
      result.add('D4');
      result.add('D7');
    } else if (b.blocker_id === 'BLK-05') {
      result.add('D6');
    } else {
      // 通用按 premise 推断
      for (const p of b.premise_ids) {
        if (p === 'P1' || p === 'P2') {
          result.add('D2');
          result.add('D5');
        } else if (p === 'P3' || p === 'P5') {
          result.add('D3');
        } else if (p === 'P4') {
          result.add('D1');
        } else if (p === 'P6') {
          result.add('D4');
          result.add('D7');
        } else if (p === 'P8') {
          result.add('D6');
        } else if (p === 'P7') {
          result.add('D7');
        }
      }
    }
  }
  const order: DeliverableId[] = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
  const list = order.filter((id) => result.has(id));
  return list.length > 0 ? list : ['D1', 'D2', 'D3'];
}

/**
 * 构建 Agent 2（策略编排师）精炼高信噪比 Prompt
 * 控制体积在 ~2,000 tokens 内，确保 Antigravity CLI (gemini-4-hydrogen-low) 5–12 秒内高质量产出严格 JSON
 */
export function buildAgent2PlaybookPrompts(params: {
  dossier: AuditDossier;
  selectedBlockers: OpportunityBlocker[];
  targetModuleIds: DeliverableId[];
  userCustomInstruction?: string;
  universalRecords: Record<string, UniversalRecordItem>;
}): {
  systemPrompt: string;
  userPrompt: string;
  inputRecordIds: string[];
} {
  const { dossier, selectedBlockers, targetModuleIds, userCustomInstruction, universalRecords } =
    params;

  const redlinesText = [
    '- REDLINE-01(KB-SPEC-01): 禁止承诺自动补齐历史缺失 prompt_version',
    '- REDLINE-02(KB-SPEC-03): 禁止承诺历史全量无损迁移',
    '- REDLINE-03(KB-SPEC-05): 禁止承诺平台自动阻断发布（由客户CI执行）',
    '- REDLINE-04(KB-SPEC-04): 禁止承诺模型评审完全替代高风险人工放行',
    '- REDLINE-05(KB-SPEC-08): 禁止把境内存储等同于数据不出境（须覆6环）',
    '- REDLINE-06(KB-SPEC-09): 禁止未经交付书面确认承诺客户侧/专属两周可用或全离线可用',
    '- REDLINE-07(KB-SPEC-08): 禁止把SSO/SCIM及外部审计当无条件开箱即用',
    '- REDLINE-08(KB-SPEC-09/M-014): 禁止PoC等同生产/合规；严禁未经商务审批按35万成交或免费交付',
    '- REDLINE-09(CS-01~04): 引用虚构案例数字须标明实验范围前提',
  ].join('\n');

  const systemPrompt = [
    '你是 DealTruth 商机协同工作台的「推进方案编排引擎」。请直接一次性输出严格 UTF-8 JSON 对象，禁止调用任何工具。',
    '输出 Schema：{ "deliverable_modules": [{ module_id, title, content_md, depends_on_premises, depends_on_claim_ids, capability_guardrails, source_refs: [{ record_id, quote_excerpt }] }], "colleague_tasks": [{ title, deliverable, assignee_id, due_at, dependencies, linked_module_ids, depends_on_premises }], "client_outreach_draft": { channel, recipient, title, body, tone_note }, "mutual_action_plan": [{ step_id, milestone, owner_side("客户"|"衡准"), owner_name, target_date, deliverable }] }。',
    '硬规则：',
    '1. module_id 仅限 target_module_ids 给定列表。每个模块 title 与每条 colleague_tasks[].title 必须精炼且严格 <= 18 字，不得包含物料编号（如 A-101-01、Q-101-R1）。每块 content_md 精炼高密度（80–150 字，列清可执行动作与话术边界）。',
    '2. 每块 source_refs 含 2 条真实引用，record_id 仅取自下文锚点表，quote_excerpt 必须逐字摘自该条原文。严禁引用 OPP-102（M-017~M-020、Q-102-R1、PR-STORE-19）。',
    '3. 竞品口径红线：Langfuse 已于 2025-06 将 LLM-as-a-Judge 与人工标注队列 MIT 开源且支持 OTel，严禁误称开源版无此能力；转打企业版付费墙（Project RBAC、Audit Logs、Protected Labels、SCIM、Retention）、无中国节点与 6 组件 35–55 万 TCO。',
    '4. 衡准 9 条能力红线（严禁触碰，包括对客话术与共同推进清单）：',
    redlinesText,
    '5. 同事协办单仅派给 S-02 贺言（D1/D3/D6）、S-03 邱时（D2/D5）、S-04 陶遥（D4），严禁派给 S-05 傅琳。due_at 统一用 YYYY-MM-DD 格式（如 2026-11-19）。',
    '6. client_outreach_draft 必为可直接复制发往远岚外部对接群给沈澄、周启屿的高情商体面会前同步话术（120–220 字），不丢销售颜面地自然把“境内存储与两周试用”校准为“完整 6 环数据流图与两阶段推进”，确认明日带齐三件套并顺势邀请信息安全负责人唐问溪评审。',
    '7. mutual_action_plan 必输出 4–5 条可发给客户对齐的 11-19 共同推进清单（step_id 为 MAP-01~MAP-05，target_date 用 YYYY-MM-DD 格式）。',
    '8. 展示文案洁净强约束：所有展示文本（title、content_md、deliverable、capability_guardrails、client_outreach_draft、mutual_action_plan）严禁出现 Emoji、系统枚举词、感叹号（！或 !）、【】中括号前缀、“｜等待确认：”拼接符，以及任何内部编号（KB-SPEC-*、A-101-*、Q-101-*、M-*、F-*、MTG-*、TSK-*、CS-*、COMP-LF-*、C-*、S-*，编号只允许放在 source_refs 或结构字段中，正文改写为自然中文名称如“数据边界规范”“部署说明初版”“PoC 方案草稿”）；数字统一使用阿拉伯数字（如 12 天、120 条、6 环、2 周）。',
  ].join('\n');

  // 按目标模块动态精挑最相关的 OPP-101 锚点（控制在 ~24 条以内，保证高信噪比与 5-15s 低延迟）
  const baseIds = ['OPP-101', 'M-005', 'M-011', 'F-012'];
  const moduleAnchorMap: Record<DeliverableId, string[]> = {
    D1: ['ACC-001', 'A-101-01', 'M-003', 'M-004', 'MTG-001-S01', 'MTG-001-S03', 'F-003', 'KB-SPEC-01', 'KB-SPEC-05', 'CS-01', 'CS-02'],
    D2: ['A-101-02', 'M-006', 'M-007', 'M-010', 'M-013', 'M-016', 'F-011', 'KB-SPEC-08'],
    D3: ['A-101-03', 'M-009', 'M-010', 'M-015', 'F-009', 'KB-SPEC-04', 'KB-SPEC-09', 'CS-03'],
    D4: ['Q-101-R1', 'M-008', 'M-014', 'F-008'],
    D5: ['M-006', 'M-007', 'M-012', 'M-016', 'F-011', 'KB-SPEC-09', 'CS-03'],
    D6: ['M-001', 'M-004', 'F-001', 'F-004', 'COMP-LF-01', 'COMP-LF-03', 'COMP-LF-04', 'COMP-LF-05', 'COMP-LF-06'],
    D7: ['OPP-101', 'M-005', 'M-011', 'F-012', 'Q-101-R1'],
  };
  const allowedSet = new Set<string>(baseIds);
  for (const modId of targetModuleIds) {
    for (const id of moduleAnchorMap[modId] ?? []) {
      allowedSet.add(id);
    }
  }
  const allowedIds = Array.from(allowedSet).filter((id) => Boolean(universalRecords[id]));

  const anchorLines = allowedIds
    .map((id) => {
      const item = universalRecords[id];
      const snippet = item.raw_text.replace(/\s+/g, ' ').slice(0, 96);
      return `[${id}](${item.speaker_name ?? item.kind}): ${snippet}`;
    })
    .join('\n');

  const claimsBrief = dossier.claims
    .filter((c) => !c.is_cross_deal_boundary)
    .map((c) => `- ${c.claim_id}[${c.evidence_grade}|${c.premise_id}]: ${c.statement.slice(0, 88)}`)
    .join('\n');

  const blockersBrief = selectedBlockers
    .map((b) => `- ${b.blocker_id}[${b.premise_ids.join(',')}]: ${b.title}`)
    .join('\n');

  const targetModulesSpec = targetModuleIds
    .map(
      (id) =>
        `- ${id}: ${DELIVERABLE_META[id].title} (默认前提:${DELIVERABLE_META[id].default_premises.join(',')})`
    )
    .join('\n');

  const userPrompt = [
    `商机：OPP-101 远岚企业技术部(PR-TECH-06，实证S2，明日11-19复盘)`,
    `勾选卡点：\n${blockersBrief}`,
    userCustomInstruction?.trim() ? `林乔补充指示：${userCustomInstruction.trim()}` : '',
    `目标模块（仅生成以下模块，每块 content_md 80–150 字）：\n${targetModulesSpec}`,
    `审计断言：\n${claimsBrief}`,
    `允许引用锚点（quote_excerpt 必为下列原文连续子串）：\n${anchorLines}`,
    `请直接输出包含 deliverable_modules(${targetModuleIds.join('/')})、colleague_tasks(S-02/S-03/S-04)、client_outreach_draft 与 mutual_action_plan 的紧凑 JSON。`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    systemPrompt,
    userPrompt,
    inputRecordIds: allowedIds,
  };
}

/**
 * 构建 Agent 3（变更裁决官）精炼高信噪比 Prompt
 * 接收确定性路由特征 + 最新 DB 持久化 Playbook（含 Gate 2 user_edited 稿）+ ColleagueTasks + E-02/M-014 历史红线
 */
export function buildAgent3ChangePrompts(params: {
  ingested: IngestedRecord;
  routingSignals: DeterministicRoutingSignalResult;
  currentPlaybook: ActionablePlaybook | null;
  existingTasks: ColleagueTask[];
  dossier: AuditDossier;
}): {
  systemPrompt: string;
  userPrompt: string;
  inputRecordIds: string[];
} {
  const { ingested, routingSignals, currentPlaybook, existingTasks, dossier } = params;
  const seed = getSeedRegistry();

  const oppFingerprints = seed.portfolioSummaries
    .map(
      (o) =>
        `${o.opportunity_id}|${o.account_name}·${o.business_unit}|${o.po_request_id}|${o.owner_name}(${o.owner_contact_id})|${(o.amount_cny / 10000).toFixed(1)}万`
    )
    .join('\n');

  const systemPrompt = [
    '你是 DealTruth 商机协同工作台的「变更影响研判引擎」。禁止调用任何工具，直接单轮输出紧凑合法 UTF-8 JSON。',
    '输出 Schema：{ routing: { target_opportunity_id, confidence, decision("MATCHED_CURRENT"|"CROSS_OPP_BLOCKED"|"AMBIGUOUS_NEED_CONFIRM"), matched_signals[], cross_deal_warning, rationale }, affected_premises(P1~P8[]), progression_gate_alert({ triggered, attempted_stage, enforced_stage, reason } | null), invalidated_drafts([{ target_id(D1~D7), reason, proposed_after_text, hidden_conflict_alert }]), needs_reconfirm_notes([{ assignee_id, why_affected, waiting_for_result, suggested_due_at }]), client_waiting_items([{ person_id, person_name, role, waiting_for_result, due_at }]), still_valid_notes([{ target_id(D1~D7), why_reusable }]) }。',
    '铁律：',
    '1. 同客户多商机防串线隔离：禁止按混合内部群默认归属判断！结合采购编号、金额、业务部门、负责人与场景特征精确区分同客户兄弟商机（例如远岚企业技术部 OPP-101/PR-TECH-06/48.6万/林乔 vs 门店运营 OPP-102/PR-STORE-19/16.8万/60条门店制度题/区域预算会/傅琳 S-05）。若实质属兄弟商机，设 decision="CROSS_OPP_BLOCKED", target_opportunity_id=对应兄弟商机ID, affected_premises=[], invalidated_drafts=[]，仅在 needs_reconfirm_notes 安排对应兄弟商机负责人与跨单售前贺言 S-02。',
    '2. 归属 OPP-101 时严禁派给 S-05 傅琳！内部仅用 S-02 贺言(D1/D3/D6)、S-03 邱时(D2/D5)、S-04 陶遥(D4)、S-01 林乔(D7)。',
    '3. 虚假推进拦截：仅凭口头/微信转述或未经审批的口头 35 万试图改 S3/S4/S5（如商务签约/11-30 签），必设 progression_gate_alert={ triggered:true, attempted_stage:"S5", enforced_stage:"S1", reason:"清晰自然中文的拦截理由" }。',
    '4. 历史字段冲突与 P4/P5 边界：周启屿披露旧链路未保证每条带 prompt_version（MTG-001-S03），衡准无法自动补齐历史未埋点字段。仅当新记录披露客户实际 OTEL 埋点/导出字段现状变化时勾选 P4；若新记录仅提出 PoC 样本数与验收门槛（如 50 条每条溯源提示词版本），应归入 P5（勿误勾 P4 以免误伤可沿用的 D1 客服演示），并在 D3 的 hidden_conflict_alert 明确提示与旧链路缺 prompt_version 的历史冲突！',
    '5. 严守竞品口径（Langfuse 2025-06 已将 LLM-as-a-Judge 与人工标注队列 MIT 开源并支持 OTel）与衡准能力边界（全离线兼容性另行确认、180 天审计与 SIEM 以交付确认为准、不私承 35 万、不自动阻断发布）。',
    '6. 识别依据标签与展示文案洁净强约束：',
    '   - routing.matched_signals 最多 6 枚，每枚必须是 2–6 字简洁关键词（例如 "180 天审计"、"内网离线"、"唐问溪"、"私有模型"、"禁止托管"、"PR-STORE-19"、"16.8 万"、"区域预算会"），严禁输出完整长句，单枚标签不得超过 8 个汉字。',
    '   - 所有输出正文（rationale、cross_deal_warning、reason、proposed_after_text、hidden_conflict_alert、why_affected、waiting_for_result、why_reusable、progression_gate_alert.reason）严禁包含 Emoji、开发枚举词（G_ISO、CROSS_OPP_GUARD、Gate 4）、感叹号（！或 !）、【】中括号前缀、“｜等待确认：”拼接符，以及正文中裸露的 KB-SPEC-*、A-101-*、M-*、F-*、MTG-*、TSK-* 内部编号；数字统一使用阿拉伯数字。',
    '   - invalidated_drafts 仅针对下文已立项 D* 起草（每条 proposed_after_text 简明精炼 60–120 字）。',
  ].join('\n');

  const plannedModulesBrief =
    currentPlaybook && currentPlaybook.deliverable_modules.length > 0
      ? currentPlaybook.deliverable_modules
          .map(
            (m) =>
              `- ${m.module_id}(${m.title})[${m.depends_on_premises.join(',')}${m.user_edited ? '|人工已改' : ''}]: ${m.content_md.replace(/\n+/g, ' ').slice(0, 140)}`
          )
          .join('\n')
      : '（尚未生成 Playbook 模块，invalidated_drafts 输出 []）';

  const existingTasksBrief =
    existingTasks.length > 0
      ? existingTasks
          .map(
            (t) =>
              `- ${t.task_id}[${t.opportunity_id}|${t.status}] ${t.assignee_name}(${t.assignee_id}) 关联:${t.linked_module_ids.join(',')} 交付:${t.deliverable.slice(0, 50)}`
          )
          .join('\n')
      : '（无）';

  const keyConstraints = [
    '- E-02(MTG-001-S03/M-009): 旧链路导出未保证每条带 prompt_version，KB-SPEC-01 禁承诺自动补齐。',
    '- E-08/E-09(M-012/M-013/KB-SPEC-08/09): 两周仅限获批样本+标准托管；全离线兼容另行确认；180天审计/SIEM 以交付确认为准。',
    '- E-10(F-008/M-008/M-014): 30-35万为转述未过会测算；陶遥锁死范围确定前不发 R2，禁私承 35 万。',
    '- E-07/E-16(M-005/F-012): 郁宁禁写生产批准；安全 C-06 唐问溪未进群；采购 C-04 顾苒未正式开会。',
  ].join('\n');

  const siblingLabel = routingSignals.siblingFingerprint
    ? `${routingSignals.siblingFingerprint.opportunity_id}(${routingSignals.siblingFingerprint.business_unit}/${routingSignals.siblingFingerprint.po_request_id}/${(routingSignals.siblingFingerprint.amount_cny / 10000).toFixed(1)}万/${routingSignals.siblingFingerprint.owner_name})`
    : '同客户兄弟商机';

  const userPrompt = [
    `新记录 ${ingested.record_id}（渠道:${ingested.channel_hint ?? '未指定'}｜发言人:${ingested.speaker_hint ?? '未指定'}）：`,
    ingested.raw_text,
    `路由初筛：current=${routingSignals.currentOppId}, target=${routingSignals.suggestedTargetOppId}, decision=${routingSignals.suggestedDecision}, sibling=${siblingLabel}, currentHits=${routingSignals.currentOppHardHits.concat(routingSignals.currentOppSignals).slice(0, 6).join(',') || '无'}, siblingHits=${routingSignals.siblingHardHits.concat(routingSignals.siblingSignals).slice(0, 6).join(',') || '无'}, cross=${routingSignals.crossDealEntitiesHit.join(',') || '无'}`,
    `前提字典：P1部署离线 | P2合规样本审计 | P3首期应用范围 | P4现有OTEL字段 | P5PoC样本验收人 | P6预算采购审批 | P7干系人授权 | P8竞品Langfuse自研`,
    `10商机指纹：\n${oppFingerprints}`,
    `当前 OPP-101 已立项模块：\n${plannedModulesBrief}`,
    `现有协办单：\n${existingTasksBrief}`,
    `关键历史约束：\n${keyConstraints}`,
    '请直接输出紧凑严格 JSON 对象（不要冗余长文）。',
  ].join('\n\n');

  const inputRecordIds = Array.from(
    new Set([
      ingested.record_id,
      ...dossier.claims.flatMap((c) => c.source_refs.map((r) => r.record_id)),
    ])
  ).slice(0, 32);

  return { systemPrompt, userPrompt, inputRecordIds };
}

/**
 * Agent 1（实证侦察官）可选 Live LLM 重审 Prompt
 */
export function buildAgent1AuditPrompts(params: {
  universalRecords: Record<string, UniversalRecordItem>;
}): {
  systemPrompt: string;
  userPrompt: string;
  inputRecordIds: string[];
} {
  const opp101Records = Object.values(params.universalRecords).filter(
    (r) =>
      r.opportunity_id === 'OPP-101' ||
      r.record_id === 'ACC-001' ||
      r.record_id === 'M-017'
  );

  const systemPrompt = [
    '你是 DealTruth 工作台的「Agent 1 · 实证侦察官（Evidence & Risk Auditor）」。',
    '职责：仅做客观向后证据审计，严禁产出对客推进方案或商务报价承诺。',
    '请对远岚零售科技 OPP-101 输出严格 JSON：{ "truth_stage": "S2", "inflation_reasons": string[], "claims": [{ "claim_id": "E-01", "premise_id": "P1"~"P8", "statement": string, "evidence_grade": "L1"|"L2"|"L3"|"L4", "relay_chain"?: string[], "action_constraint": string, "is_cross_deal_boundary"?: boolean, "source_refs": [{ "record_id": string, "quote_excerpt": string }] }] }。',
    '铁律：',
    '1. 严格区分 L1（客户本人外部群/会议一手原话）、L2（二手转述或 CRM 记述，例如 F-008 顾苒经沈澄转述 30-35 万必标 L2）、L3（单方草稿/未接受报价/预测日/拖欠承诺）、L4（越权承诺或草稿遭驳回，如 M-006 境内不出境/两周可用、A-101-03 120 条样本）。',
    '2. quote_excerpt 必须逐字摘自原始文本。',
    '3. 至少覆盖 10 条核心实证断言（含旧链路缺 prompt_version、两周与不出境纠偏、30–35 万转述、120 条否认、拖欠 12 天字段清单、门店线隔离）。',
    '4. 所有 statement、action_constraint 与 inflation_reasons 严禁出现感叹号（！或 !）、【】中括号前缀及正文内裸露的 KB-SPEC-*、A-101-*、M-*、F-*、TSK-* 编号（编号仅保留在 source_refs 中），数字统一使用阿拉伯数字。',
  ].join('\n');

  const recordsText = opp101Records
    .map(
      (r) =>
        `[${r.record_id}] (${r.kind}|${r.speaker_name ?? ''}|${r.timestamp ?? ''}${r.dirty_data_warning ? '|脏数据提示:' + r.dirty_data_warning : ''}): ${r.raw_text.slice(0, 180)}`
    )
    .join('\n');

  const userPrompt = [
    '请基于以下 OPP-101 原始记录进行独立证据审计并输出严格 JSON：',
    recordsText,
  ].join('\n');

  return {
    systemPrompt,
    userPrompt,
    inputRecordIds: opp101Records.map((r) => r.record_id),
  };
}
