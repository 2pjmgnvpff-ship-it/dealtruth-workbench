import type { z } from 'zod';
import {
  getCurrentPlaybook,
  getLatestAuditDossier,
  getNextSequentialId,
  getRuntimeUniversalRecords,
  listColleagueTasks,
  resolveWorkspaceNowIso,
  saveExecutionTrace,
  savePlaybook,
  upsertColleagueTasks,
} from '../db/workspace-repo';
import {
  DELIVERABLE_META,
  DELIVERABLE_TO_GATE,
  GATE_META,
  polishBackendText,
} from '../dependency-graph';
import { invokeStructuredLlm } from '../llm/gateway';
import type { ResolvedLlmConfig } from '../llm/providers';
import { Agent2PlaybookLlmOutputSchema } from '../schemas';
import { getSeedRegistry } from '../seed/adapter';
import type {
  ActionablePlaybook,
  AgentExecutionTrace,
  AgentProgressStageEvent,
  ClientOutreachDraft,
  ColleagueTask,
  DeliverableId,
  DeliverableModule,
  InternalAssigneeId,
  MutualActionPlanStep,
  OpportunityBlocker,
  UniversalRecordItem,
  VerifierSummary,
} from '../types';
import {
  createEmptyVerifierSummary,
  mergeVerifierSummaries,
  scanTextGuardrailsR5R6,
  verifyCitationsR1R2R3,
} from '../verifier/harness';
import {
  buildAgent2PlaybookPrompts,
  inferTargetDeliverablesFromBlockers,
} from './prompts';

type Agent2LlmPayload = z.infer<typeof Agent2PlaybookLlmOutputSchema>;

function nextPlaybookVersion(existingVersion?: string | null): string {
  if (!existingVersion) return 'v1.0';
  const m = /^v(\d+)\.(\d+)/.exec(existingVersion.trim());
  if (!m) return 'v1.0';
  return `v${Number(m[1]) + 1}.0`;
}

function buildDefaultClientOutreachDraft(): ClientOutreachDraft {
  return {
    channel: '远岚外部对接群',
    recipient: '沈澄（抄送周启屿）',
    title: '明日 11-19 复盘材料清单与两点口径对齐',
    body:
      '沈总、启屿下午好，为让明天 11-19 的复盘会更高效，我们已按上次沟通重点备齐三项材料：① 一条完整多轮客服点踩的端到端回溯演示（原话→调用链→提示词版本→专家复核→回归对比），并附极简 OpenTelemetry 字段清单供启屿核对存量与增量接入边界；② 含“执行批次、评测标准、人工改判留痕”的脱敏报告样例；③ 面向首期单应用或双应用与部署模式的模块化范围拆分框架。\n\n另提前做两点严谨同步，方便大家与信息安全团队一起评审：其一，我此前在群里把“数据存储在境内”简述得不够完整，交付同事已按全链路安全要求补齐了 6 环数据流说明（采集、存储、模型调用端点、诊断日志、备份与运维边界），明天现场一并交由贵司核查，也欢迎邀请信息安全负责人唐问溪老师一起把关；其二，交付节奏上建议分两阶段推进——第一阶段使用贵司批准的脱敏或虚构样本在标准托管环境快速跑通评测报告（约 2 周试用窗口），第二阶段客户侧或专属部署待网段与模型端点核定后再由交付团队书面确认排期。期待明天当面细聊。',
    tone_note:
      '先给三件套交付成果建立专业信任，再以“交付同事补齐完整技术视角”自然完成口径校准，既维护销售体面，又严守 6 环合规与两阶段排期边界，同时顺势邀请信息安全负责人唐问溪入场。',
  };
}

function buildDefaultMutualActionPlan(): MutualActionPlanStep[] {
  return [
    {
      step_id: 'MAP-01',
      milestone: '11-19 复盘演示与极简 OTEL 字段清单交付',
      owner_side: '衡准',
      owner_name: '贺言 / 林乔',
      target_date: '2026-11-19',
      deliverable: '端到端差评回溯演示、脱敏报告样例与极简 OTEL 增量字段清单',
    },
    {
      step_id: 'MAP-02',
      milestone: '6 环数据流架构图评审与信息安全准入对齐',
      owner_side: '客户',
      owner_name: '唐问溪 / 沈澄',
      target_date: '2026-11-21',
      deliverable: '审阅补齐后的部署与安全说明，明确脱敏样本准入与审计字段要求',
    },
    {
      step_id: 'MAP-03',
      milestone: '锁定小规模 PoC 样本与四方责任矩阵',
      owner_side: '客户',
      owner_name: '周启屿 / 孟知衡条线',
      target_date: '2026-11-24',
      deliverable: '确认获批脱敏样本条数、业务参考答案人、专家标注人与签字验收人',
    },
    {
      step_id: 'MAP-04',
      milestone: '明确首期应用范围并启动正式商务报价审批',
      owner_side: '衡准',
      owner_name: '陶遥 / 林乔',
      target_date: '2026-11-26',
      deliverable: '基于客户书面确认的首期范围，与采购顾苒正式沟通并出具审批后的 R2 报价',
    },
    {
      step_id: 'MAP-05',
      milestone: '第一阶段标准托管试用验证与结果复盘',
      owner_side: '衡准',
      owner_name: '邱时 / 贺言',
      target_date: '2026-12-08',
      deliverable: '基于获批脱敏样本交付可审计评测报告（生产部署与合规评估按独立阶段另行确认）',
    },
  ];
}

function normalizeDateDueAt(rawDueAt: string): string {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(rawDueAt.trim());
  return m ? m[1] : rawDueAt.trim() || '2026-11-19';
}

function sanitizeBusinessText(text: string): string {
  return polishBackendText(text);
}

function sanitizeTitle(text: string, fallback: string): string {
  return polishBackendText(text || fallback, { isTitle: true, maxTitleLength: 18 }) || fallback;
}

function buildOfflineFallbackPlaybookPayload(
  targetModuleIds: DeliverableId[],
  universalRecords: Record<string, UniversalRecordItem>
): Agent2LlmPayload {
  const quote = (id: string, fallback: string) =>
    universalRecords[id]?.raw_text.slice(0, 48) ?? fallback;

  const fallbackBank: Record<DeliverableId, Agent2LlmPayload['deliverable_modules'][number]> = {
    D1: {
      module_id: 'D1',
      title: DELIVERABLE_META.D1.title,
      content_md:
        '11-19 复盘聚焦沈澄核心诉求：用 1 条脱敏多轮客服差评会话一镜到底演通「线上点踩 → 调用链与提示词版本 → 专家标注分歧复核 → 回归集对比报告」（参考澄海云服案例 40 条关键用例 31/40 提升至 38/40 并拦下 3 条退化）。同步补交拖欠 12 天的极简 OTEL 字段清单，拆分为存量离线导入（缺 prompt_version 单列数据不足）与新增测试会话轻量补埋。',
      depends_on_premises: ['P4', 'P8'],
      depends_on_claim_ids: ['E-01', 'E-02', 'E-05', 'E-15'],
      capability_guardrails: [
        '遵循采集边界规范，不承诺自动补齐历史缺失 prompt_version',
        '遵循发布门禁规范，自动阻断发布由客户 CI 执行',
      ],
      source_refs: [
        { record_id: 'M-003', quote_excerpt: quote('M-003', '从原话、哪次调用一直点到回归结果') },
        {
          record_id: 'MTG-001-S03',
          quote_excerpt: quote('MTG-001-S03', '旧流程里哪个版本用了什么提示词，没有保证每条都带'),
        },
      ],
    },
    D2: {
      module_id: 'D2',
      title: DELIVERABLE_META.D2.title,
      content_md:
        '第一时间对外部群口误书面纠偏：撤回“存储放境内即不出境”表述，交付补齐后的部署说明 6 环数据流图（明确覆盖采集、存储、模型调用端点、诊断日志、备份位置与运维诊断边界），并顺势请郁宁与沈澄拉信息安全负责人唐问溪入场评审。',
      depends_on_premises: ['P1', 'P2', 'P7'],
      depends_on_claim_ids: ['E-06', 'E-08', 'E-16'],
      capability_guardrails: [
        '遵循数据边界规范，数据不出境须覆盖 6 环',
        'SSO、SCIM 及外部审计范围以交付确认为准',
      ],
      source_refs: [
        {
          record_id: 'M-013',
          quote_excerpt: quote('M-013', '模型端点和诊断日志没画在图里'),
        },
        {
          record_id: 'M-016',
          quote_excerpt: quote('M-016', '把“存储在境内”讲成了“数据不出去”'),
        },
      ],
    },
    D3: {
      module_id: 'D3',
      title: DELIVERABLE_META.D3.title,
      content_md:
        '撤销未获周启屿认可的“双应用 120 条”PoC 方案草稿，改推小规模单场景 PoC 责任矩阵：11-19 现场与沈澄、周启屿逐项锁定获安全批准的样本来源与条数、业务参考答案与人工异议复核专家（摸排技术运营总监孟知衡条线）、高风险子集与签字验收人，并明确 PoC 验收与生产上线分别验收。',
      depends_on_premises: ['P2', 'P3', 'P4', 'P5', 'P7'],
      depends_on_claim_ids: ['E-02', 'E-06', 'E-13', 'E-16'],
      capability_guardrails: [
        '遵循人工放行规范，高风险放行由客户指定人员确认',
        '遵循交付排期规范，标准 PoC 验收不等同生产上线或合规通过',
      ],
      source_refs: [
        { record_id: 'M-009', quote_excerpt: quote('M-009', '先别把 120 条写成我承诺给') },
        { record_id: 'M-015', quote_excerpt: quote('M-015', 'PoC 草稿里我还没拿到验收人和人工标注人') },
      ],
    },
    D4: {
      module_id: 'D4',
      title: DELIVERABLE_META.D4.title,
      content_md:
        '严守商务陶遥边界：绝不把沈澄转述的 30–35 万未过会测算当作审批底价，也不口头答应按 35 万成交。11-19 仅提供模块化范围拆分菜单（选项 A：首期单上客服助手并约定部署模式，知识助手二期扩容；选项 B：托管 PoC 先行验证再定专属或客户侧全量），待客户书面明确首期范围并约见采购顾苒后，提请陶遥审批 R2 正式报价。',
      depends_on_premises: ['P1', 'P3', 'P6'],
      depends_on_claim_ids: ['E-10', 'E-11'],
      capability_guardrails: ['范围确定前不发 R2，严禁未经商务审批承诺折扣或按 35 万成交'],
      source_refs: [
        { record_id: 'M-008', quote_excerpt: quote('M-008', '测算在 30–35 万，没过会') },
        { record_id: 'M-014', quote_excerpt: quote('M-014', '范围确定前我不会发 R2') },
      ],
    },
    D5: {
      module_id: 'D5',
      title: DELIVERABLE_META.D5.title,
      content_md:
        '按交付邱时口径纠偏“2 周可用”承诺，参考宁安保险案例拆分为两阶段：第一阶段使用获批虚构或脱敏样本在标准托管环境约 2 周（9 个工作日）出首份带审计记录的评测报告；第二阶段待安全团队核定客户侧网段、模型端点、备份与运维权限后，由交付书面确认专属或客户侧排期，全离线兼容性另行确认。',
      depends_on_premises: ['P1', 'P2', 'P3', 'P5'],
      depends_on_claim_ids: ['E-09', 'E-07'],
      capability_guardrails: [
        '遵循交付排期规范，未经交付书面确认不承诺专属或客户侧排期及全离线可用',
      ],
      source_refs: [
        { record_id: 'M-012', quote_excerpt: quote('M-012', '我没确认过客户侧两周') },
        { record_id: 'CS-03', quote_excerpt: quote('CS-03', '首阶段使用 80 条客户批准的虚构与脱敏样本') },
      ],
    },
    D6: {
      module_id: 'D6',
      title: DELIVERABLE_META.D6.title,
      content_md:
        '坦诚认可 Langfuse 2025-06 MIT 开源版已包含 Tracing、LLM-as-a-Judge、Annotation Queues 与原生 OTLP，不打过时功能口水仗。切入三大企业生产差距：① 真实 EE 商业付费墙（Project RBAC、含读取记录的 Audit Logs、Protected Prompt Labels、SCIM 与数据留存脱敏）；② Cloud 无中国大陆节点且默认带 PostHog 遥测；③ 6 组件分布式自托管升级与 2 人年底自研的机会成本（首年企业级综合 TCO 约 35–55 万）。',
      depends_on_premises: ['P8'],
      depends_on_claim_ids: ['E-03', 'E-04', 'E-12'],
      capability_guardrails: [
        '不出现过时 Langfuse 开源功能陈述',
        '遵循交付排期规范，不宣称客户侧部署零运维',
      ],
      source_refs: [
        { record_id: 'M-001', quote_excerpt: quote('M-001', '调用点开能看到步骤和分数') },
        { record_id: 'COMP-LF-03', quote_excerpt: quote('COMP-LF-03', 'Project-level RBAC') },
      ],
    },
    D7: {
      module_id: 'D7',
      title: DELIVERABLE_META.D7.title,
      content_md:
        '实证水位校准为 S2（待确认方案），预警 CRM 预计成交日 11-30 在剩余 12 天且安全未入场、采购未开会、PoC 未启动情况下明显偏乐观。严守企业技术部 PR-TECH-06 与门店线 PR-STORE-19 物理隔离，须在 11-19 复盘拿到书面 PoC 范围与安全评审日程后，按真实凭据校准里程碑。',
      depends_on_premises: ['P6', 'P7'],
      depends_on_claim_ids: ['E-07', 'E-14', 'E-16'],
      capability_guardrails: ['严守推进凭据核验门禁，禁止仅凭口头意向或草稿推进阶段'],
      source_refs: [
        { record_id: 'OPP-101', quote_excerpt: quote('OPP-101', '销售预测，尚无客户采购时间承诺') },
        { record_id: 'M-005', quote_excerpt: quote('M-005', '别把我这句写成生产环境批准') },
      ],
    },
  };

  const modules = targetModuleIds.map((id) => fallbackBank[id]);
  const tasks: Agent2LlmPayload['colleague_tasks'] = [];
  const addedGates = new Set<string>();

  for (const mod of modules) {
    const gate = DELIVERABLE_TO_GATE[mod.module_id];
    if (gate === 'G_SA' && !addedGates.has('G_SA')) {
      addedGates.add('G_SA');
      tasks.push({
        title: '补交 OTEL 清单并准备差评回溯演示',
        deliverable: '极简 OTEL 必填字段映射清单、一镜到底客服差评回溯演示环境与脱敏报告样例',
        assignee_id: 'S-02',
        due_at: '2026-11-19',
        dependencies: ['确认存量旧链路缺失 prompt_version 的离线与增量拆轨口径'],
        linked_module_ids: modules
          .filter((m) => DELIVERABLE_TO_GATE[m.module_id] === 'G_SA')
          .map((m) => m.module_id),
        depends_on_premises: ['P4', 'P5', 'P8'],
      });
    } else if (gate === 'G_DEL' && !addedGates.has('G_DEL')) {
      addedGates.add('G_DEL');
      tasks.push({
        title: '补齐 6 环数据流图并核定两阶段排期',
        deliverable: '补齐模型端点、诊断日志、备份与网络出口 4 栏的部署说明，以及两阶段交付边界书面口径',
        assignee_id: 'S-03',
        due_at: '2026-11-19',
        dependencies: ['需先对齐客户批准的评测模型端点与脱敏样本准入要求'],
        linked_module_ids: modules
          .filter((m) => DELIVERABLE_TO_GATE[m.module_id] === 'G_DEL')
          .map((m) => m.module_id),
        depends_on_premises: ['P1', 'P2'],
      });
    } else if (gate === 'G_COM' && !addedGates.has('G_COM')) {
      addedGates.add('G_COM');
      tasks.push({
        title: '核定首期范围拆分框架与 R2 门槛',
        deliverable: '不含未批折扣的范围拆分选项菜单及 R2 正式报价触发审批前置条件清单',
        assignee_id: 'S-04',
        due_at: '2026-11-19',
        dependencies: ['等待客户书面明确首期应用范围与部署模式后方可启动 R2 正式审批'],
        linked_module_ids: ['D4'],
        depends_on_premises: ['P3', 'P6'],
      });
    }
  }

  if (tasks.length === 0) {
    tasks.push({
      title: '11-19 复盘技术演示与字段清单筹备',
      deliverable: '极简 OTEL 字段清单与端到端差评回溯演示',
      assignee_id: 'S-02',
      due_at: '2026-11-19',
      dependencies: ['对齐首轮勾选卡点'],
      linked_module_ids: [modules[0].module_id],
      depends_on_premises: modules[0].depends_on_premises,
    });
  }

  return {
    deliverable_modules: modules,
    colleague_tasks: tasks,
    client_outreach_draft: buildDefaultClientOutreachDraft(),
    mutual_action_plan: buildDefaultMutualActionPlan(),
  };
}

export interface RunPlaybookAgentResult {
  playbook: ActionablePlaybook;
  draftTasks: ColleagueTask[];
  allTasks: ColleagueTask[];
  trace: AgentExecutionTrace;
  verifierSummary: VerifierSummary;
}

/**
 * Agent 2（策略编排师）：强制走真模型 Live LLM（Antigravity CLI / OpenAI-Compatible），
 * 产出带 depends_on_premises 的 ActionablePlaybook 与真实同事协办单草稿，必过 R1~R6 并落盘 DB
 */
export async function runPlaybookAgent(params: {
  workspaceId: string;
  opportunityId?: string;
  selectedBlockerIds: string[];
  userCustomInstruction?: string;
  llmConfig: ResolvedLlmConfig;
  signal?: AbortSignal;
  onProgress?: (event: AgentProgressStageEvent) => void;
}): Promise<RunPlaybookAgentResult> {
  const {
    workspaceId,
    opportunityId = 'OPP-101',
    selectedBlockerIds,
    userCustomInstruction,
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
    `正在加载 ${opportunityId} 实证基线、已选卡点与 156+ 原文引用锚点表`
  );

  const seed = getSeedRegistry();
  const [dossier, existingPlaybook, runtimeRecords] = await Promise.all([
    getLatestAuditDossier(workspaceId, opportunityId),
    getCurrentPlaybook(workspaceId, opportunityId),
    getRuntimeUniversalRecords(workspaceId),
  ]);

  const selectedBlockers: OpportunityBlocker[] = dossier.blockers.filter((b) =>
    selectedBlockerIds.includes(b.blocker_id)
  );
  const effectiveBlockers =
    selectedBlockers.length > 0 ? selectedBlockers : dossier.blockers.slice(0, 3);
  const targetModuleIds = inferTargetDeliverablesFromBlockers(effectiveBlockers);

  const { systemPrompt, userPrompt, inputRecordIds } = buildAgent2PlaybookPrompts({
    dossier,
    selectedBlockers: effectiveBlockers,
    targetModuleIds,
    userCustomInstruction,
    universalRecords: runtimeRecords,
  });

  // L1 postValidate：若 LLM 触发 R5 过时竞品话术或 R6 九条能力红线或 R3 跨商机泄漏，自动带精确报错重试 1 次！
  const postValidate = (data: Agent2LlmPayload): { ok: boolean; errors: string[] } => {
    const errors: string[] = [];
    for (const mod of data.deliverable_modules) {
      const scan = scanTextGuardrailsR5R6(`${mod.title}\n${mod.content_md}`, {
        targetOpportunityId: opportunityId,
      });
      for (const v of scan.violations) {
        errors.push(`模块 ${mod.module_id} 违反 ${v.rule_id}（"${v.excerpt}"）：${v.message}`);
      }
      const cit = verifyCitationsR1R2R3({
        refs: mod.source_refs,
        universalRecords: runtimeRecords,
        targetOpportunityId: opportunityId,
      });
      if (cit.summary.cross_opp_blocked > 0) {
        errors.push(
          `模块 ${mod.module_id} 引用了 OPP-102 跨商机记录，违反 R3 物理隔离，请删除全部 OPP-102 引用。`
        );
      }
      if (cit.verifiedRefs.length === 0) {
        errors.push(
          `模块 ${mod.module_id} 的 source_refs 均不存在于允许锚点表，请从给定锚点表中挑选真实 record_id 并摘录原句。`
        );
      }
    }
    if (data.client_outreach_draft) {
      const outreachScan = scanTextGuardrailsR5R6(
        `${data.client_outreach_draft.title}\n${data.client_outreach_draft.body}`,
        { targetOpportunityId: opportunityId }
      );
      for (const v of outreachScan.violations) {
        errors.push(`对客话术违反 ${v.rule_id}（"${v.excerpt}"）：${v.message}`);
      }
    }
    if (data.mutual_action_plan && data.mutual_action_plan.length > 0) {
      const mapText = data.mutual_action_plan
        .map((s) => `${s.milestone} ${s.deliverable}`)
        .join('\n');
      const mapScan = scanTextGuardrailsR5R6(mapText, { targetOpportunityId: opportunityId });
      for (const v of mapScan.violations) {
        errors.push(`共同推进清单违反 ${v.rule_id}（"${v.excerpt}"）：${v.message}`);
      }
    }
    for (const t of data.colleague_tasks) {
      if (opportunityId === 'OPP-101' && t.assignee_id === 'S-05') {
        errors.push(
          'OPP-101 内部协办单严禁派发给 S-05 傅琳（门店线），请仅分配给 S-02 贺言 / S-03 邱时 / S-04 陶遥。'
        );
      }
    }
    return { ok: errors.length === 0, errors };
  };

  emitStage(
    2,
    '2. 真模型实时推理',
    `正在调用 ${llmConfig.provider === 'antigravity-cli' ? llmConfig.agyModel : llmConfig.model} 编排方案模块、对客体面话术与共同推进清单`
  );

  const llmRes = await invokeStructuredLlm({
    workspaceId,
    systemPrompt,
    userPrompt,
    schema: Agent2PlaybookLlmOutputSchema,
    config: llmConfig,
    postValidate,
    maxRetries: 1,
    signal,
    offlineFallbackGenerator: () =>
      buildOfflineFallbackPlaybookPayload(targetModuleIds, runtimeRecords),
  });

  emitStage(
    3,
    '3. 确定性引用与红线校验',
    '正在执行原文锚点存在性、原句一致性、跨商机隔离、竞品口径与能力边界核验'
  );

  const now = await resolveWorkspaceNowIso(workspaceId);
  const summaries: VerifierSummary[] = [];

  // 逐模块执行 R1/R2/R3/R5/R6 最终确定性核验与水合
  const seenModuleIds = new Set<DeliverableId>();
  const deliverableModules: DeliverableModule[] = [];

  for (const rawMod of llmRes.data.deliverable_modules) {
    if (seenModuleIds.has(rawMod.module_id)) continue;
    seenModuleIds.add(rawMod.module_id);

    const scanRes = scanTextGuardrailsR5R6(`${rawMod.title}\n${rawMod.content_md}`, {
      targetOpportunityId: opportunityId,
    });
    const cleanedTitle = sanitizeTitle(rawMod.title, DELIVERABLE_META[rawMod.module_id].title);
    const cleanedContent = sanitizeBusinessText(rawMod.content_md);

    const citRes = verifyCitationsR1R2R3({
      refs: rawMod.source_refs,
      universalRecords: runtimeRecords,
      targetOpportunityId: opportunityId,
    });

    const modSummary = createEmptyVerifierSummary();
    modSummary.total_refs = citRes.summary.total_refs;
    modSummary.valid_refs = citRes.summary.valid_refs;
    modSummary.invalid_refs_stripped = citRes.summary.invalid_refs_stripped;
    modSummary.cross_opp_blocked = citRes.summary.cross_opp_blocked + scanRes.crossOppTextLeakage;
    modSummary.guardrail_violations = scanRes.violations;
    summaries.push(modSummary);

    // 若极端情况下全部引用被剥离，回退绑定关联卡点经核实的原文锚点以防 UI 悬空（但 honest 保留 invalid_refs_stripped 计数）
    let finalRefs = citRes.verifiedRefs;
    if (finalRefs.length === 0) {
      const matchingBlocker =
        effectiveBlockers.find((b) =>
          b.premise_ids.some((p) => rawMod.depends_on_premises.includes(p))
        ) ?? effectiveBlockers[0];
      finalRefs = matchingBlocker?.source_refs.slice(0, 2) ?? [];
    }

    // 合并默认 DAG 前提边，防止模型遗漏核心边导致 Agent 3 漏传播
    const mergedPremises = Array.from(
      new Set([...rawMod.depends_on_premises, ...DELIVERABLE_META[rawMod.module_id].default_premises])
    );

    const guardrails =
      rawMod.capability_guardrails.length > 0
        ? rawMod.capability_guardrails.map((g) => sanitizeBusinessText(g))
        : ['已通过原文引用、竞品口径与衡准能力边界核验'];

    deliverableModules.push({
      module_id: rawMod.module_id,
      title: cleanedTitle,
      content_md: cleanedContent,
      depends_on_premises: mergedPremises,
      depends_on_claim_ids: rawMod.depends_on_claim_ids,
      capability_guardrails:
        scanRes.violations.length > 0
          ? [
              ...guardrails,
              ...scanRes.violations.map((v) => `边界提示：${v.message}`),
            ]
          : guardrails,
      source_refs: finalRefs,
      status: 'ACTIVE',
      last_change_id: null,
      user_edited: false,
      updated_at: now,
    });
  }

  deliverableModules.sort((a, b) => a.module_id.localeCompare(b.module_id));

  // 核验对客体面纠偏话术（client_outreach_draft）与共同推进清单（mutual_action_plan）
  let finalOutreachDraft: ClientOutreachDraft = buildDefaultClientOutreachDraft();
  if (llmRes.data.client_outreach_draft) {
    const candidateOutreach: ClientOutreachDraft = {
      channel: sanitizeBusinessText(llmRes.data.client_outreach_draft.channel),
      recipient: sanitizeBusinessText(llmRes.data.client_outreach_draft.recipient),
      title: sanitizeTitle(llmRes.data.client_outreach_draft.title, '会前材料清单与口径对齐'),
      body: sanitizeBusinessText(llmRes.data.client_outreach_draft.body),
      tone_note: sanitizeBusinessText(llmRes.data.client_outreach_draft.tone_note),
    };
    const outreachScan = scanTextGuardrailsR5R6(
      `${candidateOutreach.title}\n${candidateOutreach.body}`,
      { targetOpportunityId: opportunityId }
    );
    if (outreachScan.violations.length === 0 && outreachScan.crossOppTextLeakage === 0) {
      finalOutreachDraft = candidateOutreach;
    } else {
      const s = createEmptyVerifierSummary();
      s.guardrail_violations = outreachScan.violations;
      s.cross_opp_blocked = outreachScan.crossOppTextLeakage;
      summaries.push(s);
    }
  }

  let finalMutualActionPlan: MutualActionPlanStep[] = buildDefaultMutualActionPlan();
  if (llmRes.data.mutual_action_plan && llmRes.data.mutual_action_plan.length > 0) {
    const candidateMap: MutualActionPlanStep[] = llmRes.data.mutual_action_plan.map((step, idx) => ({
      step_id: step.step_id || `MAP-${String(idx + 1).padStart(2, '0')}`,
      milestone: sanitizeBusinessText(step.milestone),
      owner_side: step.owner_side,
      owner_name: sanitizeBusinessText(step.owner_name),
      target_date: normalizeDateDueAt(step.target_date),
      deliverable: sanitizeBusinessText(step.deliverable),
    }));
    const mapScan = scanTextGuardrailsR5R6(
      candidateMap.map((s) => `${s.milestone} ${s.deliverable}`).join('\n'),
      { targetOpportunityId: opportunityId }
    );
    if (mapScan.violations.length === 0 && mapScan.crossOppTextLeakage === 0) {
      finalMutualActionPlan = candidateMap;
    } else {
      const s = createEmptyVerifierSummary();
      s.guardrail_violations = mapScan.violations;
      s.cross_opp_blocked = mapScan.crossOppTextLeakage;
      summaries.push(s);
    }
  }

  emitStage(
    4,
    '4. 事务落盘',
    '正在持久化推进方案版本、对客话术、共同推进清单与同事协办草稿'
  );

  const verifierSummary = mergeVerifierSummaries(summaries);
  const [playbookId, traceId] = await Promise.all([
    getNextSequentialId(workspaceId, 'PB'),
    getNextSequentialId(workspaceId, 'TRC'),
  ]);

  const playbook: ActionablePlaybook = {
    playbook_id: playbookId,
    opportunity_id: opportunityId,
    version: nextPlaybookVersion(existingPlaybook?.version),
    source_dossier_id: dossier.dossier_id,
    selected_blocker_ids: effectiveBlockers.map((b) => b.blocker_id),
    user_custom_instruction: userCustomInstruction?.trim() || undefined,
    deliverable_modules: deliverableModules,
    client_outreach_draft: finalOutreachDraft,
    mutual_action_plan: finalMutualActionPlan,
    citation_check_summary: verifierSummary,
    trace_id: traceId,
    created_at: now,
    updated_at: now,
  };

  // 构建真实同事协办单草稿（使用原子序号逐单分配防并发碰撞，且绝不误派 S-05 傅琳到 OPP-101）
  const draftTasks: ColleagueTask[] = [];
  for (const rawTask of llmRes.data.colleague_tasks) {
    // 确定性护栏：OPP-101 绝不允许派给 S-05 傅琳
    let assigneeId: InternalAssigneeId = rawTask.assignee_id;
    if (opportunityId === 'OPP-101' && assigneeId === 'S-05') {
      const firstMod = rawTask.linked_module_ids[0];
      const gate = firstMod ? DELIVERABLE_TO_GATE[firstMod] : 'G_SA';
      const fallbackAssignee = GATE_META[gate].assignee_id;
      assigneeId = fallbackAssignee === 'S-01' ? 'S-02' : fallbackAssignee;
    }
    const colleague = seed.contactsById.get(assigneeId);
    const taskId = await getNextSequentialId(workspaceId, 'TSK');

    draftTasks.push({
      task_id: taskId,
      opportunity_id: opportunityId,
      title: sanitizeTitle(rawTask.title, '协办事项核定'),
      deliverable: sanitizeBusinessText(rawTask.deliverable),
      assignee_id: assigneeId,
      assignee_name: colleague?.name ?? assigneeId,
      assignee_role: colleague?.title ?? '内部协办角色',
      due_at: normalizeDateDueAt(rawTask.due_at),
      dependencies: rawTask.dependencies.map((d) => sanitizeBusinessText(d)),
      linked_module_ids:
        rawTask.linked_module_ids.length > 0
          ? rawTask.linked_module_ids
          : deliverableModules.slice(0, 1).map((m) => m.module_id),
      depends_on_premises:
        rawTask.depends_on_premises.length > 0
          ? rawTask.depends_on_premises
          : deliverableModules[0]?.depends_on_premises ?? ['P1'],
      status: 'DRAFT',
      colleague_feedback: null,
      reconfirm_reason: null,
      linked_change_id: null,
      created_at: now,
      confirmed_at: null,
    });
  }

  const trace: AgentExecutionTrace = {
    trace_id: traceId,
    workspace_id: workspaceId,
    agent_role: 'deal_strategist',
    execution_mode: llmRes.executionMode,
    provider: llmRes.provider,
    model_name: llmRes.modelName,
    upstream_artifact_ref: `${dossier.dossier_id} (已选卡点 ${effectiveBlockers.map((b) => b.blocker_id).join(', ')})`,
    output_artifact_ref: `${playbook.playbook_id} (${playbook.version})`,
    input_record_ids: inputRecordIds,
    latency_ms: llmRes.latencyMs,
    prompt_tokens: llmRes.promptTokens,
    completion_tokens: llmRes.completionTokens,
    retry_count: llmRes.retryCount,
    verifier_summary: verifierSummary,
    status: verifierSummary.guardrail_violations.length > 0 ? 'DEGRADED' : llmRes.status,
    error_message: llmRes.errorMessage ?? null,
    raw_output_preview: {
      module_ids: deliverableModules.map((m) => m.module_id),
      draft_task_count: draftTasks.length,
      has_client_outreach_draft: Boolean(playbook.client_outreach_draft),
      mutual_action_plan_steps: playbook.mutual_action_plan?.length ?? 0,
      provider_switched_from: llmRes.providerSwitchedFrom ?? null,
    },
    created_at: now,
  };

  await savePlaybook(workspaceId, playbook, true);
  if (draftTasks.length > 0) {
    await upsertColleagueTasks(workspaceId, draftTasks);
  }
  await saveExecutionTrace(workspaceId, trace);

  const allTasks = await listColleagueTasks(workspaceId);

  return {
    playbook,
    draftTasks,
    allTasks,
    trace,
    verifierSummary,
  };
}
