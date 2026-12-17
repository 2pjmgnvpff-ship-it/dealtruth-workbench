// ==================== 1. 基础枚举与统一代码体系 ====================

export type EvidenceGrade = 'L1' | 'L2' | 'L3' | 'L4';
// L1: 客户亲口确认 | L2: 同事/中间人转述 | L3: 待核实推断/草稿 | L4: 冲突/已被驳回

export type PremiseId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8';
export type DeliverableId = 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7';
export type InternalGateId = 'G_AE' | 'G_SA' | 'G_DEL' | 'G_COM' | 'G_ISO';
// G_AE: 林乔/销售主管(D7水位) | G_SA: 贺言 | G_DEL: 邱时 | G_COM: 陶遥 | G_ISO: 傅琳(仅跨商机串线条件触发)

export type TruthStage = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export type ProgressionProofType =
  | 'verbal_intent'          // S1 口头意向
  | 'draft_pending'          // S2 待确认方案
  | 'committed_next_step'    // S3 已确认下一步 (需 L1 书面依据)
  | 'poc_formal_acceptance'  // S4 PoC 验收通过 (需客户验收人签认)
  | 'formal_receipt';        // S5 签约凭据已归档 (需 PO/合同 + 采购号匹配)

export type WorkbenchRole = 'S-01' | 'S-02' | 'S-03' | 'S-04' | 'HANDOFF' | 'S-05';
// 顶栏默认 5 主视角：林乔(AE) | 贺言(SA) | 邱时(交付) | 陶遥(商务) | 接手同事(30秒交接视角)
// 触发 OPP-102 防串线转归时，支持联动切换/跳转查看傅琳(S-05)门店线待办

export type InternalAssigneeId = 'S-02' | 'S-03' | 'S-04' | 'S-05';

export type IngestChannelHint =
  | '飞书外部群'
  | '飞书内部群G-02'
  | '会议/电话'
  | '微信转述'
  | '邮件/附件';

export type RiskFilterCategory =
  | 'ALL'
  | 'CLAIM_CONFLICT'
  | 'CROSS_DEAL'
  | 'SECURITY_GOVERNANCE'
  | 'STAKEHOLDER_GAP'
  | 'COMPETITOR_PRESSURE';

export type WorkspaceClockMode = 'demo' | 'realtime';

// ==================== 2. 双通道 LLM 配置与运行状态 ====================

export type LlmProviderType = 'antigravity-cli' | 'openai-compatible';

export interface LlmSettingsConfig {
  provider: LlmProviderType;
  /** Antigravity CLI 模型名（默认 gemini-4-hydrogen-low） */
  agyModel?: string;
  /** OpenAI-compatible Base URL */
  baseUrl?: string;
  /** OpenAI-compatible API Key（前端仅存 sessionStorage，经 Header 透传，服务端严禁落盘/打日志） */
  apiKey?: string;
  /** OpenAI-compatible 模型名 */
  model?: string;
  /** 仅用户显式开启时允许离线规则兜底，绝不冒充真模型 */
  allowOfflineFallback?: boolean;
}

export interface LlmRuntimeStatus {
  defaultProvider: LlmProviderType;
  agyAvailable: boolean;
  agyCliPath: string;
  agyDefaultModel: string;
  agyModels: Array<{ id: string; label: string; description: string }>;
  openaiConfigured: boolean;
  openaiDefaultModel: string;
  openaiBaseUrl: string;
}

// ==================== 3. 原始种子数据类型（03 JSON 无损映射） ====================

export interface RawSeedAccount {
  account_id: string;
  name: string;
  industry: string;
  company_profile: string;
  current_tools: string;
  account_owner_contact_id: string;
}

export interface CustomerContact {
  contact_id: string;
  name: string;
  organization: string;
  title: string;
  side: '客户';
  account_id: string;
  opportunity_roles: Array<{ opportunity_id: string; role_note: string }>;
}

export interface InternalColleague {
  contact_id: 'S-01' | 'S-02' | 'S-03' | 'S-04' | 'S-05';
  name: string;
  organization: string;
  title: string;
  side: '衡准';
}

export type Contact = CustomerContact | InternalColleague;

export interface RawSeedOpportunity {
  opportunity_id: string;
  account_id: string;
  name: string;
  business_unit: string;
  owner_contact_id: string;
  opened_at: string;
  crm_updated_at: string;
  stage: string;
  amount_cny: number;
  amount_basis: string;
  expected_close_date: string;
  expected_close_date_source: string;
  primary_contact_ids: string[];
  description: string;
  crm_latest_note: string;
  po_request_id: string;
  amount_reference_id?: string | null;
}

export interface RawSeedArtifact {
  artifact_id: string;
  opportunity_id: string;
  name: string;
  status: string;
  summary: string;
  artifact_type?: string;
  amount_cny?: number;
  currency?: string;
}

export interface RawSeedFollowup {
  followup_id: string;
  account_id: string;
  opportunity_id: string;
  recorded_at: string;
  channel: string;
  participant_ids: string[];
  note: string;
  artifact_ids: string[];
  related_feishu_message_ids: string[];
  source_feishu_message_ids: string[];
  related_feishu_meeting_ids: string[];
}

export interface RawSeedChat {
  chat_id: string;
  chat_name: string;
  default_opportunity_id: string;
  participant_ids: string[];
  opportunity_ids: string[];
  account_id: string;
}

export interface RawSeedMessage {
  message_id: string;
  chat_id: string;
  opportunity_id: string;
  sent_at: string;
  author_id: string;
  text: string;
  artifact_ids: string[];
}

export interface RawSeedMeetingExcerpt {
  excerpt_id: string;
  offset_seconds: number;
  speaker_id: string;
  text: string;
}

export interface RawSeedMeeting {
  meeting_id: string;
  title: string;
  platform: string;
  account_id: string;
  opportunity_id: string;
  start_at: string;
  end_at: string;
  participant_ids: string[];
  related_followup_ids: string[];
  related_artifact_ids: string[];
  transcript_excerpt: RawSeedMeetingExcerpt[];
}

export interface RawSeedData {
  title: string;
  fictional: boolean;
  snapshot_at: string;
  accounts: RawSeedAccount[];
  contacts: Contact[];
  opportunities: RawSeedOpportunity[];
  artifacts: RawSeedArtifact[];
  sales_followups: RawSeedFollowup[];
  feishu_chats: RawSeedChat[];
  feishu_messages: RawSeedMessage[];
  feishu_meetings: RawSeedMeeting[];
}

// ==================== 4. 适配器派生模型与统一原文锚点 ====================

export type SourceRecordKind =
  | 'crm_account'            // ACC-001~009 客户档案（支撑 E-01 等引用，防 R1 误杀）
  | 'crm_opportunity'        // OPP-101~110
  | 'sales_followup'         // F-001~028
  | 'feishu_message'         // M-001~036
  | 'feishu_meeting'         // MTG-001~010
  | 'feishu_meeting_excerpt' // MTG-001-S01~MTG-010-S03
  | 'artifact'               // A-*, Q-*
  | 'ingested_record'        // ING-001+ 评审现场新记录
  | 'hengzhun_spec'          // KB-SPEC-01~09
  | 'hengzhun_case'          // CS-01~04
  | 'verified_competitor'    // COMP-LF-01~06
  | 'progression_proof';     // PROOF-001+

export interface UniversalRecordItem {
  record_id: string;
  kind: SourceRecordKind;
  title?: string;
  opportunity_id?: string;
  account_id?: string;
  chat_id?: string;
  chat_name?: string;
  is_internal_chat: boolean;           // 如 G-02 为 true
  is_secondhand_crm_log: boolean;      // sales_followups 恒为 true
  speaker_id?: string;
  speaker_name?: string;
  speaker_role?: string;
  speaker_side?: '客户' | '衡准' | '外部官方' | '系统';
  timestamp?: string;
  raw_text: string;
  source_url?: string;                 // 仅 verified_competitor 必填
  related_artifact_ids?: string[];
  dirty_data_warning?: string | null;  // 如 F-008 转述源错记参会人提示
  /** NotebookLM 级可读短标（如「邱时 · 内部群 11-12」「周启屿 · 评审会 11-06」） */
  display_label?: string;
  /** 同群 chat_id 或同会议 meeting_id 按时间序前后各 1–2 条相邻记录 ID，用于原文上下文串联 */
  neighbor_record_ids?: {
    prev: string[];
    next: string[];
  };
}

export interface SourceCitationRef {
  record_id: string;
  source_kind: SourceRecordKind;
  opportunity_id?: string;
  speaker_id?: string;
  timestamp?: string;
  quote_excerpt: string;
  verified_by_harness?: boolean;       // 确定性校验器写回
}

export interface DerivedChat extends RawSeedChat {
  is_multi_opp_chat: boolean;          // 坑3：G-02 为 true，严禁使用 default_opportunity_id 自动归属
  is_internal_chat: boolean;
}

export interface DerivedFollowup extends RawSeedFollowup {
  is_secondhand_crm_log: true;         // 坑5：恒为 true，不可单独证成 L1
  relayed_participant_warning?: string | null;
  has_retroactive_message_link: boolean;
}

export interface RecordLink {
  from_id: string;
  to_id: string;
  link_type:
    | 'source_message'
    | 'related_message'
    | 'related_meeting'
    | 'related_followup'
    | 'artifact_ref';
  is_retroactive?: boolean;
}

export type StakeholderEngagementStatus = 'ACTIVE' | 'RELAYED_ONLY' | 'GHOST_UNREACHED';

export interface StakeholderCoverageItem {
  contact_id: string;
  name: string;
  title: string;
  organization: string;
  role_note: string;
  in_primary_contacts: boolean;
  is_cross_deal: boolean;
  cross_deal_opp_ids: string[];
  message_count: number;
  meeting_count: number;
  direct_followup_count: number;
  relayed_followup_count: number;
  in_chat_ids: string[];
  engagement_status: StakeholderEngagementStatus;
  warning?: string | null;
}

export interface QuickAuditPoint {
  label: string;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  evidence_grade: EvidenceGrade;
  detail: string;
  source_refs: SourceCitationRef[];
}

export interface OpportunityPortfolioSummary {
  opportunity_id: string;
  account_id: string;
  account_name: string;
  industry: string;
  name: string;
  business_unit: string;
  po_request_id: string;
  owner_contact_id: string;
  owner_name: string;
  account_owner_contact_id: string;
  account_owner_name: string;
  owner_mismatch_with_account: boolean;   // 坑2：ACC-001 / OPP-102 为 true
  crm_stage: string;
  truth_stage: TruthStage;
  is_stage_inflated: boolean;
  /** 与 is_stage_inflated 同值的语义别名，便于不同消费方读取 */
  is_crm_inflated?: boolean;
  amount_cny: number;
  amount_basis: string;
  amount_reference_id?: string | null;
  has_formal_quote: boolean;              // 坑6：仅 3/10 为 true
  quote_accepted: boolean;                // 坑6：全量 0/10 获客户接受
  expected_close_date: string;
  expected_close_date_source: string;
  days_to_expected_close: number;
  has_client_close_commitment: boolean;   // 坑6：全量 0/10 有采购承诺
  crm_inflation_flags: string[];
  risk_categories: RiskFilterCategory[];
  risk_tags: string[];
  competitors: string[];
  is_cross_deal_account: boolean;
  sibling_opp_ids: string[];
  stakeholder_coverage: StakeholderCoverageItem[];
  counts: {
    artifacts: number;
    followups: number;
    messages: number;
    meetings: number;
  };
  description: string;
  crm_latest_note: string;
  /** 从 seed-raw.json 真实跟进/消息/会议提取的下一步动作 */
  next_step_label: string;
  /** 原文存在明确日期时给出 YYYY-MM-DD，否则为 null */
  next_step_date?: string | null;
  quick_audit_points: QuickAuditPoint[];
  searchable_text: string;
}

// ==================== 5. 扩展知识库结构 ====================

export interface HengzhunCapabilitySpec {
  record_id: string;
  section: string;
  title: string;
  raw_text: string;
  boundary_note: string;
}

export interface CapabilityRedlineRule {
  rule_id: string;
  spec_ref: string;
  title: string;
  description: string;
  forbidden_keywords: string[];
  regex_patterns: string[];
}

export interface HengzhunCaseStudy {
  record_id: string;
  title: string;
  industry: string;
  tags: string[];
  scope_condition: string;
  raw_text: string;
}

export interface HengzhunCapabilitiesExtension {
  source_documents: { spec: string; cases: string };
  cases_scope_disclaimer: string;
  specs: HengzhunCapabilitySpec[];
  capability_redlines: CapabilityRedlineRule[];
  cases: HengzhunCaseStudy[];
}

export interface CompetitorOutdatedPattern {
  pattern_id: string;
  description: string;
  regex_patterns: string[];
}

export interface VerifiedCompetitorFact {
  record_id: string;
  topic: string;
  verified_at: string;
  source_url: string;
  additional_urls: string[];
  raw_text: string;
}

export interface VerifiedCompetitorExtension {
  competitor: string;
  verified_batch_date: string;
  outdated_claim_blacklist: CompetitorOutdatedPattern[];
  facts: VerifiedCompetitorFact[];
}

export interface PresetStressScenario {
  scenario_id: string;
  label: string;
  category: string;
  channel_hint: IngestChannelHint;
  speaker_hint: string;
  raw_text: string;
  expected_routing: string;
  expected_decision: 'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED' | 'AMBIGUOUS_NEED_CONFIRM';
  expected_premises: PremiseId[];
  expected_hint: string;
}

export interface PresetStressScenariosExtension {
  version: string;
  source_doc: string;
  note: string;
  scenarios: PresetStressScenario[];
}

// ==================== 6. Agent 1 产出：AuditDossier ====================

export interface EvidenceClaim {
  claim_id: string;                    // E-01 ~ E-17+
  premise_id: PremiseId;
  statement: string;
  evidence_grade: EvidenceGrade;
  original_llm_grade?: EvidenceGrade;  // 若被 R4 护栏降级，留存原值供审计
  downgraded_by_verifier?: boolean;
  downgrade_note?: string;
  relay_chain?: string[];              // 如 ["C-04 顾苒", "C-01 沈澄", "S-01 林乔"]
  conflict_with_ids?: string[];        // L4 互驳对
  is_cross_deal_boundary?: boolean;    // 跨双商机警戒
  action_constraint?: string;          // 行动约束/止血说明
  source_refs: SourceCitationRef[];
  detected_at: string;
}

export interface OpportunityBlocker {
  blocker_id: string;
  premise_ids: PremiseId[];
  title: string;
  severity: 'P0' | 'P1';
  unanswered_questions: string[];
  missing_stakeholders: string[];      // 如 ["C-06", "C-04", "C-07"]
  source_refs: SourceCitationRef[];
  // 对齐 02 §3.3 过程先导指标埋点
  blocker_detected_at: string;
  blocker_resolved_at?: string | null;
}

export interface CompetitorComparisonCard {
  competitor: 'Langfuse' | '内部自研脚本';
  client_observations: Array<{
    text: string;
    source_refs: SourceCitationRef[];  // 仅允许题包记录 ID
  }>;
  verified_external_facts: Array<{
    fact_id: string;                   // COMP-LF-*
    text: string;
    source_url: string;
    verified_at: string;
  }>;
  hengzhun_guidance: string;
  guardrail_refs: string[];            // KB-SPEC-* / CS-*
}

export interface CrossDealGuard {
  sibling_opp_id: string;              // OPP-102
  sibling_opp_name: string;
  sibling_po_request_id: string;       // PR-STORE-19
  sibling_owner_id: string;            // S-05
  sibling_owner_name: string;          // 傅琳
  sibling_amount_cny: number;          // 168000
  shared_chat_ids: string[];           // ["G-02"]
  shared_contact_ids: string[];        // ["C-02", "C-04", "C-05", "S-02"]
  isolation_rules: string[];
}

export interface AuditDossier {
  dossier_id: string;
  opportunity_id: string;
  snapshot_at: string;
  truth_stage: TruthStage;
  crm_stage_inflation_alert: {
    is_inflated: boolean;
    crm_stage: string;
    crm_expected_close_date: string;
    days_remaining: number;
    reasons: string[];
  };
  claims: EvidenceClaim[];
  blockers: OpportunityBlocker[];
  competitor_cards: CompetitorComparisonCard[];
  cross_deal_guards: CrossDealGuard[];
  trace_id: string;
}

// ==================== 7. Agent 2 产出：ActionablePlaybook & ColleagueTask ====================

export interface DeliverableModule {
  module_id: DeliverableId;            // D1 ~ D7
  title: string;
  content_md: string;
  depends_on_premises: PremiseId[];    // 强挂载依赖边，供 Agent 3 图传播
  depends_on_claim_ids: string[];
  capability_guardrails: string[];     // 命中的衡准 9 条红线说明
  source_refs: SourceCitationRef[];
  status: 'ACTIVE' | 'INVALIDATED' | 'REVISED';
  last_change_id?: string | null;
  user_edited: boolean;
  updated_at: string;
}

export interface ColleagueTask {
  task_id: string;                     // TSK-001+
  opportunity_id: string;              // 强制商机标签，防贺言混用
  title: string;
  deliverable: string;                 // 明确交付物
  assignee_id: InternalAssigneeId;
  assignee_name: string;
  assignee_role: string;
  due_at: string;                      // 截止时间 DDL
  dependencies: string[];              // 前置依赖项
  linked_module_ids: DeliverableId[];
  depends_on_premises: PremiseId[];
  status: 'DRAFT' | 'ASSIGNED' | 'CONFIRMED' | 'NEEDS_RECONFIRM' | 'BLOCKED';
  colleague_feedback?: string | null;
  reconfirm_reason?: string | null;
  linked_change_id?: string | null;
  created_at: string;
  confirmed_at?: string | null;
}

export interface ClientOutreachDraft {
  channel: string;
  recipient: string;
  title: string;
  body: string;
  tone_note: string;
}

export interface MutualActionPlanStep {
  step_id: string;
  milestone: string;
  owner_side: '客户' | '衡准';
  owner_name: string;
  target_date: string;
  deliverable: string;
}

export interface ActionablePlaybook {
  playbook_id: string;
  opportunity_id: string;
  version: string;                     // v1.0 -> v1.1
  source_dossier_id: string;
  selected_blocker_ids: string[];
  user_custom_instruction?: string;
  deliverable_modules: DeliverableModule[];
  /** 可直接复制发往客户群的高情商体面纠偏/对齐话术 */
  client_outreach_draft?: ClientOutreachDraft;
  /** 可发给客户对齐的共同推进清单（Mutual Action Plan） */
  mutual_action_plan?: MutualActionPlanStep[];
  citation_check_summary: VerifierSummary;
  trace_id: string;
  created_at: string;
  updated_at: string;
}

// ==================== 8. Agent 3 产出：ChangeEvent & ChangeImpactReport ====================

export interface IngestedRecord {
  record_id: string;                   // ING-001+
  raw_text: string;
  speaker_hint?: string;
  channel_hint?: IngestChannelHint;
  ingested_at: string;
  routed_opportunity_id?: string | null;
}

export interface ChangeInvalidatedItem {
  target_id: DeliverableId | string;
  title: string;
  reason: string;
  before_text: string;                       // 必须由后端从持久化 content_md(含 user_edited) 确定性覆写
  before_text_source: 'DB_USER_EDITED' | 'DB_ACTIVE_PLAYBOOK';
  proposed_after_text: string;
  hidden_conflict_alert?: string | null;     // 如自动触发 E-02 冲突预警
  added_by_graph_guard?: boolean;            // 标记是否由确定性图引擎补全
}

export interface UnplannedRiskAlert {
  target_id: DeliverableId;
  title: string;
  triggered_by_premises: PremiseId[];
  alert_reason: string;
  suggested_action: string;
}

export interface NeedsReconfirmItem {
  task_id: string;
  assignee_id: string;
  assignee_name: string;
  assignee_role: string;
  why_affected: string;
  waiting_for_result: string;
  suggested_due_at: string;
}

export interface StillValidItem {
  target_id: DeliverableId;
  title: string;
  why_reusable: string;
}

export interface WaitingOnBoardItem {
  side: 'INTERNAL' | 'CLIENT';
  person_id: string;
  person_name: string;
  role: string;
  waiting_for_result: string;
  due_at: string;
  linked_change_id: string;
  status: 'WAITING' | 'RESOLVED';
}

export interface ChangeImpactReport {
  change_id: string;                   // CHG-001+
  raw_record: IngestedRecord;
  routing: {
    target_opportunity_id: string;
    confidence: number;                // 0.0 ~ 1.0
    decision: 'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED' | 'AMBIGUOUS_NEED_CONFIRM';
    matched_signals: string[];
    cross_deal_warning?: string | null;
    rationale: string;
  };
  affected_premises: PremiseId[];
  progression_gate_alert?: {
    triggered: boolean;
    attempted_stage: TruthStage;
    enforced_stage: TruthStage;
    reason: string;
  } | null;
  impact_matrix: {
    invalidated: ChangeInvalidatedItem[];
    unplanned_risk_alerts: UnplannedRiskAlert[];
    needs_reconfirm: NeedsReconfirmItem[];
    still_valid: StillValidItem[];
  };
  waiting_on_board: WaitingOnBoardItem[];
  /** 与 ChangeRecoveryBanner 100% 同源的待确认计数汇总 */
  reconfirm_counts?: ChangeReconfirmCounts;
  // 对齐 02 §3.3 变更响应耗时埋点
  change_event_created_at: string;
  impact_reviewed_at?: string | null;
  applied_status: 'PENDING_REVIEW' | 'APPLIED' | 'ROUTED_TO_SIBLING_OPP';
  trace_id: string;
}

// ==================== 9. Gate 4 推进账本 & 可观测 Trace ====================

export interface ProgressionRecord {
  entry_id: string;                    // PROG-001+
  opportunity_id: string;
  recorded_at: string;
  recorded_by_role: WorkbenchRole;
  claimed_stage: TruthStage;
  verified_stage: TruthStage;
  progression_proof_type: ProgressionProofType;
  summary: string;
  proof_ref_id: string;                // 必须绑定原记录/ING/PROOF 编号
  po_number_checked?: string | null;   // S5 强校验必须匹配 PR-TECH-06
  client_confirmer?: string | null;
  gate_passed: boolean;
  downgrade_reason?: string | null;
}

export interface VerifierSummary {
  total_refs: number;
  valid_refs: number;
  invalid_refs_stripped: number;
  cross_opp_blocked: number;
  grade_downgrades: Array<{
    claim_id: string;
    from: EvidenceGrade;
    to: EvidenceGrade;
    reason: string;
  }>;
  guardrail_violations: Array<{
    rule_id: string;
    excerpt: string;
    message: string;
  }>;
}

export interface AgentExecutionTrace {
  trace_id: string;
  workspace_id: string;
  agent_role: 'evidence_auditor' | 'deal_strategist' | 'change_arbiter';
  execution_mode: 'LIVE_LLM' | 'DETERMINISTIC_BASELINE' | 'FALLBACK_RULE_ONLY';
  provider?: string;
  model_name?: string;
  upstream_artifact_ref?: string | null;
  output_artifact_ref: string;
  input_record_ids: string[];
  latency_ms: number;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  retry_count: number;
  verifier_summary: VerifierSummary;
  status: 'SUCCESS' | 'DEGRADED' | 'FAILED';
  error_message?: string | null;
  raw_output_preview?: unknown;
  created_at: string;
}

// ==================== 10. 工作区持久化态、快照与 Bootstrap 载荷 ====================

export interface WorkspaceUiPrefs {
  clock_mode: WorkspaceClockMode;
  resolved_claim_ids: string[];
  completed_map_step_ids: string[];
}

export interface WorkspaceStateRow {
  workspace_id: string;
  active_role: WorkbenchRole;
  active_opp_id: string;
  last_change_id: string | null;
  clock_mode: WorkspaceClockMode;
  resolved_claim_ids: string[];
  completed_map_step_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface ChangeReconfirmCounts {
  total_reconfirm_count: number;
  internal_reconfirm_count: number;
  client_reconfirm_count: number;
  pending_tasks_count: number;
  all_resolved: boolean;
}

export interface ChangeRecoveryBannerData {
  change_id: string;
  raw_text_excerpt: string;
  target_opportunity_id: string;
  routing_decision: ChangeImpactReport['routing']['decision'];
  applied_status: ChangeImpactReport['applied_status'];
  invalidated_count: number;
  unplanned_risk_count: number;
  /** 同屏单一计数真相：待确认总数（内部 + 客户），与 TabChanges 数字卡 100% 一致 */
  total_reconfirm_count: number;
  /** 内部同事待确认数（未应用前取影响矩阵内部项，应用后取实时未闭合内部任务数） */
  internal_reconfirm_count: number;
  /** 客户待回执项数（waiting_on_board 中 side === 'CLIENT' 且未 RESOLVED） */
  client_reconfirm_count: number;
  /** 兼容别名，严格等于 total_reconfirm_count */
  needs_reconfirm_count: number;
  still_valid_count: number;
  /** 实时未闭合内部同事任务数（严格等于 internal_reconfirm_count） */
  pending_tasks_count: number;
  /** 该变更已应用且关联的全部内部同事重确认任务均已 CONFIRMED 时为 true */
  all_resolved: boolean;
  created_at: string;
}

export interface AgentProgressStageEvent {
  stage: 1 | 2 | 3 | 4;
  label: string;
  detail: string;
  elapsed_ms: number;
}

export interface DynamicOpportunityFingerprint {
  opportunity_id: string;
  name: string;
  business_unit: string;
  po_request_id: string;
  owner_id: string;
  owner_name: string;
  amount_cny: number;
  hard_anchors: string[];
  strong_signals: string[];
  exclusive_contact_ids: string[];
  exclusive_contact_names: string[];
}

export interface DynamicAccountRoutingProfile {
  account_id: string;
  account_name: string;
  opportunity_ids: string[];
  mixed_chat_ids: string[];
  shared_contact_ids: string[];
  shared_contact_names: string[];
  fingerprints: Record<string, DynamicOpportunityFingerprint>;
}

export interface DealTruthSnapshotV1 {
  schema_version: '1.0';
  seed_fingerprint_sha256: string;
  exported_at: string;
  workspace_state: WorkspaceStateRow;
  ingested_records: IngestedRecord[];
  audit_dossiers: AuditDossier[];
  playbooks: ActionablePlaybook[];
  colleague_tasks: ColleagueTask[];
  change_events: ChangeImpactReport[];
  progression_records: ProgressionRecord[];
  execution_traces: AgentExecutionTrace[];
}

export interface SeedRegistry {
  raw: RawSeedData;
  snapshotAt: string;
  seedFingerprintSha256: string;
  accountsById: Map<string, RawSeedAccount>;
  contactsById: Map<string, Contact>;
  internalColleagues: InternalColleague[];
  customerContacts: CustomerContact[];
  opportunitiesById: Map<string, RawSeedOpportunity>;
  artifactsById: Map<string, RawSeedArtifact>;
  chatsById: Map<string, DerivedChat>;
  followupsById: Map<string, DerivedFollowup>;
  messagesById: Map<string, RawSeedMessage>;
  meetingsById: Map<string, RawSeedMeeting>;
  recordLinks: RecordLink[];
  universalIndex: Map<string, UniversalRecordItem>;
  rawIndexCount: number;        // 必须为 137
  extensionIndexCount: number;  // 必须为 19
  totalIndexCount: number;      // 必须为 156
  stakeholderCoverageByOpp: Map<string, StakeholderCoverageItem[]>;
  portfolioSummaries: OpportunityPortfolioSummary[];
  opp101BaselineDossier: AuditDossier;
  opp101BaselineTrace: AgentExecutionTrace;
  capabilitiesExt: HengzhunCapabilitiesExtension;
  competitorExt: VerifiedCompetitorExtension;
  stressScenariosExt: PresetStressScenariosExtension;
  /** 按客户维度动态派生的兄弟商机防串线路由指纹索引 */
  routingProfilesByAccount?: Map<string, DynamicAccountRoutingProfile>;
}

export interface WorkspaceBootstrapPayload {
  workspace: WorkspaceStateRow;
  snapshot_at: string;
  /** 当前工作区时钟基准下的参考时间（演示时钟落在 2026-11-18，真实时钟为实时时间） */
  workspace_now_iso?: string;
  seed_fingerprint_sha256: string;
  portfolio_kpis: {
    total_accounts: number;
    total_opportunities: number;
    total_pipeline_cny: number;
    /** 有正式报价单（amount_reference_id 非空）的商机总金额 */
    quoted_pipeline_cny: number;
    /** 已获客户正式接受报价或签约落地的商机总金额 */
    accepted_pipeline_cny: number;
    without_formal_quote_count: number;
    without_client_close_commitment_count: number;
    inflated_stage_count: number;
    universal_record_count: number;
    raw_record_count: number;
    extension_record_count: number;
  };
  portfolio_summaries: OpportunityPortfolioSummary[];
  internal_colleagues: InternalColleague[];
  baseline_dossier: AuditDossier;
  active_dossier: AuditDossier;
  current_playbook: ActionablePlaybook | null;
  playbooks: ActionablePlaybook[];
  colleague_tasks: ColleagueTask[];
  ingested_records: IngestedRecord[];
  change_events: ChangeImpactReport[];
  progression_records: ProgressionRecord[];
  execution_traces: AgentExecutionTrace[];
  recovery_banner: ChangeRecoveryBannerData | null;
  universal_records: Record<string, UniversalRecordItem>;
  preset_scenarios: PresetStressScenario[];
  capability_redlines: CapabilityRedlineRule[];
  llm_status: LlmRuntimeStatus;
}
