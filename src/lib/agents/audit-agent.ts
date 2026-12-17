import { z } from 'zod';
import {
  getNextSequentialId,
  getRuntimeUniversalRecords,
  resolveWorkspaceNowIso,
  saveAuditDossier,
  saveExecutionTrace,
} from '../db/workspace-repo';
import { polishBackendText } from '../dependency-graph';
import { invokeStructuredLlm } from '../llm/gateway';
import type { ResolvedLlmConfig } from '../llm/providers';
import { EvidenceGradeSchema, PremiseIdSchema, TruthStageSchema } from '../schemas';
import { getSeedRegistry } from '../seed/adapter';
import type {
  AgentExecutionTrace,
  AuditDossier,
  EvidenceClaim,
} from '../types';
import {
  mergeVerifierSummaries,
  verifyClaimsSpeakerGuardR4,
  verifyCompetitorCardsR5,
} from '../verifier/harness';
import { buildAgent1AuditPrompts } from './prompts';

const Agent1LiveAuditLlmSchema = z.object({
  truth_stage: TruthStageSchema,
  inflation_reasons: z.array(z.string().min(1)).min(1),
  claims: z
    .array(
      z.object({
        claim_id: z.string().min(1),
        premise_id: PremiseIdSchema,
        statement: z.string().min(1),
        evidence_grade: EvidenceGradeSchema,
        relay_chain: z.array(z.string()).optional(),
        action_constraint: z.string().optional(),
        is_cross_deal_boundary: z.boolean().optional(),
        source_refs: z
          .array(
            z.object({
              record_id: z.string().min(1),
              quote_excerpt: z.string().min(1),
            })
          )
          .min(1),
      })
    )
    .min(5),
});

export interface RunAuditAgentResult {
  dossier: AuditDossier;
  trace: AgentExecutionTrace;
}

/**
 * Agent 1（实证侦察官）：支持确定性基线秒开，以及可选 Live LLM 全量重审（必过 R1~R5 校验器）
 */
export async function runAuditAgent(params: {
  workspaceId: string;
  opportunityId?: string;
  mode?: 'baseline' | 'live_llm';
  llmConfig: ResolvedLlmConfig;
  signal?: AbortSignal;
}): Promise<RunAuditAgentResult> {
  const { workspaceId, opportunityId = 'OPP-101', mode = 'baseline', llmConfig, signal } = params;
  const seed = getSeedRegistry();

  if (mode === 'baseline') {
    const trace: AgentExecutionTrace = {
      ...seed.opp101BaselineTrace,
      workspace_id: workspaceId,
    };
    return {
      dossier: seed.opp101BaselineDossier,
      trace,
    };
  }

  const runtimeRecords = await getRuntimeUniversalRecords(workspaceId);
  const { systemPrompt, userPrompt, inputRecordIds } = buildAgent1AuditPrompts({
    universalRecords: runtimeRecords,
  });

  const baseline = seed.opp101BaselineDossier;

  const llmResult = await invokeStructuredLlm({
    workspaceId,
    systemPrompt,
    userPrompt,
    schema: Agent1LiveAuditLlmSchema,
    config: llmConfig,
    signal,
    offlineFallbackGenerator: () => ({
      truth_stage: baseline.truth_stage,
      inflation_reasons: baseline.crm_stage_inflation_alert.reasons,
      claims: baseline.claims.map((c) => ({
        claim_id: c.claim_id,
        premise_id: c.premise_id,
        statement: c.statement,
        evidence_grade: c.evidence_grade,
        relay_chain: c.relay_chain,
        action_constraint: c.action_constraint,
        is_cross_deal_boundary: c.is_cross_deal_boundary,
        source_refs: c.source_refs.map((r) => ({
          record_id: r.record_id,
          quote_excerpt: r.quote_excerpt,
        })),
      })),
    }),
  });

  const now = await resolveWorkspaceNowIso(workspaceId);
  const rawClaims: EvidenceClaim[] = llmResult.data.claims.map((c, idx) => ({
    claim_id: c.claim_id || `E-${String(idx + 1).padStart(2, '0')}`,
    premise_id: c.premise_id,
    statement: polishBackendText(c.statement),
    evidence_grade: c.evidence_grade,
    relay_chain: c.relay_chain?.map((r) => polishBackendText(r)),
    action_constraint: c.action_constraint ? polishBackendText(c.action_constraint) : undefined,
    is_cross_deal_boundary: c.is_cross_deal_boundary,
    source_refs: c.source_refs.map((r) => ({
      record_id: r.record_id,
      source_kind: runtimeRecords[r.record_id]?.kind ?? 'feishu_message',
      quote_excerpt: r.quote_excerpt,
    })),
    detected_at: now,
  }));

  // 强制执行 R1~R4 校验与发言人三态降级护栏
  const verifiedClaimsRes = verifyClaimsSpeakerGuardR4({
    claims: rawClaims,
    universalRecords: runtimeRecords,
    targetOpportunityId: opportunityId,
  });

  // 保留经过 R5 校验的双轨竞品卡
  const verifiedCompRes = verifyCompetitorCardsR5(baseline.competitor_cards, runtimeRecords);
  const verifierSummary = mergeVerifierSummaries([
    verifiedClaimsRes.summary,
    verifiedCompRes.summary,
  ]);

  const [dossierId, traceId] = await Promise.all([
    getNextSequentialId(workspaceId, 'DOS'),
    getNextSequentialId(workspaceId, 'TRC'),
  ]);

  const dossier: AuditDossier = {
    dossier_id: dossierId,
    opportunity_id: opportunityId,
    snapshot_at: now,
    // 防乐观护栏：若无新正式凭据，OPP-101 真实水位最高锁定在 S2
    truth_stage:
      llmResult.data.truth_stage === 'S1' || llmResult.data.truth_stage === 'S2'
        ? llmResult.data.truth_stage
        : 'S2',
    crm_stage_inflation_alert: {
      ...baseline.crm_stage_inflation_alert,
      reasons: llmResult.data.inflation_reasons.map((r) => polishBackendText(r)),
    },
    claims: verifiedClaimsRes.claims.filter((c) => c.source_refs.length > 0),
    blockers: baseline.blockers,
    competitor_cards: verifiedCompRes.cards,
    cross_deal_guards: baseline.cross_deal_guards,
    trace_id: traceId,
  };

  const trace: AgentExecutionTrace = {
    trace_id: traceId,
    workspace_id: workspaceId,
    agent_role: 'evidence_auditor',
    execution_mode: llmResult.executionMode,
    provider: llmResult.provider,
    model_name: llmResult.modelName,
    upstream_artifact_ref: 'seed-raw.json (156+ UniversalRecordIndex)',
    output_artifact_ref: dossier.dossier_id,
    input_record_ids: inputRecordIds,
    latency_ms: llmResult.latencyMs,
    prompt_tokens: llmResult.promptTokens,
    completion_tokens: llmResult.completionTokens,
    retry_count: llmResult.retryCount,
    verifier_summary: verifierSummary,
    status: llmResult.status,
    error_message: llmResult.errorMessage ?? null,
    raw_output_preview: {
      claims_count: dossier.claims.length,
      truth_stage: dossier.truth_stage,
      r4_downgrades: verifierSummary.grade_downgrades,
    },
    created_at: now,
  };

  await Promise.all([
    saveAuditDossier(workspaceId, dossier),
    saveExecutionTrace(workspaceId, trace),
  ]);

  return { dossier, trace };
}
