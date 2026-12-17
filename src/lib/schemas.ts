import { z } from 'zod';

// ==================== 1. 枚举 Zod 校验器 ====================

export const EvidenceGradeSchema = z.enum(['L1', 'L2', 'L3', 'L4']);
export const PremiseIdSchema = z.enum(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
export const DeliverableIdSchema = z.enum(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']);
export const InternalGateIdSchema = z.enum(['G_AE', 'G_SA', 'G_DEL', 'G_COM', 'G_ISO']);
export const TruthStageSchema = z.enum(['S1', 'S2', 'S3', 'S4', 'S5']);

export const ProgressionProofTypeSchema = z.enum([
  'verbal_intent',
  'draft_pending',
  'committed_next_step',
  'poc_formal_acceptance',
  'formal_receipt',
]);

export const WorkbenchRoleSchema = z.enum(['S-01', 'S-02', 'S-03', 'S-04', 'HANDOFF', 'S-05']);
export const InternalAssigneeIdSchema = z.enum(['S-02', 'S-03', 'S-04', 'S-05']);
export const LlmProviderTypeSchema = z.enum(['antigravity-cli', 'openai-compatible']);
export const WorkspaceClockModeSchema = z.enum(['demo', 'realtime']);

export const IngestChannelHintSchema = z.enum([
  '飞书外部群',
  '飞书内部群G-02',
  '会议/电话',
  '微信转述',
  '邮件/附件',
]);

export const SourceRecordKindSchema = z.enum([
  'crm_account',
  'crm_opportunity',
  'sales_followup',
  'feishu_message',
  'feishu_meeting',
  'feishu_meeting_excerpt',
  'artifact',
  'ingested_record',
  'hengzhun_spec',
  'hengzhun_case',
  'verified_competitor',
  'progression_proof',
]);

// ==================== 2. 共享实体 Zod 校验器 ====================

export const SourceCitationRefSchema = z.object({
  record_id: z.string().min(1),
  source_kind: SourceRecordKindSchema,
  opportunity_id: z.string().optional(),
  speaker_id: z.string().optional(),
  timestamp: z.string().optional(),
  quote_excerpt: z.string().min(1),
  verified_by_harness: z.boolean().optional(),
});

export const VerifierSummarySchema = z.object({
  total_refs: z.number().int().nonnegative(),
  valid_refs: z.number().int().nonnegative(),
  invalid_refs_stripped: z.number().int().nonnegative(),
  cross_opp_blocked: z.number().int().nonnegative(),
  grade_downgrades: z.array(
    z.object({
      claim_id: z.string(),
      from: EvidenceGradeSchema,
      to: EvidenceGradeSchema,
      reason: z.string(),
    })
  ),
  guardrail_violations: z.array(
    z.object({
      rule_id: z.string(),
      excerpt: z.string(),
      message: z.string(),
    })
  ),
});

export const EvidenceClaimSchema = z.object({
  claim_id: z.string().min(1),
  premise_id: PremiseIdSchema,
  statement: z.string().min(1),
  evidence_grade: EvidenceGradeSchema,
  original_llm_grade: EvidenceGradeSchema.optional(),
  downgraded_by_verifier: z.boolean().optional(),
  downgrade_note: z.string().optional(),
  relay_chain: z.array(z.string()).optional(),
  conflict_with_ids: z.array(z.string()).optional(),
  is_cross_deal_boundary: z.boolean().optional(),
  action_constraint: z.string().optional(),
  source_refs: z.array(SourceCitationRefSchema),
  detected_at: z.string(),
});

export const OpportunityBlockerSchema = z.object({
  blocker_id: z.string().min(1),
  premise_ids: z.array(PremiseIdSchema),
  title: z.string().min(1),
  severity: z.enum(['P0', 'P1']),
  unanswered_questions: z.array(z.string()),
  missing_stakeholders: z.array(z.string()),
  source_refs: z.array(SourceCitationRefSchema),
  blocker_detected_at: z.string(),
  blocker_resolved_at: z.string().nullable().optional(),
});

export const CompetitorComparisonCardSchema = z.object({
  competitor: z.enum(['Langfuse', '内部自研脚本']),
  client_observations: z.array(
    z.object({
      text: z.string(),
      source_refs: z.array(SourceCitationRefSchema),
    })
  ),
  verified_external_facts: z.array(
    z.object({
      fact_id: z.string(),
      text: z.string(),
      source_url: z.string().url(),
      verified_at: z.string(),
    })
  ),
  hengzhun_guidance: z.string(),
  guardrail_refs: z.array(z.string()),
});

export const CrossDealGuardSchema = z.object({
  sibling_opp_id: z.string(),
  sibling_opp_name: z.string(),
  sibling_po_request_id: z.string(),
  sibling_owner_id: z.string(),
  sibling_owner_name: z.string(),
  sibling_amount_cny: z.number(),
  shared_chat_ids: z.array(z.string()),
  shared_contact_ids: z.array(z.string()),
  isolation_rules: z.array(z.string()),
});

export const AuditDossierSchema = z.object({
  dossier_id: z.string().min(1),
  opportunity_id: z.string().min(1),
  snapshot_at: z.string(),
  truth_stage: TruthStageSchema,
  crm_stage_inflation_alert: z.object({
    is_inflated: z.boolean(),
    crm_stage: z.string(),
    crm_expected_close_date: z.string(),
    days_remaining: z.number(),
    reasons: z.array(z.string()),
  }),
  claims: z.array(EvidenceClaimSchema),
  blockers: z.array(OpportunityBlockerSchema),
  competitor_cards: z.array(CompetitorComparisonCardSchema),
  cross_deal_guards: z.array(CrossDealGuardSchema),
  trace_id: z.string(),
});

export const DeliverableModuleSchema = z.object({
  module_id: DeliverableIdSchema,
  title: z.string().min(1),
  content_md: z.string().min(1),
  depends_on_premises: z.array(PremiseIdSchema).min(1),
  depends_on_claim_ids: z.array(z.string()),
  capability_guardrails: z.array(z.string()),
  source_refs: z.array(SourceCitationRefSchema),
  status: z.enum(['ACTIVE', 'INVALIDATED', 'REVISED']),
  last_change_id: z.string().nullable().optional(),
  user_edited: z.boolean(),
  updated_at: z.string(),
});

export const ColleagueTaskSchema = z.object({
  task_id: z.string().min(1),
  opportunity_id: z.string().min(1),
  title: z.string().min(1),
  deliverable: z.string().min(1),
  assignee_id: InternalAssigneeIdSchema,
  assignee_name: z.string().min(1),
  assignee_role: z.string().min(1),
  due_at: z.string().min(1),
  dependencies: z.array(z.string()),
  linked_module_ids: z.array(DeliverableIdSchema),
  depends_on_premises: z.array(PremiseIdSchema),
  status: z.enum(['DRAFT', 'ASSIGNED', 'CONFIRMED', 'NEEDS_RECONFIRM', 'BLOCKED']),
  colleague_feedback: z.string().nullable().optional(),
  reconfirm_reason: z.string().nullable().optional(),
  linked_change_id: z.string().nullable().optional(),
  created_at: z.string(),
  confirmed_at: z.string().nullable().optional(),
});

export const ClientOutreachDraftSchema = z.object({
  channel: z.string().min(1),
  recipient: z.string().min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  tone_note: z.string().min(1),
});

export const MutualActionPlanStepSchema = z.object({
  step_id: z.string().min(1),
  milestone: z.string().min(1),
  owner_side: z.enum(['客户', '衡准']),
  owner_name: z.string().min(1),
  target_date: z.string().min(1),
  deliverable: z.string().min(1),
});

export const ActionablePlaybookSchema = z.object({
  playbook_id: z.string().min(1),
  opportunity_id: z.string().min(1),
  version: z.string().min(1),
  source_dossier_id: z.string().min(1),
  selected_blocker_ids: z.array(z.string()),
  user_custom_instruction: z.string().optional(),
  deliverable_modules: z.array(DeliverableModuleSchema),
  client_outreach_draft: ClientOutreachDraftSchema.optional(),
  mutual_action_plan: z.array(MutualActionPlanStepSchema).optional(),
  citation_check_summary: VerifierSummarySchema,
  trace_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const IngestedRecordSchema = z.object({
  record_id: z.string().min(1),
  raw_text: z.string().min(1),
  speaker_hint: z.string().optional(),
  channel_hint: IngestChannelHintSchema.optional(),
  ingested_at: z.string(),
  routed_opportunity_id: z.string().nullable().optional(),
});

export const ChangeReconfirmCountsSchema = z.object({
  total_reconfirm_count: z.number().int().nonnegative(),
  internal_reconfirm_count: z.number().int().nonnegative(),
  client_reconfirm_count: z.number().int().nonnegative(),
  pending_tasks_count: z.number().int().nonnegative(),
  all_resolved: z.boolean(),
});

export const ChangeImpactReportSchema = z.object({
  change_id: z.string().min(1),
  raw_record: IngestedRecordSchema,
  routing: z.object({
    target_opportunity_id: z.string().min(1),
    confidence: z.number().min(0).max(1),
    decision: z.enum(['MATCHED_CURRENT', 'CROSS_OPP_BLOCKED', 'AMBIGUOUS_NEED_CONFIRM']),
    matched_signals: z.array(z.string()),
    cross_deal_warning: z.string().nullable().optional(),
    rationale: z.string(),
  }),
  affected_premises: z.array(PremiseIdSchema),
  progression_gate_alert: z
    .object({
      triggered: z.boolean(),
      attempted_stage: TruthStageSchema,
      enforced_stage: TruthStageSchema,
      reason: z.string(),
    })
    .nullable()
    .optional(),
  impact_matrix: z.object({
    invalidated: z.array(
      z.object({
        target_id: z.string().min(1),
        title: z.string().min(1),
        reason: z.string(),
        before_text: z.string(),
        before_text_source: z.enum(['DB_USER_EDITED', 'DB_ACTIVE_PLAYBOOK']),
        proposed_after_text: z.string(),
        hidden_conflict_alert: z.string().nullable().optional(),
        added_by_graph_guard: z.boolean().optional(),
      })
    ),
    unplanned_risk_alerts: z.array(
      z.object({
        target_id: DeliverableIdSchema,
        title: z.string(),
        triggered_by_premises: z.array(PremiseIdSchema),
        alert_reason: z.string(),
        suggested_action: z.string(),
      })
    ),
    needs_reconfirm: z.array(
      z.object({
        task_id: z.string(),
        assignee_id: z.string(),
        assignee_name: z.string(),
        assignee_role: z.string(),
        why_affected: z.string(),
        waiting_for_result: z.string(),
        suggested_due_at: z.string(),
      })
    ),
    still_valid: z.array(
      z.object({
        target_id: DeliverableIdSchema,
        title: z.string(),
        why_reusable: z.string(),
      })
    ),
  }),
  waiting_on_board: z.array(
    z.object({
      side: z.enum(['INTERNAL', 'CLIENT']),
      person_id: z.string(),
      person_name: z.string(),
      role: z.string(),
      waiting_for_result: z.string(),
      due_at: z.string(),
      linked_change_id: z.string(),
      status: z.enum(['WAITING', 'RESOLVED']),
    })
  ),
  reconfirm_counts: ChangeReconfirmCountsSchema.optional(),
  change_event_created_at: z.string(),
  impact_reviewed_at: z.string().nullable().optional(),
  applied_status: z.enum(['PENDING_REVIEW', 'APPLIED', 'ROUTED_TO_SIBLING_OPP']),
  trace_id: z.string(),
});

export const ProgressionRecordSchema = z.object({
  entry_id: z.string().min(1),
  opportunity_id: z.string().min(1),
  recorded_at: z.string(),
  recorded_by_role: WorkbenchRoleSchema,
  claimed_stage: TruthStageSchema,
  verified_stage: TruthStageSchema,
  progression_proof_type: ProgressionProofTypeSchema,
  summary: z.string().min(1),
  proof_ref_id: z.string().min(1),
  po_number_checked: z.string().nullable().optional(),
  client_confirmer: z.string().nullable().optional(),
  gate_passed: z.boolean(),
  downgrade_reason: z.string().nullable().optional(),
});

export const AgentExecutionTraceSchema = z.object({
  trace_id: z.string().min(1),
  workspace_id: z.string().min(1),
  agent_role: z.enum(['evidence_auditor', 'deal_strategist', 'change_arbiter']),
  execution_mode: z.enum(['LIVE_LLM', 'DETERMINISTIC_BASELINE', 'FALLBACK_RULE_ONLY']),
  provider: z.string().optional(),
  model_name: z.string().optional(),
  upstream_artifact_ref: z.string().nullable().optional(),
  output_artifact_ref: z.string().min(1),
  input_record_ids: z.array(z.string()),
  latency_ms: z.number().nonnegative(),
  prompt_tokens: z.number().int().nonnegative().nullable().optional(),
  completion_tokens: z.number().int().nonnegative().nullable().optional(),
  retry_count: z.number().int().nonnegative(),
  verifier_summary: VerifierSummarySchema,
  status: z.enum(['SUCCESS', 'DEGRADED', 'FAILED']),
  error_message: z.string().nullable().optional(),
  raw_output_preview: z.unknown().optional(),
  created_at: z.string(),
});

export const WorkspaceStateRowSchema = z.object({
  workspace_id: z.string().min(1),
  active_role: WorkbenchRoleSchema,
  active_opp_id: z.string().min(1),
  last_change_id: z.string().nullable(),
  clock_mode: WorkspaceClockModeSchema.default('demo'),
  resolved_claim_ids: z.array(z.string()).default([]),
  completed_map_step_ids: z.array(z.string()).default([]),
  created_at: z.string(),
  updated_at: z.string(),
});

// ==================== 3. 快照导入导出 Schema ====================

export const DealTruthSnapshotV1Schema = z.object({
  schema_version: z.literal('1.0'),
  seed_fingerprint_sha256: z.string().min(8),
  exported_at: z.string(),
  workspace_state: WorkspaceStateRowSchema,
  ingested_records: z.array(IngestedRecordSchema),
  audit_dossiers: z.array(AuditDossierSchema),
  playbooks: z.array(ActionablePlaybookSchema),
  colleague_tasks: z.array(ColleagueTaskSchema),
  change_events: z.array(ChangeImpactReportSchema),
  progression_records: z.array(ProgressionRecordSchema),
  execution_traces: z.array(AgentExecutionTraceSchema),
});

// ==================== 4. API 入参 Schema ====================

export const WorkspacePrefsPatchSchema = z
  .object({
    active_role: WorkbenchRoleSchema.optional(),
    active_opp_id: z.string().min(1).optional(),
    clock_mode: WorkspaceClockModeSchema.optional(),
    resolved_claim_ids: z.array(z.string().min(1)).optional(),
    completed_map_step_ids: z.array(z.string().min(1)).optional(),
  })
  .refine(
    (v) =>
      v.active_role !== undefined ||
      v.active_opp_id !== undefined ||
      v.clock_mode !== undefined ||
      v.resolved_claim_ids !== undefined ||
      v.completed_map_step_ids !== undefined,
    {
      message:
        '至少需要提供 active_role、active_opp_id、clock_mode、resolved_claim_ids 或 completed_map_step_ids 中的一项',
    }
  );

export const PlaybookModulesPatchSchema = z.object({
  playbook_id: z.string().min(1).optional(),
  opportunity_id: z.string().min(1).default('OPP-101'),
  updates: z
    .array(
      z.object({
        module_id: DeliverableIdSchema,
        title: z.string().min(1).optional(),
        content_md: z.string().min(1),
        depends_on_premises: z.array(PremiseIdSchema).min(1).optional(),
        depends_on_claim_ids: z.array(z.string()).optional(),
        capability_guardrails: z.array(z.string()).optional(),
        source_refs: z.array(SourceCitationRefSchema).optional(),
      })
    )
    .default([]),
  add_modules: z
    .array(
      z.object({
        module_id: DeliverableIdSchema,
        title: z.string().min(1),
        content_md: z.string().min(1),
        depends_on_premises: z.array(PremiseIdSchema).min(1),
        depends_on_claim_ids: z.array(z.string()).default([]),
        capability_guardrails: z.array(z.string()).default([]),
        source_refs: z.array(SourceCitationRefSchema).default([]),
      })
    )
    .default([]),
});

export const CreateTasksRequestSchema = z.object({
  opportunity_id: z.string().min(1).default('OPP-101'),
  /** 为 true 时直接签发（DRAFT -> ASSIGNED），否则可存为草稿 */
  publish: z.boolean().default(true),
  tasks: z
    .array(
      z.object({
        task_id: z.string().min(1).optional(),
        opportunity_id: z.string().min(1).optional(),
        title: z.string().min(1),
        deliverable: z.string().min(1),
        assignee_id: InternalAssigneeIdSchema,
        due_at: z.string().min(1),
        dependencies: z.array(z.string()).default([]),
        linked_module_ids: z.array(DeliverableIdSchema).default([]),
        depends_on_premises: z.array(PremiseIdSchema).default([]),
        status: z
          .enum(['DRAFT', 'ASSIGNED', 'CONFIRMED', 'NEEDS_RECONFIRM', 'BLOCKED'])
          .optional(),
      })
    )
    .min(1),
});

export const PatchTaskRequestSchema = z.object({
  acting_role: WorkbenchRoleSchema.optional(),
  status: z.enum(['DRAFT', 'ASSIGNED', 'CONFIRMED', 'NEEDS_RECONFIRM', 'BLOCKED']).optional(),
  colleague_feedback: z.string().nullable().optional(),
  deliverable: z.string().min(1).optional(),
  due_at: z.string().min(1).optional(),
  dependencies: z.array(z.string()).optional(),
  assignee_id: InternalAssigneeIdSchema.optional(),
  reconfirm_reason: z.string().nullable().optional(),
});

export const CreateProgressionRequestSchema = z.object({
  opportunity_id: z.string().min(1).default('OPP-101'),
  recorded_by_role: WorkbenchRoleSchema.default('S-01'),
  claimed_stage: TruthStageSchema,
  progression_proof_type: ProgressionProofTypeSchema,
  summary: z.string().min(1, '请填写实际发生的推进事实'),
  proof_ref_id: z.string().min(1, '必须绑定原始记录、ING-* 或凭据编号'),
  po_number_checked: z.string().nullable().optional(),
  client_confirmer: z.string().nullable().optional(),
});

// ==================== 5. LLM Structured Outputs Schema（供 ai-engine 共用） ====================

export const Agent2PlaybookLlmOutputSchema = z.object({
  deliverable_modules: z
    .array(
      z.object({
        module_id: DeliverableIdSchema,
        title: z.string().min(1),
        content_md: z.string().min(1),
        depends_on_premises: z.array(PremiseIdSchema).min(1),
        depends_on_claim_ids: z.array(z.string()).default([]),
        capability_guardrails: z.array(z.string()).default([]),
        source_refs: z.array(
          z.object({
            record_id: z.string().min(1),
            quote_excerpt: z.string().min(1),
          })
        ),
      })
    )
    .min(1),
  colleague_tasks: z
    .array(
      z.object({
        title: z.string().min(1),
        deliverable: z.string().min(1),
        assignee_id: InternalAssigneeIdSchema,
        due_at: z.string().min(1),
        dependencies: z.array(z.string()).default([]),
        linked_module_ids: z.array(DeliverableIdSchema).default([]),
        depends_on_premises: z.array(PremiseIdSchema).default([]),
      })
    )
    .min(1),
  client_outreach_draft: ClientOutreachDraftSchema.optional(),
  mutual_action_plan: z.array(MutualActionPlanStepSchema).optional(),
});

export const Agent3ChangeLlmOutputSchema = z.object({
  routing: z.object({
    target_opportunity_id: z.string().min(1),
    confidence: z.coerce.number().min(0).max(1),
    decision: z.enum(['MATCHED_CURRENT', 'CROSS_OPP_BLOCKED', 'AMBIGUOUS_NEED_CONFIRM']),
    matched_signals: z.array(z.string()),
    cross_deal_warning: z.string().nullable().optional(),
    rationale: z.string().min(1),
  }),
  affected_premises: z.array(PremiseIdSchema),
  progression_gate_alert: z
    .object({
      triggered: z.boolean(),
      attempted_stage: TruthStageSchema,
      enforced_stage: TruthStageSchema,
      reason: z.string(),
    })
    .nullable()
    .optional(),
  invalidated_drafts: z
    .array(
      z.object({
        target_id: DeliverableIdSchema,
        reason: z.string().min(1),
        proposed_after_text: z.string().min(1),
        hidden_conflict_alert: z.string().nullable().optional(),
      })
    )
    .default([]),
  needs_reconfirm_notes: z
    .array(
      z.object({
        assignee_id: z.string().min(1),
        why_affected: z.string().min(1),
        waiting_for_result: z.string().min(1),
        suggested_due_at: z.string().min(1),
      })
    )
    .default([]),
  client_waiting_items: z
    .array(
      z.object({
        person_id: z.preprocess(
          (val) => (typeof val === 'string' && val.trim() ? val.trim() : 'CLIENT-PENDING'),
          z.string().min(1)
        ),
        person_name: z.string().min(1),
        role: z.string().min(1),
        waiting_for_result: z.string().min(1),
        due_at: z.string().min(1),
      })
    )
    .default([]),
  still_valid_notes: z
    .array(
      z.object({
        target_id: DeliverableIdSchema,
        why_reusable: z.string().min(1),
      })
    )
    .default([]),
});

export const Agent2PlaybookRequestSchema = z.object({
  opportunity_id: z.string().min(1).default('OPP-101'),
  selected_blocker_ids: z.array(z.string().min(1)).min(1, '请至少勾选 1 项核心卡点'),
  user_custom_instruction: z.string().optional(),
  allowOfflineFallback: z.boolean().optional(),
});

export const Agent3IngestChangeRequestSchema = z.object({
  opportunity_id: z.string().min(1).default('OPP-101'),
  raw_text: z.string().min(4, '请输入新记录正文'),
  speaker_hint: z.string().optional(),
  channel_hint: IngestChannelHintSchema.optional(),
  allowOfflineFallback: z.boolean().optional(),
});

export const ApplyChangeRequestSchema = z.object({
  confirmed_decision: z
    .enum(['MATCHED_CURRENT', 'CROSS_OPP_BLOCKED', 'AMBIGUOUS_NEED_CONFIRM'])
    .optional(),
  confirmed_target_opp_id: z.string().optional(),
  accepted_module_ids: z.array(DeliverableIdSchema).optional(),
  edited_after_texts: z.record(z.string(), z.string()).optional(),
});
