import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  getNextSequentialId,
  getRuntimeUniversalRecords,
  listProgressionRecords,
  resolveWorkspaceIdFromRequest,
  resolveWorkspaceNowIso,
  saveProgressionRecord,
} from '@/lib/db/workspace-repo';
import { CreateProgressionRequestSchema } from '@/lib/schemas';
import { getSeedRegistry } from '@/lib/seed/adapter';
import type { ProgressionProofType, ProgressionRecord, TruthStage } from '@/lib/types';

export const dynamic = 'force-dynamic';

const STAGE_ORDER: Record<TruthStage, number> = {
  S1: 1,
  S2: 2,
  S3: 3,
  S4: 4,
  S5: 5,
};

const PROOF_MAX_STAGE: Record<ProgressionProofType, TruthStage> = {
  verbal_intent: 'S1',
  draft_pending: 'S2',
  committed_next_step: 'S3',
  poc_formal_acceptance: 'S4',
  formal_receipt: 'S5',
};

const VERBAL_OR_RELAY_PATTERN =
  /(微信跟我说|口头说|口头对齐|转述|未过会|还没定|尚未正式批|别把我这句写成生产环境批准|先别把\s*120\s*条写成我承诺给|不保证这\s*60\s*条|还不算审批结果)/;

export async function GET(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const url = new URL(req.url);
    const opportunity_id = url.searchParams.get('opportunity_id') ?? undefined;
    const records = await listProgressionRecords(workspaceId, opportunity_id);
    const res = NextResponse.json({ records }, { status: 200 });
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取推进账本失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const body = await req.json();
    const parsed = CreateProgressionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '推进登记参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const seed = getSeedRegistry();
    const opp = seed.opportunitiesById.get(input.opportunity_id);
    if (!opp) {
      return NextResponse.json({ error: `未知商机编号 ${input.opportunity_id}` }, { status: 400 });
    }

    const runtimeRecords = await getRuntimeUniversalRecords(workspaceId);
    const proofItem = runtimeRecords[input.proof_ref_id];

    const reasons: string[] = [];
    let verifiedStage: TruthStage = input.claimed_stage;
    let enforcedProofType: ProgressionProofType = input.progression_proof_type;

    const maxStageByProofType = PROOF_MAX_STAGE[input.progression_proof_type];

    // 规则 1：凭据类型不能低于目标阶段要求
    if (STAGE_ORDER[input.claimed_stage] > STAGE_ORDER[maxStageByProofType]) {
      reasons.push(
        `凭据类型「${input.progression_proof_type}」最高仅支撑 ${maxStageByProofType}，无法越级升至 ${input.claimed_stage}。`
      );
      verifiedStage = maxStageByProofType;
    }

    // 规则 2：核验引用的原文记录是否跨商机污染或仅为二手/内部/口头转述
    if (proofItem) {
      if (proofItem.opportunity_id && proofItem.opportunity_id !== input.opportunity_id) {
        reasons.push(
          `跨商机凭据污染拦截：${proofItem.record_id} 归属 ${proofItem.opportunity_id}，严禁用于 ${input.opportunity_id} 升阶。`
        );
        verifiedStage = 'S1';
        enforcedProofType = 'verbal_intent';
      } else if (STAGE_ORDER[input.claimed_stage] >= 3) {
        const textCheckTarget = `${proofItem.raw_text} ${input.summary}`;
        const isSecondhandOrInternal =
          proofItem.is_secondhand_crm_log ||
          proofItem.is_internal_chat ||
          proofItem.speaker_side === '衡准' ||
          VERBAL_OR_RELAY_PATTERN.test(textCheckTarget);

        if (isSecondhandOrInternal) {
          reasons.push(
            `凭据 ${proofItem.record_id} 属于二手转述/内部群消息/未过会口头表态，不满足 ${input.claimed_stage} 所需的一手客户书面凭据硬门禁。`
          );
          verifiedStage = input.progression_proof_type === 'draft_pending' ? 'S2' : 'S1';
          enforcedProofType = verifiedStage === 'S2' ? 'draft_pending' : 'verbal_intent';
        }
      }
    } else if (STAGE_ORDER[input.claimed_stage] >= 3) {
      // 未在 156+ 索引中找到的编号，仅允许规范的外部正式凭据编号（如 PROOF-*, PO-*, CONTRACT-*），且若摘要含口头转述仍拦截
      const isFormalExternalRef = /^(PROOF|PO|CONTRACT|ACCEPT)-/i.test(input.proof_ref_id);
      if (!isFormalExternalRef) {
        reasons.push(
          `凭据编号「${input.proof_ref_id}」不在当前 156+ 原文索引中，且非正式凭据前缀（PROOF-/PO-/CONTRACT-/ACCEPT-），无法通过 ${input.claimed_stage} 门禁。`
        );
        verifiedStage = input.progression_proof_type === 'draft_pending' ? 'S2' : 'S1';
        enforcedProofType = verifiedStage === 'S2' ? 'draft_pending' : 'verbal_intent';
      } else if (VERBAL_OR_RELAY_PATTERN.test(input.summary)) {
        reasons.push(
          `推进摘要包含口头意向/微信转述/未过会表述，门禁强制拒绝升阶至 ${input.claimed_stage}。`
        );
        verifiedStage = 'S1';
        enforcedProofType = 'verbal_intent';
      }
    }

    // 规则 3：S3 / S4 / S5 必须填写客户确认人
    if (STAGE_ORDER[input.claimed_stage] >= 3 && !input.client_confirmer?.trim()) {
      reasons.push(`升阶至 ${input.claimed_stage} 必须指明客户方书面确认人/验收人。`);
      if (STAGE_ORDER[verifiedStage] > 2) {
        verifiedStage = input.progression_proof_type === 'draft_pending' ? 'S2' : 'S1';
      }
    }

    // 规则 4：S5 签约凭据门禁强校验采购号（OPP-101 必须严格匹配 PR-TECH-06，填 PR-STORE-19 触发串线拦截）
    if (input.claimed_stage === 'S5') {
      const poChecked = input.po_number_checked?.trim() ?? '';
      if (!poChecked) {
        reasons.push(
          `进入 S5 签约归档必须核验官方采购立项号（${opp.opportunity_id} 应为 ${opp.po_request_id}），当前缺失。`
        );
        if (STAGE_ORDER[verifiedStage] > 2) {
          verifiedStage = input.progression_proof_type === 'draft_pending' ? 'S2' : 'S1';
        }
      } else if (poChecked.toUpperCase() !== opp.po_request_id.toUpperCase()) {
        const siblingOpp = Array.from(seed.opportunitiesById.values()).find(
          (o) => o.po_request_id.toUpperCase() === poChecked.toUpperCase()
        );
        reasons.push(
          siblingOpp
            ? `跨商机采购号冲突拦截：所填「${poChecked}」属于 ${siblingOpp.opportunity_id}（${siblingOpp.name}），与 ${opp.opportunity_id} 官方采购号「${opp.po_request_id}」不一致。`
            : `采购立项号校验失败：所填「${poChecked}」与 ${opp.opportunity_id} 官方采购号「${opp.po_request_id}」不匹配。`
        );
        verifiedStage = input.progression_proof_type === 'draft_pending' ? 'S2' : 'S1';
        enforcedProofType = verifiedStage === 'S2' ? 'draft_pending' : 'verbal_intent';
      }
    }

    const gatePassed = reasons.length === 0 && verifiedStage === input.claimed_stage;
    const downgradeReason = gatePassed ? null : reasons.join(' ');
    const [entryId, recordedAt] = await Promise.all([
      getNextSequentialId(workspaceId, 'PROG'),
      resolveWorkspaceNowIso(workspaceId),
    ]);

    const record: ProgressionRecord = {
      entry_id: entryId,
      opportunity_id: input.opportunity_id,
      recorded_at: recordedAt,
      recorded_by_role: input.recorded_by_role,
      claimed_stage: input.claimed_stage,
      verified_stage: verifiedStage,
      progression_proof_type: enforcedProofType,
      summary: input.summary,
      proof_ref_id: input.proof_ref_id,
      po_number_checked: input.po_number_checked?.trim() || null,
      client_confirmer: input.client_confirmer?.trim() || null,
      gate_passed: gatePassed,
      downgrade_reason: downgradeReason,
    };

    await saveProgressionRecord(workspaceId, record);
    const allRecords = await listProgressionRecords(workspaceId, input.opportunity_id);

    const res = NextResponse.json(
      {
        record,
        gate_passed: gatePassed,
        downgraded: !gatePassed,
        downgrade_reason: downgradeReason,
        records: allRecords,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '登记实事推进失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
