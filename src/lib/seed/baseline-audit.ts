import type {
  AgentExecutionTrace,
  AuditDossier,
  CompetitorComparisonCard,
  EvidenceClaim,
  HengzhunCapabilitiesExtension,
  OpportunityBlocker,
  OpportunityPortfolioSummary,
  QuickAuditPoint,
  RawSeedAccount,
  RawSeedData,
  RawSeedOpportunity,
  RiskFilterCategory,
  SourceCitationRef,
  StakeholderCoverageItem,
  TruthStage,
  UniversalRecordItem,
  VerifiedCompetitorExtension,
} from '../types';

function makeCitation(
  universalIndex: Map<string, UniversalRecordItem>,
  recordId: string,
  quoteExcerpt: string
): SourceCitationRef {
  const item = universalIndex.get(recordId);
  if (!item) {
    throw new Error(`[baseline-audit] Missing record_id in UniversalRecordIndex: ${recordId}`);
  }
  const normalizedRaw = item.raw_text.replace(/\s+/g, '');
  const normalizedQuote = quoteExcerpt.replace(/\s+/g, '');
  if (!normalizedRaw.includes(normalizedQuote)) {
    throw new Error(
      `[baseline-audit] Quote excerpt mismatch for ${recordId}: "${quoteExcerpt}" not found in "${item.raw_text.slice(0, 120)}..."`
    );
  }
  return {
    record_id: item.record_id,
    source_kind: item.kind,
    opportunity_id: item.opportunity_id,
    speaker_id: item.speaker_id,
    timestamp: item.timestamp,
    quote_excerpt: quoteExcerpt,
    verified_by_harness: true,
  };
}

function calcDaysBetween(snapshotIso: string, targetDateYmd: string): number {
  const snapDate = new Date(snapshotIso.slice(0, 10) + 'T00:00:00+08:00');
  const targetDate = new Date(targetDateYmd + 'T00:00:00+08:00');
  return Math.round((targetDate.getTime() - snapDate.getTime()) / (1000 * 60 * 60 * 24));
}

interface OppTriageConfig {
  truth_stage: TruthStage;
  is_stage_inflated: boolean;
  next_step_label: string;
  next_step_date: string | null;
  risk_categories: RiskFilterCategory[];
  risk_tags: string[];
  competitors: string[];
  buildQuickPoints: (index: Map<string, UniversalRecordItem>) => QuickAuditPoint[];
}

const OPP_TRIAGE_CONFIGS: Record<string, OppTriageConfig> = {
  'OPP-101': {
    truth_stage: 'S2',
    is_stage_inflated: true,
    next_step_label: '11-19 复盘三件套',
    next_step_date: '2026-11-19',
    risk_categories: [
      'CLAIM_CONFLICT',
      'CROSS_DEAL',
      'SECURITY_GOVERNANCE',
      'STAKEHOLDER_GAP',
      'COMPETITOR_PRESSURE',
    ],
    risk_tags: ['双单防串线', '2 周与不出境纠偏', '安全未入场', '拖欠字段清单 12 天', 'Langfuse 与 2 人自研'],
    competitors: ['Langfuse', '内部 2 人自研脚本'],
    buildQuickPoints: (idx) => [
      {
        label: '越权承诺被内部驳回（滞后 6 天未纠偏）',
        severity: 'HIGH',
        evidence_grade: 'L4',
        detail: '销售在外部群声称“数据放境内就不会出境、两周应该就能用”，当日被交付邱时与售前贺言否决，部署说明初版 4 栏至今空白。',
        source_refs: [
          makeCitation(idx, 'M-006', '数据放境内就不会出境，两周应该就能用'),
          makeCitation(idx, 'M-012', '我没确认过客户侧两周。两周是拿到获批样本、标准托管环境可用时的试用窗口估算'),
        ],
      },
      {
        label: 'PoC 120 条样本草稿遭否认，拖欠 OTEL 清单 12 天',
        severity: 'HIGH',
        evidence_grade: 'L4',
        detail: '周启屿明确否认承诺 120 条样本，且披露旧流程未保证每条带提示词版本；11-06 承诺的字段清单至今无发出记录。',
        source_refs: [
          makeCitation(idx, 'M-009', '先别把 120 条写成我承诺给'),
          makeCitation(idx, 'MTG-001-S03', '旧流程里哪个版本用了什么提示词，没有保证每条都带。先给我字段清单'),
        ],
      },
      {
        label: '30–35 万系二手未过会转述，商务锁死 R2',
        severity: 'MEDIUM',
        evidence_grade: 'L2',
        detail: '采购顾苒从未与衡准正式开会，30–35 万仅经沈澄转述；陶遥明确范围确认前不发 R2 正式报价。',
        source_refs: [
          makeCitation(idx, 'F-008', '顾苒通过沈澄转述，平台组当前采购测算约 30–35 万元，尚未正式批预算'),
          makeCitation(idx, 'M-014', '35 万我只能记录成对方测算上沿，没人答应按这个价成交。范围确定前我不会发 R2'),
        ],
      },
    ],
  },
  'OPP-102': {
    truth_stage: 'S2',
    is_stage_inflated: false,
    next_step_label: '12 月上旬区域预算会',
    next_step_date: null,
    risk_categories: ['CROSS_DEAL', 'STAKEHOLDER_GAP'],
    risk_tags: ['双单防串线', '客户主责与商机负责人分离', '缺验收代表与账号', '仅限华东 12 店托管'],
    competitors: [],
    buildQuickPoints: (idx) => [
      {
        label: '与总部商机同属远岚零售科技，严防混群串线',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '门店试点走独立采购号 PR-STORE-19（16.8 万托管），由傅琳负责，与企业技术部 PR-TECH-06 分别审批。',
        source_refs: [
          makeCitation(idx, 'M-017', '顾苒说 12 月上旬区域预算会，讲的是华东门店这笔。平台组是另一个采购编号'),
          makeCitation(idx, 'M-018', '门店试点走 PR-STORE-19，16.8 万我只登记为供应商原报，区域预算会还不算审批结果'),
        ],
      },
      {
        label: '60 条门店题仅作初步演示，缺签字验收代表与账号名单',
        severity: 'MEDIUM',
        evidence_grade: 'L1',
        detail: '许行未保证 60 条即正式验收集，且尚未指定签字验收代表与门店账号名单。',
        source_refs: [
          makeCitation(idx, 'M-019', '正式验收谁来签我还要问区域，不保证这 60 条就是正式验收集'),
          makeCitation(idx, 'M-020', '我在等门店账号名单和验收代表'),
        ],
      },
    ],
  },
  'OPP-103': {
    truth_stage: 'S2',
    is_stage_inflated: false,
    next_step_label: '补齐安全架构图待复审',
    next_step_date: null,
    risk_categories: ['SECURITY_GOVERNANCE'],
    risk_tags: ['架构图漏模型端点与备份', '未批真实样本', '42 万未正式报价'],
    competitors: [],
    buildQuickPoints: (idx) => [
      {
        label: '安全架构图缺漏关键数据路径，评审日期未定',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '安全架构师温泊指出上版图仅画主应用和样本库，要求逐行补齐评审模型端点、备份与运维可见性。',
        source_refs: [
          makeCitation(idx, 'M-021', '模型在哪里跑、备份去哪、运维能不能看到输入，三项各一行给我'),
          makeCitation(idx, 'MTG-003-S02', '请把评审模型、日志备份及运维入口都标上，我才知道安全组要看什么'),
        ],
      },
      {
        label: '仅允合成样本演示，未批准真实生产数据',
        severity: 'MEDIUM',
        evidence_grade: 'L1',
        detail: '业务负责人岑易明确合成样本演示不代表允许导入真实记录。',
        source_refs: [
          makeCitation(idx, 'MTG-003-S01', '可以用合成样本演示，不代表允许导入真实记录'),
        ],
      },
    ],
  },
  'OPP-104': {
    truth_stage: 'S2',
    is_stage_inflated: true,
    next_step_label: '补齐 26 条残缺样本',
    next_step_date: null,
    risk_categories: ['COMPETITOR_PRESSURE'],
    risk_tags: ['80 条中 26 条缺入参', '正式通过标准未定', '防数据不足误判失败', '对比内部脚本'],
    competitors: ['内部脚本修补'],
    buildQuickPoints: (idx) => [
      {
        label: 'CRM 标“PoC 进行中”虚高：26/80 样本缺关键字段且通过标准未定',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '80 条样本中有 26 条（32.5%）缺工具入参或预期服务，需单列“数据不足”并与“模型失败”隔离。',
        source_refs: [
          makeCitation(idx, 'M-023', '工具名字有时能采到，入参不都有，别到时把这些判成模型失败'),
          makeCitation(idx, 'MTG-004-S03', '把缺字段的样本单独列出来。正式通过条件请你们确认后再定'),
        ],
      },
      {
        label: '客户正在对比修补内部脚本的代价，需验证沿用现有链路 ID',
        severity: 'MEDIUM',
        evidence_grade: 'L2',
        detail: '需先验证接入衡准后能否沿用现有 OTEL 链路 ID，再正式确定 PoC 通过标准与定价。',
        source_refs: [
          makeCitation(idx, 'F-016', '已收到 80 条；其中 26 条缺工具入参或预期服务'),
        ],
      },
    ],
  },
  'OPP-105': {
    truth_stage: 'S1',
    is_stage_inflated: false,
    next_step_label: '补齐数学评分与验收人',
    next_step_date: null,
    risk_categories: ['STAKEHOLDER_GAP'],
    risk_tags: ['多学科拒用单 Judge', '草稿仅覆盖语文', '教研验收人未定'],
    competitors: ['散落仓库与人工审批'],
    buildQuickPoints: (idx) => [
      {
        label: '教研拒绝单一 Judge，我方草稿仅覆盖语文点评',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '数学曾改共享提示词误伤语文，教研要求语文、数学独立评分标准且保留教师改判理由。',
        source_refs: [
          makeCitation(idx, 'M-025', '别拿同一个 judge 一路打下去，我需要看两组标准能不能独立维护'),
          makeCitation(idx, 'A-105-01', '目前示例只涵盖语文点评'),
        ],
      },
      {
        label: '正式验收人尚未确认，仍处早期 S1 阶段',
        severity: 'MEDIUM',
        evidence_grade: 'L1',
        detail: '章妍尚未确认是否作为正式验收人，需回教研会讨论确定。',
        source_refs: [
          makeCitation(idx, 'MTG-005-S02', '谁是验收人我得回教研会上讨论'),
        ],
      },
    ],
  },
  'OPP-106': {
    truth_stage: 'S2',
    is_stage_inflated: false,
    next_step_label: '拆清模型与集群成本账单',
    next_step_date: null,
    risk_categories: ['CLAIM_CONFLICT'],
    risk_tags: ['月账单误算模型费', '换模型防高风险退化', '31 万售前预估未报价'],
    competitors: ['自有服务监控与月度账单'],
    buildQuickPoints: (idx) => [
      {
        label: '初稿将整个服务月账单误写成“模型成本”遭客户纠偏',
        severity: 'HIGH',
        evidence_grade: 'L4',
        detail: '客户要求严格拆分模型 token 费用、检索集群资源费与人工复核工时，避免口径失实。',
        source_refs: [
          makeCitation(idx, 'F-020', '我方初稿将服务月账单直接写成“模型成本”'),
          makeCitation(idx, 'M-027', '你们说的每千次调用成本，是只算模型 token，还是也算我们那套检索集群？'),
        ],
      },
    ],
  },
  'OPP-107': {
    truth_stage: 'S2',
    is_stage_inflated: true,
    next_step_label: '撤回免费交付并重报价',
    next_step_date: null,
    risk_categories: ['CLAIM_CONFLICT', 'COMPETITOR_PRESSURE'],
    risk_tags: ['邮件越权免费交付', '28–32 万预算差', 'Langfuse 与开源自研', '39.8 万遭采购拒审'],
    competitors: ['Langfuse', '开源组件与 1 人自研报表'],
    buildQuickPoints: (idx) => [
      {
        label: '对外口径冲突：报价含实施但销售邮件误写“免费交付”',
        severity: 'HIGH',
        evidence_grade: 'L4',
        detail: '采购明确拒绝按两套矛盾口径审批 39.8 万报价，要求拆分软件、实施、培训并经商务审批。',
        source_refs: [
          makeCitation(idx, 'M-029', '邮件说免费交付，报价单里又有实施服务，我不能按两种说法一起审'),
          makeCitation(idx, 'MTG-007-S03', '折扣和免费范围都还没批，今天不改正式报价'),
        ],
      },
      {
        label: '同时面临 Langfuse 与开源自研竞争，关注跨租户隔离',
        severity: 'MEDIUM',
        evidence_grade: 'L1',
        detail: '产品看好 Langfuse 统一追踪评测，研发主张开源加自研；核心胜负手是跨租户隔离与维护责任。',
        source_refs: [
          makeCitation(idx, 'MTG-007-S02', '研发还在看能不能用已有开源组件加自研报表。我们得先对齐租户隔离和维护责任'),
          makeCitation(idx, 'F-021', '产品认为 Langfuse 能帮助统一追踪和评测'),
        ],
      },
    ],
  },
  'OPP-108': {
    truth_stage: 'S1',
    is_stage_inflated: false,
    next_step_label: '约见总监重排复会',
    next_step_date: null,
    risk_categories: ['STAKEHOLDER_GAP'],
    risk_tags: ['客户换人交接断层', '运营总监在群零互动', '复会取消待一页摘要'],
    competitors: ['内部亮灯仪表盘与人工抽查'],
    buildQuickPoints: (idx) => [
      {
        label: '推动人换岗交接断层，决策人易之舟零触达且复会取消',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '运营总监易之舟虽在外部群名单内但零发言且未见过衡准；新接手人易南絮无权决定跨境与活动退款范围。',
        source_refs: [
          makeCitation(idx, 'M-031', '易总还没看过这套东西，也没答应把退款场景放进本期'),
          makeCitation(idx, 'F-024', '原下周会已取消，请我方先给一页摘要和量化依据供她向上汇报'),
        ],
      },
    ],
  },
  'OPP-109': {
    truth_stage: 'S2',
    is_stage_inflated: false,
    next_step_label: '双账号权限隔离实测',
    next_step_date: null,
    risk_categories: ['SECURITY_GOVERNANCE', 'COMPETITOR_PRESSURE'],
    risk_tags: ['管理员截图引发隔离误解', '待核 SCIM 离职撤权', '可观测平台与插件'],
    competitors: ['现有可观测平台与插件'],
    buildQuickPoints: (idx) => [
      {
        label: '外发组织管理员截图引发跨项目可见误解，需双账号现场实测',
        severity: 'HIGH',
        evidence_grade: 'L1',
        detail: '客户企业架构师质疑截图把所有项目放在一页，要求切换普通成员与管理员实测并核定离职身份同步撤权时效。',
        source_refs: [
          makeCitation(idx, 'M-033', '截图里所有项目都在一页。我们需要知道项目成员看到什么、管理员看到什么、员工离职后何时收回'),
          makeCitation(idx, 'MTG-009-S01', '我们要证明每个客户项目的普通成员只能查看自己项目，最好用两边账号现场切一次'),
        ],
      },
    ],
  },
  'OPP-110': {
    truth_stage: 'S1',
    is_stage_inflated: false,
    next_step_label: '确认虚构制度样本与评分人',
    next_step_date: null,
    risk_categories: ['CLAIM_CONFLICT', 'SECURITY_GOVERNANCE', 'STAKEHOLDER_GAP'],
    risk_tags: ['未批历史问答越界', '仅允虚构制度', '缺参考答案提供人'],
    competitors: ['现有文档知识库与表格评测'],
    buildQuickPoints: (idx) => [
      {
        label: '数据合规越界：草稿擅写“带员工标识的历史问答”遭数据治理否决',
        severity: 'HIGH',
        evidence_grade: 'L4',
        detail: '数据治理主管明确禁止真实历史问答外发，首轮仅允许双方认可的虚构员工制度，且缺参考答案提供人。',
        source_refs: [
          makeCitation(idx, 'M-035', '这批真实历史问答还不准外发；联系人字段、原话和打分记录要各自确认。演示先使用我们双方都认可的虚构制度'),
          makeCitation(idx, 'F-028', '我方材料把“带员工标识的历史问答”写作首批样本；数据治理表示尚未批准使用'),
        ],
      },
    ],
  },
};

export function buildPortfolioSummaries(params: {
  raw: RawSeedData;
  accountsById: Map<string, RawSeedAccount>;
  contactsNameById: Map<string, string>;
  universalIndex: Map<string, UniversalRecordItem>;
  stakeholderCoverageByOpp: Map<string, StakeholderCoverageItem[]>;
}): OpportunityPortfolioSummary[] {
  const { raw, accountsById, contactsNameById, universalIndex, stakeholderCoverageByOpp } = params;

  const oppsByAccount = new Map<string, RawSeedOpportunity[]>();
  for (const opp of raw.opportunities) {
    const list = oppsByAccount.get(opp.account_id) ?? [];
    list.push(opp);
    oppsByAccount.set(opp.account_id, list);
  }

  return raw.opportunities.map((opp) => {
    const account = accountsById.get(opp.account_id)!;
    const siblingOpps = (oppsByAccount.get(opp.account_id) ?? [])
      .filter((o) => o.opportunity_id !== opp.opportunity_id)
      .map((o) => o.opportunity_id);

    const cfg = OPP_TRIAGE_CONFIGS[opp.opportunity_id];
    const hasFormalQuote = Boolean(opp.amount_reference_id);
    const quoteArtifact = opp.amount_reference_id
      ? raw.artifacts.find((a) => a.artifact_id === opp.amount_reference_id)
      : undefined;
    const quoteAccepted = Boolean(
      quoteArtifact &&
        (quoteArtifact.status.includes('已接受') || quoteArtifact.status.includes('已批准'))
    );
    const hasClientCloseCommitment =
      !opp.expected_close_date_source.includes('尚无') &&
      !opp.expected_close_date_source.includes('销售填写') &&
      !opp.expected_close_date_source.includes('预测') &&
      !opp.expected_close_date_source.includes('取决于') &&
      !opp.expected_close_date_source.includes('待') &&
      !opp.expected_close_date_source.includes('尚未') &&
      !opp.expected_close_date_source.includes('依赖') &&
      !opp.expected_close_date_source.includes('需') &&
      !opp.expected_close_date_source.includes('未确认');

    const daysToClose = calcDaysBetween(raw.snapshot_at, opp.expected_close_date);
    const inflationFlags: string[] = [];
    if (!hasFormalQuote) inflationFlags.push('无正式报价单（内部估算或测算）');
    else if (!quoteAccepted) inflationFlags.push('正式报价初稿尚未获客户接受');
    if (!hasClientCloseCommitment) inflationFlags.push('无客户正式采购时间承诺');
    if (cfg?.is_stage_inflated) inflationFlags.push(`CRM 阶段「${opp.stage}」高于实证水位 ${cfg.truth_stage}`);
    if (opp.owner_contact_id !== account.account_owner_contact_id) {
      inflationFlags.push('客户主责与商机负责人分离（跨线协同）');
    }

    const oppArtifacts = raw.artifacts.filter((a) => a.opportunity_id === opp.opportunity_id);
    const oppFollowups = raw.sales_followups.filter((f) => f.opportunity_id === opp.opportunity_id);
    const oppMessages = raw.feishu_messages.filter((m) => m.opportunity_id === opp.opportunity_id);
    const oppMeetings = raw.feishu_meetings.filter((m) => m.opportunity_id === opp.opportunity_id);
    const coverage = stakeholderCoverageByOpp.get(opp.opportunity_id) ?? [];

    const ownerName = contactsNameById.get(opp.owner_contact_id) ?? opp.owner_contact_id;
    const accountOwnerName =
      contactsNameById.get(account.account_owner_contact_id) ?? account.account_owner_contact_id;

    const searchParts = [
      opp.opportunity_id,
      opp.account_id,
      account.name,
      account.industry,
      opp.name,
      opp.business_unit,
      opp.po_request_id,
      opp.amount_reference_id ?? '',
      ownerName,
      accountOwnerName,
      opp.stage,
      opp.description,
      opp.crm_latest_note,
      cfg?.next_step_label ?? '',
      ...(cfg?.risk_tags ?? []),
      ...(cfg?.competitors ?? []),
      ...coverage.map((c) => `${c.contact_id} ${c.name} ${c.title}`),
      ...oppFollowups.map((f) => f.note),
      ...oppMessages.map((m) => m.text),
    ];

    return {
      opportunity_id: opp.opportunity_id,
      account_id: opp.account_id,
      account_name: account.name,
      industry: account.industry,
      name: opp.name,
      business_unit: opp.business_unit,
      po_request_id: opp.po_request_id,
      owner_contact_id: opp.owner_contact_id,
      owner_name: ownerName,
      account_owner_contact_id: account.account_owner_contact_id,
      account_owner_name: accountOwnerName,
      owner_mismatch_with_account: opp.owner_contact_id !== account.account_owner_contact_id,
      crm_stage: opp.stage,
      truth_stage: cfg?.truth_stage ?? 'S2',
      is_stage_inflated: cfg?.is_stage_inflated ?? false,
      is_crm_inflated: cfg?.is_stage_inflated ?? false,
      amount_cny: opp.amount_cny,
      amount_basis: opp.amount_basis,
      amount_reference_id: opp.amount_reference_id ?? null,
      has_formal_quote: hasFormalQuote,
      quote_accepted: quoteAccepted,
      expected_close_date: opp.expected_close_date,
      expected_close_date_source: opp.expected_close_date_source,
      days_to_expected_close: daysToClose,
      has_client_close_commitment: hasClientCloseCommitment,
      crm_inflation_flags: inflationFlags,
      risk_categories: cfg?.risk_categories ?? [],
      risk_tags: cfg?.risk_tags ?? [],
      competitors: cfg?.competitors ?? [],
      is_cross_deal_account: siblingOpps.length > 0,
      sibling_opp_ids: siblingOpps,
      stakeholder_coverage: coverage,
      counts: {
        artifacts: oppArtifacts.length,
        followups: oppFollowups.length,
        messages: oppMessages.length,
        meetings: oppMeetings.length,
      },
      description: opp.description,
      crm_latest_note: opp.crm_latest_note,
      next_step_label: cfg?.next_step_label ?? '待确认下一步触点',
      next_step_date: cfg?.next_step_date ?? null,
      quick_audit_points: cfg ? cfg.buildQuickPoints(universalIndex) : [],
      searchable_text: searchParts.join(' ').toLowerCase(),
    };
  });
}

export function buildOpp101BaselineDossier(params: {
  snapshotAt: string;
  universalIndex: Map<string, UniversalRecordItem>;
  competitorExt: VerifiedCompetitorExtension;
  capabilitiesExt: HengzhunCapabilitiesExtension;
}): { dossier: AuditDossier; trace: AgentExecutionTrace } {
  const { snapshotAt, universalIndex, competitorExt } = params;
  const cite = (id: string, quote: string) => makeCitation(universalIndex, id, quote);

  const claims: EvidenceClaim[] = [
    {
      claim_id: 'E-01',
      premise_id: 'P4',
      statement: '客户已有基于 OpenTelemetry 的自研链路采集，明确不想为了 PoC 全重接现有 OTEL。',
      evidence_grade: 'L1',
      action_constraint: '技术接入硬约束：PoC 优先走 OTEL 增量兼容/旁路导入，禁止要求客户推翻存量埋点。',
      source_refs: [
        cite('ACC-001', '部分 AI 应用已接入基于 OpenTelemetry 的自研链路采集'),
        cite('M-001', '我们不是从零做观测'),
        cite('M-004', '现有 OTEL 我们不想为了 PoC 全重接'),
      ],
      detected_at: '2026-11-09T11:25:00+08:00',
    },
    {
      claim_id: 'E-02',
      premise_id: 'P4',
      statement: '客户旧流程的 OTEL 导出仅有输入输出和少量步骤字段，未保证每条都带提示词版本（prompt_version）。',
      evidence_grade: 'L1',
      action_constraint: '隐形技术雷区：依据采集边界规范“以实际采集为准”，严禁承诺自动补齐历史缺失的提示词版本；须先交字段清单并区分存量离线回放与新增联调。',
      source_refs: [
        cite('MTG-001-S03', '旧流程里哪个版本用了什么提示词，没有保证每条都带。先给我字段清单'),
        cite('M-009', '我们已有的导出只有输入输出和少量步骤字段'),
      ],
      detected_at: '2026-11-06T15:35:00+08:00',
    },
    {
      claim_id: 'E-03',
      premise_id: 'P8',
      statement: '周启屿已用合成多轮客服链路试用 Langfuse，界面可点开步骤和分数；仅用合成数据跑过、未走安全评估（后半句为 CRM 纪要转述）。',
      evidence_grade: 'L1',
      action_constraint: '防打脸护栏：严禁贬低 Langfuse 开源版看不到步骤分数或误称其无模型评审与标注队列（2025-06 已入 MIT）；聚焦其 EE 审计、项目 RBAC、SCIM 付费墙、无中国节点与 6 组件自托管运维成本。',
      source_refs: [
        cite('M-001', '昨天把一段合成的多轮客服链路接到 Langfuse，调用点开能看到步骤和分数。我主要想比较后面做回归、拉专家标注、以及自托管要多少人维护'),
        cite('F-001', '只用合成数据跑过，未走安全评估'),
      ],
      detected_at: '2026-11-03T09:48:00+08:00',
    },
    {
      claim_id: 'E-04',
      premise_id: 'P8',
      statement: '周启屿保留 3 个选项（继续试 Langfuse、已有链路加脚本自研或衡准）；CRM 纪要记录“内部预计 2 名工程师可做首版但挤占年底平台项目”。',
      evidence_grade: 'L2',
      relay_chain: ['周启屿', '贺言（CRM 纪要转述）'],
      action_constraint: '“2 名工程师与挤占年底项目”出自 CRM 纪要转述，沟通中应聚焦“替研发省掉长期维护责任”，不可错称为群内书面承诺。',
      source_refs: [
        cite('M-004', '我也可以让同事写一版自研，把日志、Python 评分和现有看板接上。先看你们能替我们少维护哪些东西'),
        cite('F-004', '内部预计两名工程师可做第一版，但会挤占年底平台项目'),
      ],
      detected_at: '2026-11-09T11:00:00+08:00',
    },
    {
      claim_id: 'E-05',
      premise_id: 'P4',
      statement: '沈澄明确要求 11-19 复盘带三样东西：一条带点踩的可追溯全链路演示（原话→调用链→版本→回归）、脱敏报告样例、报价拆分方案。',
      evidence_grade: 'L1',
      action_constraint: '11-19 复盘核心必带项：首轮平台演示初版仅看两列离线分数导致失焦，本轮须一镜到底演示完整差评回溯闭环。',
      source_refs: [
        cite('MTG-001-S01', '我想拿一条线上点踩为例，看原话、调用链、当时版本和改完后的回归结果'),
        cite('M-003', '能否下次用一条带点踩的真实流程示意，从原话、哪次调用一直点到回归结果？'),
        cite('M-011', '明天见面先带一条可追溯演示、脱敏报告样例、报价拆分方案'),
      ],
      detected_at: '2026-11-18T17:10:00+08:00',
    },
    {
      claim_id: 'E-06',
      premise_id: 'P2',
      statement: '沈澄希望评审会报告展示“哪次跑的、哪版标准、谁改过分”，但明确具体审计字段需等安全团队入场再确认。',
      evidence_grade: 'L1',
      action_constraint: '脱敏报告样例须覆盖 3 项要素，但不可宣称审计字段已最终定稿，需借此拉信息安全负责人唐问溪入场。',
      source_refs: [
        cite('M-010', '评审会上希望展示“哪次跑的、哪版标准、谁改过分”。具体审计字段我得等安全团队参加再确认'),
      ],
      detected_at: '2026-11-16T12:01:00+08:00',
    },
    {
      claim_id: 'E-07',
      premise_id: 'P7',
      statement: '郁宁明确划定红线：“先让沈澄收一版方案，我可以帮约安全，但别把我这句写成生产环境批准。采购也要自己审。”且 11-19 出席未定。',
      evidence_grade: 'L1',
      action_constraint: '防过度乐观边界：郁宁仅授权“方案比选”，绝非生产批准或安全放行；且 11-19 郁宁能否到会尚未确认。',
      source_refs: [
        cite('M-005', '先让沈澄收一版方案。我可以帮约安全，但别把我这句写成生产环境批准。采购也要自己审'),
        cite('M-011', '郁总能不能出席我还没收到确认'),
      ],
      detected_at: '2026-11-11T17:01:00+08:00',
    },
    {
      claim_id: 'E-08',
      premise_id: 'P2',
      statement: '林乔 11-12 在外部群称“数据放境内就不会出境”，但部署说明初版缺失模型端点、诊断日志、备份与网络出口 4 栏，遭周启屿追问与贺言否决，滞后 6 天待纠偏。',
      evidence_grade: 'L4',
      conflict_with_ids: ['M-006', 'A-101-02', 'M-007', 'M-013', 'M-016', 'F-011'],
      action_constraint: '11-19 会前需第一时间止血纠偏。依据数据边界规范，数据不出境须覆盖采集、存储、模型调用、日志、备份、运维诊断全 6 环，并补齐部署说明初版。',
      source_refs: [
        cite('M-006', '数据放境内就不会出境'),
        cite('A-101-02', '标注可在约定区域存储；模型端点、诊断日志、备份位置、网络出口栏未填写'),
        cite('M-013', '模型端点和诊断日志没画在图里，按当前材料没法回答客户数据会不会跨边界'),
        cite('M-016', '我之前在群里把“存储在境内”讲成了“数据不出去”'),
      ],
      detected_at: '2026-11-12T11:36:00+08:00',
    },
    {
      claim_id: 'E-09',
      premise_id: 'P1',
      statement: '林乔 11-12 在外部群称“两周应该就能用”，当日即遭周启屿质疑并被交付邱时否决（仅限获批样本与标准托管试用窗口，客户侧完全未启动确认）。',
      evidence_grade: 'L4',
      conflict_with_ids: ['M-006', 'F-006', 'M-007', 'M-012', 'M-016', 'F-011'],
      action_constraint: '严禁承诺客户侧 2 周可用。须拆分为两阶段：第一阶段（获批脱敏或虚构样本配合标准托管约 2 周出报告）与第二阶段（客户侧基础设施与模型端点确认后由交付书面排期）。',
      source_refs: [
        cite('M-006', '两周应该就能用，我让交付同事随后补充'),
        cite('M-007', '“两周能用”是给我一份样本报告，还是我们能跑自己环境？'),
        cite('M-012', '我没确认过客户侧两周。两周是拿到获批样本、标准托管环境可用时的试用窗口估算。客户侧的网段、模型端点、备份和运维权限都没拿到'),
      ],
      detected_at: '2026-11-12T11:18:00+08:00',
    },
    {
      claim_id: 'E-10',
      premise_id: 'P6',
      statement: '平台组采购测算约 30–35 万元（未过会）并询问能否拆分两套应用与专属环境；实为顾苒经沈澄二手转述（CRM 跟进记录误将未参会的顾苒列入参会人），商务陶遥已锁死未定范围前不发 R2。',
      evidence_grade: 'L2',
      original_llm_grade: 'L1',
      downgraded_by_verifier: true,
      downgrade_note: '口径校准：该条 CRM 跟进记录误将未参会的采购负责人顾苒列入参会人，正文实为“顾苒通过沈澄转述，尚未正式批预算”，已自动校准为二手转述级证据。',
      relay_chain: ['顾苒（未正式参会）', '沈澄（转述）', '林乔（CRM 录入）'],
      action_constraint: '严禁将 30–35 万当作已批预算或擅自答应 35 万成交。先对齐首期范围拆分菜单，再提交陶遥审批 R2 正式报价。',
      source_refs: [
        cite('F-008', '顾苒通过沈澄转述，平台组当前采购测算约 30–35 万元，尚未正式批预算'),
        cite('M-008', '采购让我问下，48.6 万是首年全套吗？我们这边做的测算在 30–35 万，没过会。两套应用和专属环境能不能拆开聊？'),
        cite('M-014', '35 万我只能记录成对方测算上沿，没人答应按这个价成交。范围确定前我不会发 R2'),
      ],
      detected_at: '2026-11-13T16:15:00+08:00',
    },
    {
      claim_id: 'E-11',
      premise_id: 'P6',
      statement: '首版全量初报价 486,000 元（订阅 36 万、首次部署交付 12.6 万，含两套应用与专属环境）已外发，但客户未接受。',
      evidence_grade: 'L3',
      action_constraint: 'CRM 金额 48.6 万系未获接受的单方报价，不可视为已锁定合同额。',
      source_refs: [
        cite('Q-101-R1', '首年 486000 元，含年度订阅 360000 元、首次部署与交付 126000 元；覆盖两套应用及专属环境'),
        cite('M-014', '48.6 万按两套应用+专属环境首年估'),
      ],
      detected_at: '2026-11-12T10:40:00+08:00',
    },
    {
      claim_id: 'E-12',
      premise_id: 'P8',
      statement: '客户“没有收到竞争对手的正式报价”仅见于 11-13 CRM 跟进记录，未经采购或架构师书面确认。',
      evidence_grade: 'L2',
      relay_chain: ['林乔（CRM 跟进记述）'],
      action_constraint: 'Langfuse 开源版可直接零许可费自托管，不可因“无竞品正式报价”掉以轻心，须算清企业级 TCO。',
      source_refs: [
        cite('F-008', '没有收到竞争对手的正式报价'),
      ],
      detected_at: '2026-11-13T16:15:00+08:00',
    },
    {
      claim_id: 'E-13',
      premise_id: 'P5',
      statement: 'PoC 方案草稿单方写入“客服与知识双应用、120 条样本目标”，遭周启屿直接否认承诺，且样本提供人、参考答案人、标注人、验收人与高风险子集全部缺失。',
      evidence_grade: 'L4',
      conflict_with_ids: ['A-101-03', 'M-009', 'F-009', 'M-015'],
      action_constraint: '撤销“120 条双应用排期”说法，改用可落地的小样本责任矩阵（锁定提供人、参考答案人、专家标注人、签字验收人）。',
      source_refs: [
        cite('A-101-03', '客服助手和知识助手均列入范围；有 120 条样本目标，未列样本责任人、参考答案提供人、关键子集或验收记录字段'),
        cite('M-009', '先别把 120 条写成我承诺给'),
        cite('M-015', 'PoC 草稿里我还没拿到验收人和人工标注人；先不要把“120 条”报成排期'),
      ],
      detected_at: '2026-11-16T11:46:00+08:00',
    },
    {
      claim_id: 'E-14',
      premise_id: 'P7',
      statement: 'CRM 预计成交日期 2026-11-30（仅剩 12 天）仅为销售自填预测，尚无任何客户采购时间承诺，在当前流程下明显偏乐观。',
      evidence_grade: 'L3',
      action_constraint: '安全未进群、采购未开会、预算未过会、PoC 未启动，11-30 签约不可行，须在复盘后按真实里程碑校准预测日。',
      source_refs: [
        cite('OPP-101', '销售预测，尚无客户采购时间承诺'),
      ],
      detected_at: snapshotAt,
    },
    {
      claim_id: 'E-15',
      premise_id: 'P4',
      statement: '11-06 现场答应周启屿“回去给 OpenTelemetry 与提示词字段清单”，截至 11-18 18:00 仍无任何发出记录，已拖欠 12 天。',
      evidence_grade: 'L3',
      action_constraint: '11-19 须由售前贺言第一时间补交极简 OTEL 字段清单，挽回技术团队信任。',
      source_refs: [
        cite('F-003', '周启屿问已有 OpenTelemetry 和提示词是否需要搬迁，现场答复是回去给字段清单'),
        cite('MTG-001-S03', '先给我字段清单'),
      ],
      detected_at: '2026-11-06T16:10:00+08:00',
    },
    {
      claim_id: 'E-16',
      premise_id: 'P7',
      statement: '关键否决人与业务线盲区：信息安全负责人唐问溪从未进群参会，技术运营总监孟知衡在组织名单中但零触达。',
      evidence_grade: 'L1',
      action_constraint: '单线依赖沈澄风险较高：须通过郁宁或沈澄正式邀请唐问溪评审 6 环数据流图，并摸排孟知衡侧客服参考答案与专家标注资源。',
      source_refs: [
        cite('F-012', '郁宁是否到会未确认，安全团队还未进群'),
        cite('OPP-101', '准备平台组 PoC；已发首版报价和方案。与沈澄约 11 月 19 日复盘，议程待确认'),
      ],
      detected_at: '2026-11-18T17:20:00+08:00',
    },
    {
      claim_id: 'E-17',
      premise_id: 'P6',
      statement: '顾苒提及的“12 月上旬区域预算会”与“16.8 万元”属于同客户门店线商机 OPP-102（华东 12 店、PR-STORE-19、傅琳负责），严禁混入总部平台商机。',
      evidence_grade: 'L1',
      is_cross_deal_boundary: true,
      action_constraint: '保持物理隔离：总部平台采购号为 PR-TECH-06，任何报价、预算会与验收凭据不得与 PR-STORE-19 混用。',
      source_refs: [
        cite('M-017', '顾苒说 12 月上旬区域预算会，讲的是华东门店这笔。平台组是另一个采购编号，别把我这边的 16.8 万和排期带到总部商机'),
        cite('M-018', '门店试点走 PR-STORE-19，16.8 万我只登记为供应商原报，区域预算会还不算审批结果'),
      ],
      detected_at: '2026-11-18T16:23:00+08:00',
    },
  ];

  const blockers: OpportunityBlocker[] = [
    {
      blocker_id: 'BLK-01',
      premise_ids: ['P1', 'P2', 'P7'],
      title: '补齐 6 环数据边界、纠偏 2 周可用并推动安全入场',
      severity: 'P0',
      unanswered_questions: [
        '评审模型调用、诊断日志、备份位置与网络出口 4 栏的明确技术路径是什么？',
        '第一阶段获批脱敏样本托管试用（约 2 周）与第二阶段客户侧部署如何清晰切割？',
        '信息安全负责人唐问溪何时能进群或参加安全评审？',
      ],
      missing_stakeholders: ['C-06', 'C-03'],
      source_refs: [
        cite('M-006', '数据放境内就不会出境，两周应该就能用'),
        cite('M-012', '我没确认过客户侧两周'),
        cite('M-013', '模型端点和诊断日志没画在图里，按当前材料没法回答客户数据会不会跨边界'),
        cite('M-016', '明天需要按交付的最新口径重说，客户还等我们回复'),
      ],
      blocker_detected_at: '2026-11-12T11:18:00+08:00',
      blocker_resolved_at: null,
    },
    {
      blocker_id: 'BLK-02',
      premise_ids: ['P4', 'P8'],
      title: '准备 11-19 差评回溯演示并补交拖欠 12 天字段清单',
      severity: 'P0',
      unanswered_questions: [
        '如何一镜到底演示：线上点踩 → 调用链 → 提示词版本 → 专家标注 → 改后回归拦截？',
        '客户旧链路未保证每条带 prompt_version 时，存量离线导入与新增最小 OTEL 埋点如何拆轨？',
      ],
      missing_stakeholders: [],
      source_refs: [
        cite('M-003', '能否下次用一条带点踩的真实流程示意，从原话、哪次调用一直点到回归结果？'),
        cite('MTG-001-S03', '旧流程里哪个版本用了什么提示词，没有保证每条都带。先给我字段清单'),
        cite('F-003', '现场答复是回去给字段清单'),
      ],
      blocker_detected_at: '2026-11-06T16:10:00+08:00',
      blocker_resolved_at: null,
    },
    {
      blocker_id: 'BLK-03',
      premise_ids: ['P3', 'P5', 'P7'],
      title: '撤销 120 条未认草稿并锁定 PoC 样本与验收责任人',
      severity: 'P0',
      unanswered_questions: [
        '首轮 PoC 样本由谁提供、是否已获安全脱敏批准、具体条数与高风险子集是什么？',
        '业务参考答案与人工异议复核专家是谁（可否借技术运营总监孟知衡条线打通）？',
        'PoC 签字验收人与通过标准是什么（且明示与生产上线分别验收）？',
      ],
      missing_stakeholders: ['C-07', 'C-06'],
      source_refs: [
        cite('A-101-03', '有 120 条样本目标，未列样本责任人、参考答案提供人、关键子集或验收记录字段'),
        cite('M-009', '先别把 120 条写成我承诺给'),
        cite('M-015', 'PoC 草稿里我还没拿到验收人和人工标注人'),
      ],
      blocker_detected_at: '2026-11-16T11:46:00+08:00',
      blocker_resolved_at: null,
    },
    {
      blocker_id: 'BLK-04',
      premise_ids: ['P3', 'P6'],
      title: '拆解 48.6 万与 30–35 万范围差距并解锁 R2 审批',
      severity: 'P0',
      unanswered_questions: [
        '客户首期是保留双应用还是先上单应用（客服助手）？首期部署形态选托管还是专属？',
        '何时能与采购经理顾苒直接开正式商务会，解锁陶遥 R2 正式报价审批？',
      ],
      missing_stakeholders: ['C-04', 'C-03'],
      source_refs: [
        cite('M-008', '我们这边做的测算在 30–35 万，没过会。两套应用和专属环境能不能拆开聊？'),
        cite('M-014', '35 万我只能记录成对方测算上沿，没人答应按这个价成交。范围确定前我不会发 R2'),
        cite('Q-101-R1', '首年 486000 元，含年度订阅 360000 元、首次部署与交付 126000 元'),
      ],
      blocker_detected_at: '2026-11-13T16:22:00+08:00',
      blocker_resolved_at: null,
    },
    {
      blocker_id: 'BLK-05',
      premise_ids: ['P8'],
      title: '准备 Langfuse 与 2 人自研脚本的 TCO 对比口径',
      severity: 'P1',
      unanswered_questions: [
        '如何向周启屿与郁宁讲清 Langfuse MIT 免费版与企业生产治理（EE 付费墙、无中国节点、6 组件运维）的真实差距？',
        '如何量化“2 人年底自研脚本”的机会成本与长期维护投入？',
      ],
      missing_stakeholders: ['C-03'],
      source_refs: [
        cite('M-001', '调用点开能看到步骤和分数。我主要想比较后面做回归、拉专家标注、以及自托管要多少人维护'),
        cite('M-004', '我也可以让同事写一版自研，把日志、Python 评分和现有看板接上'),
        cite('F-004', '内部预计两名工程师可做第一版，但会挤占年底平台项目'),
      ],
      blocker_detected_at: '2026-11-09T11:00:00+08:00',
      blocker_resolved_at: null,
    },
  ];

  const competitorCards: CompetitorComparisonCard[] = [
    {
      competitor: 'Langfuse',
      client_observations: [
        {
          text: '周启屿用合成多轮客服链路接入 Langfuse，界面已能点开查看步骤和分数；重点关注后续批量回归、拉业务专家标注以及自托管长期需要多少人维护。',
          source_refs: [
            cite('M-001', '昨天把一段合成的多轮客服链路接到 Langfuse，调用点开能看到步骤和分数。我主要想比较后面做回归、拉专家标注、以及自托管要多少人维护'),
          ],
        },
        {
          text: '目前仅用合成数据跑过 Langfuse，尚未走企业安全评估；客户侧未收到竞品正式商业报价。',
          source_refs: [
            cite('F-001', '只用合成数据跑过，未走安全评估'),
            cite('F-008', '没有收到竞争对手的正式报价'),
          ],
        },
      ],
      verified_external_facts: competitorExt.facts.map((f) => ({
        fact_id: f.record_id,
        text: `${f.topic}：${f.raw_text}`,
        source_url: f.source_url,
        verified_at: f.verified_at,
      })),
      hengzhun_guidance:
        '严禁谎称 Langfuse 开源版没有 LLM-as-a-Judge、标注队列或 OpenTelemetry（2025-06 起核心评测能力已 MIT 开源）。正确切入点：① 聚焦进入生产安全评审后的真实 EE 付费墙（Project-level RBAC、操作与读取 Audit Logs、Protected Prompt Labels、SCIM 离职撤权、服务端脱敏与留存策略）；② 点破 Langfuse Cloud 无中国大陆节点且 OSS/EE 默认带 PostHog 遥测；③ 帮研发与采购算清 6 组件（Web、Worker、PG15、ClickHouse 25.12、Redis、S3）自托管及版本升级的 35–55 万首年综合 TCO；④ 用澄海云服与宁安保险参考案例演通“线上点踩→分歧复核→可审计发布报告”双视角闭环（严守高风险人工放行、CI 由客户执行阻断与 6 环不出境边界）。',
      guardrail_refs: ['KB-SPEC-01', 'KB-SPEC-04', 'KB-SPEC-05', 'KB-SPEC-08', 'KB-SPEC-09', 'CS-01', 'CS-03'],
    },
    {
      competitor: '内部自研脚本',
      client_observations: [
        {
          text: '周启屿提出可用现有 OTEL 日志、Python 评分脚本与现有看板做一版自研，不想为了 PoC 全重接现有 OTEL。',
          source_refs: [
            cite('M-004', '我也可以让同事写一版自研，把日志、Python 评分和现有看板接上。先看你们能替我们少维护哪些东西。现有 OTEL 我们不想为了 PoC 全重接'),
          ],
        },
        {
          text: 'CRM 技术交流记录显示内部预计需 2 名工程师做第一版，但会挤占年底平台项目。',
          source_refs: [
            cite('F-004', '内部预计两名工程师可做第一版，但会挤占年底平台项目'),
          ],
        },
      ],
      verified_external_facts: [
        {
          fact_id: 'COMP-LF-06',
          text: 'TCO 与 OTel 现实边界：无论选择自研还是开源自托管，0.5–1 名资深基础设施或平台工程师的持续维护成本即达 25–40 万/年，且任何平台均无法凭空还原旧链路未埋点的历史 prompt_version。',
          source_url: 'https://langfuse.com/docs/opentelemetry',
          verified_at: '2026-11-18',
        },
      ],
      hengzhun_guidance:
        '不否定研发写首版脚本的能力，而是帮周启屿和郁宁算清“年底平台项目机会成本与上线后长期维护人工标注队列、版本化实验、审计与分权的人力投入”。补交拖欠 12 天的极简 OTEL 字段清单，参考北序科技案例保留客户原有运维观测、增量接入必要步骤，先做存量离线导入配合新增测试会话轻埋点验证闭环（严守不承诺历史全量无损迁移与自动补齐缺失字段）。',
      guardrail_refs: ['KB-SPEC-01', 'KB-SPEC-03', 'KB-SPEC-07', 'CS-02'],
    },
  ];

  const allRefs = [
    ...claims.flatMap((c) => c.source_refs),
    ...blockers.flatMap((b) => b.source_refs),
    ...competitorCards.flatMap((c) => c.client_observations.flatMap((o) => o.source_refs)),
  ];
  const uniqueInputRecordIds = Array.from(
    new Set([
      ...allRefs.map((r) => r.record_id),
      ...competitorExt.facts.map((f) => f.record_id),
      'KB-SPEC-01',
      'KB-SPEC-08',
      'KB-SPEC-09',
    ])
  );

  const traceId = 'TRC-BASE-A1-001';
  const dossier: AuditDossier = {
    dossier_id: 'DOS-OPP101-BASE-V1',
    opportunity_id: 'OPP-101',
    snapshot_at: snapshotAt,
    truth_stage: 'S2',
    crm_stage_inflation_alert: {
      is_inflated: true,
      crm_stage: '方案验证',
      crm_expected_close_date: '2026-11-30',
      days_remaining: 12,
      reasons: [
        '预计成交日 2026-11-30（仅剩 12 天）系销售自填预测，尚无客户采购时间承诺',
        '信息安全负责人唐问溪从未进群参会，部署说明初版 4 栏空白至今未补齐',
        'PoC 120 条样本草稿遭周启屿否认承诺，验收人、标注人与参考答案人全空',
        '首版全量报价 48.6 万客户未接受，30–35 万系二手未过会转述，商务已锁死 R2 报价',
      ],
    },
    claims,
    blockers,
    competitor_cards: competitorCards,
    cross_deal_guards: [
      {
        sibling_opp_id: 'OPP-102',
        sibling_opp_name: '门店问答助手华东区域试点评测',
        sibling_po_request_id: 'PR-STORE-19',
        sibling_owner_id: 'S-05',
        sibling_owner_name: '傅琳',
        sibling_amount_cny: 168000,
        shared_chat_ids: ['G-02'],
        shared_contact_ids: ['C-02', 'C-04', 'C-05', 'S-02'],
        isolation_rules: [
          '采购编号隔离：企业技术部唯一绑定 PR-TECH-06，严禁混入门店线的 PR-STORE-19',
          '预算与排期隔离：16.8 万与 12 月上旬区域预算会属于华东 12 店托管试点，严禁计入总部平台商机',
          '混合群防串线：不按内部群默认归属自动归入总部商机，须结合采购编号、金额与业务场景精确分流',
          '交叉人物警戒：周启屿、顾苒、许行、贺言均横跨双商机，发言须按场景消歧',
          '样本与验收隔离：严禁把门店线的 60 条门店制度演示等同于总部客服与知识平台验收依据',
        ],
      },
    ],
    trace_id: traceId,
  };

  const trace: AgentExecutionTrace = {
    trace_id: traceId,
    workspace_id: 'seed_baseline',
    agent_role: 'evidence_auditor',
    execution_mode: 'DETERMINISTIC_BASELINE',
    provider: 'deterministic-seed-adapter',
    model_name: 'SeedDataAdapter + R1~R5 Verifier',
    upstream_artifact_ref: 'seed-raw.json (137 raw + 19 ext = 156 anchors)',
    output_artifact_ref: dossier.dossier_id,
    input_record_ids: uniqueInputRecordIds,
    latency_ms: 18,
    prompt_tokens: null,
    completion_tokens: null,
    retry_count: 0,
    verifier_summary: {
      total_refs: allRefs.length,
      valid_refs: allRefs.length,
      invalid_refs_stripped: 0,
      cross_opp_blocked: 0,
      grade_downgrades: [
        {
          claim_id: 'E-10',
          from: 'L1',
          to: 'L2',
          reason: '口径校准：CRM 跟进记录误将未参会的采购负责人顾苒列入参会名单，正文明确为经沈澄二手转述且未过会，已自动校准为二手转述级证据。',
        },
      ],
      guardrail_violations: [],
    },
    status: 'SUCCESS',
    error_message: null,
    created_at: snapshotAt,
  };

  return { dossier, trace };
}
