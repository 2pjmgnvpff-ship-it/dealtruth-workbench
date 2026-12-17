import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate verification DB to OS temp dir so project ./data/workbench.db remains clean
const tempDbFile = path.join(os.tmpdir(), `dealtruth-verify-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${tempDbFile}`;

import { POST as progressionPost } from '../src/app/api/progression/route';
import { POST as tasksPost } from '../src/app/api/tasks/route';
import { PATCH as taskPatch } from '../src/app/api/tasks/[taskId]/route';
import { PATCH as playbookModulesPatch } from '../src/app/api/playbook/modules/route';
import { GET as bootstrapGet } from '../src/app/api/workspace/bootstrap/route';
import { GET as snapshotGet, POST as snapshotPost } from '../src/app/api/workspace/snapshot/route';
import { POST as resetPost } from '../src/app/api/workspace/reset/route';
import {
  applyChangeEventTransaction,
  getNextSequentialId,
  getWorkspaceBootstrap,
  saveIngestedRecord,
  updateWorkspacePrefs,
} from '../src/lib/db/workspace-repo';
import {
  CROSS_OPP_ISOLATION_GATE,
  DELIVERABLE_TO_GATE,
  PREMISE_TO_DELIVERABLES,
  computeExpectedAffectedDeliverables,
  evaluateDeterministicRoutingSignals,
} from '../src/lib/dependency-graph';
import { DealTruthSnapshotV1Schema } from '../src/lib/schemas';
import { getSeedRegistry } from '../src/lib/seed/adapter';
import type { ChangeImpactReport } from '../src/lib/types';

async function main() {
  console.log('=== 1. Verifying SeedRegistry & 156 Universal Anchors ===');
  const seed = getSeedRegistry();
  assert.equal(seed.rawIndexCount, 137, 'rawIndexCount must be 137');
  assert.equal(seed.extensionIndexCount, 19, 'extensionIndexCount must be 19');
  assert.equal(seed.totalIndexCount, 156, 'totalIndexCount must be 156');
  assert.equal(seed.universalIndex.size, 156, 'universalIndex map size must be 156');

  for (const requiredId of [
    'ACC-001',
    'ACC-009',
    'OPP-101',
    'OPP-110',
    'A-101-02',
    'Q-101-R1',
    'F-008',
    'M-012',
    'M-017',
    'MTG-001',
    'MTG-001-S03',
    'KB-SPEC-01',
    'KB-SPEC-09',
    'CS-01',
    'CS-04',
    'COMP-LF-01',
    'COMP-LF-06',
  ]) {
    assert.ok(seed.universalIndex.has(requiredId), `Missing anchor ${requiredId}`);
  }
  console.log(`PASS: 137 raw + 19 ext = 156 anchors verified (sha256=${seed.seedFingerprintSha256.slice(0, 12)})`);

  console.log('=== 2. Verifying All 6 JSON Pitfall Defenses ===');
  // Pitfall 1: Discriminated contacts & missing C-08/C-09
  assert.equal(seed.customerContacts.length, 23);
  assert.equal(seed.internalColleagues.length, 5);
  assert.equal(seed.contactsById.has('C-08'), false);
  assert.equal(seed.contactsById.has('C-09'), false);

  // Pitfall 2: ACC-001 owner S-01 vs OPP-102 owner S-05
  const opp101Summary = seed.portfolioSummaries.find((o) => o.opportunity_id === 'OPP-101')!;
  const opp102Summary = seed.portfolioSummaries.find((o) => o.opportunity_id === 'OPP-102')!;
  assert.equal(opp101Summary.owner_mismatch_with_account, false);
  assert.equal(opp102Summary.owner_mismatch_with_account, true);

  // Pitfall 3: G-02 multi-opp chat flag
  const g02 = seed.chatsById.get('G-02')!;
  assert.equal(g02.is_multi_opp_chat, true);
  assert.equal(g02.is_internal_chat, true);
  assert.equal(seed.chatsById.get('G-01')!.is_multi_opp_chat, false);

  // Pitfall 4: StakeholderCoverageIndex (C-06, C-07, C-21 GHOST_UNREACHED; C-04 RELAYED_ONLY; C-05 cross-deal)
  const opp101Cov = seed.stakeholderCoverageByOpp.get('OPP-101')!;
  const covMap101 = new Map(opp101Cov.map((c) => [c.contact_id, c]));
  assert.equal(covMap101.get('C-06')?.engagement_status, 'GHOST_UNREACHED');
  assert.equal(covMap101.get('C-07')?.engagement_status, 'GHOST_UNREACHED');
  assert.equal(covMap101.get('C-04')?.engagement_status, 'RELAYED_ONLY');
  assert.equal(covMap101.get('C-05')?.in_primary_contacts, false);
  assert.equal(covMap101.get('C-05')?.is_cross_deal, true);

  const opp108Cov = seed.stakeholderCoverageByOpp.get('OPP-108')!;
  assert.equal(
    opp108Cov.find((c) => c.contact_id === 'C-21')?.engagement_status,
    'GHOST_UNREACHED'
  );

  // Pitfall 5: F-008 relayed dirty data & F-007 retroactive message link
  assert.equal(seed.followupsById.size, 28);
  for (const f of seed.followupsById.values()) {
    assert.equal(f.is_secondhand_crm_log, true);
  }
  assert.ok(seed.followupsById.get('F-008')?.relayed_participant_warning);
  assert.equal(seed.followupsById.get('F-007')?.has_retroactive_message_link, true);

  // Pitfall 6: Pipeline totals, formal quotes, close commitments
  const totalPipeline = seed.portfolioSummaries.reduce((s, o) => s + o.amount_cny, 0);
  assert.equal(totalPipeline, 2972000);
  assert.equal(seed.portfolioSummaries.filter((o) => o.has_formal_quote).length, 3);
  assert.equal(seed.portfolioSummaries.filter((o) => o.quote_accepted).length, 0);
  assert.equal(seed.portfolioSummaries.filter((o) => o.has_client_close_commitment).length, 0);
  assert.equal(opp101Summary.days_to_expected_close, 12);
  console.log('PASS: All 6 JSON pitfall defenses verified');

  console.log('=== 3. Verifying OPP-101 Baseline AuditDossier & DAG ===');
  assert.equal(seed.opp101BaselineDossier.claims.length, 17);
  assert.equal(seed.opp101BaselineDossier.blockers.length, 5);
  assert.equal(seed.opp101BaselineDossier.competitor_cards.length, 2);
  assert.equal(seed.opp101BaselineDossier.cross_deal_guards.length, 1);
  assert.equal(DELIVERABLE_TO_GATE.D7, 'G_AE');
  assert.equal(CROSS_OPP_ISOLATION_GATE, 'G_ISO');
  assert.deepEqual(PREMISE_TO_DELIVERABLES.P1, ['D2', 'D4', 'D5']);
  assert.deepEqual(computeExpectedAffectedDeliverables(['P1', 'P2', 'P7']), ['D2', 'D3', 'D4', 'D5', 'D7']);

  const scen1 = seed.stressScenariosExt.scenarios[0];
  const scen2 = seed.stressScenariosExt.scenarios[1];
  const route1 = evaluateDeterministicRoutingSignals(scen1.raw_text, scen1.channel_hint, scen1.speaker_hint);
  const route2 = evaluateDeterministicRoutingSignals(scen2.raw_text, scen2.channel_hint, scen2.speaker_hint);
  assert.equal(route1.suggestedTargetOppId, 'OPP-101');
  assert.equal(route1.suggestedDecision, 'MATCHED_CURRENT');
  assert.equal(route2.suggestedTargetOppId, 'OPP-102');
  assert.equal(route2.suggestedDecision, 'CROSS_OPP_BLOCKED');
  console.log('PASS: Baseline dossier (17 claims, 5 blockers) and DAG routing verified');

  console.log('=== 4. Verifying SQLite/libSQL Persistence, API Routes, Gate 4 & Snapshot Round-Trip ===');
  const wsA = 'ws_verify_alpha01';
  const wsB = 'ws_verify_beta02';

  // Bootstrap A via route handler
  const bootResA = await bootstrapGet(new Request(`http://localhost:3000/api/workspace/bootstrap?ws=${wsA}`));
  assert.equal(bootResA.status, 200);
  const bootJsonA = await bootResA.json();
  assert.equal(bootJsonA.workspace.workspace_id, wsA);
  assert.equal(bootJsonA.portfolio_kpis.total_pipeline_cny, 2972000);
  assert.equal(Object.keys(bootJsonA.universal_records).length, 156);

  // Update prefs
  await updateWorkspacePrefs(wsA, { active_role: 'S-03', active_opp_id: 'OPP-101' });

  // Gate 2 manual playbook edit via API route
  const pbRes = await playbookModulesPatch(
    new Request(`http://localhost:3000/api/playbook/modules?ws=${wsA}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        add_modules: [
          {
            module_id: 'D2',
            title: '六环数据流与两周纠偏方案',
            content_md: '林乔人工修订稿：Phase 1 获批脱敏样本走标准托管两周出报告，Phase 2 客户侧另行书面确认。',
            depends_on_premises: ['P1', 'P2'],
            depends_on_claim_ids: ['E-08', 'E-09'],
            capability_guardrails: ['KB-SPEC-08', 'KB-SPEC-09'],
            source_refs: [],
          },
        ],
      }),
    })
  );
  assert.equal(pbRes.status, 200);
  const pbJson = await pbRes.json();
  assert.equal(pbJson.playbook.deliverable_modules[0].user_edited, true);

  // Gate 2 tasks publish & colleague feedback patch
  const tskRes = await tasksPost(
    new Request(`http://localhost:3000/api/tasks?ws=${wsA}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        publish: true,
        tasks: [
          {
            title: '补齐六环数据流并确认托管两周排期',
            deliverable: '修订版 A-101-02 六环数据流图',
            assignee_id: 'S-03',
            due_at: '2026-11-19 12:00',
            dependencies: ['客户确认脱敏样本'],
            linked_module_ids: ['D2'],
            depends_on_premises: ['P1', 'P2'],
          },
        ],
      }),
    })
  );
  assert.equal(tskRes.status, 200);
  const tskJson = await tskRes.json();
  const createdTaskId = tskJson.upserted[0].task_id;
  assert.equal(createdTaskId, 'TSK-001');

  const patchTaskRes = await taskPatch(
    new Request(`http://localhost:3000/api/tasks/${createdTaskId}?ws=${wsA}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'CONFIRMED',
        colleague_feedback: '邱时确认：仅标准托管两周，客户侧须单另评估。',
      }),
    }),
    { params: Promise.resolve({ taskId: createdTaskId }) }
  );
  assert.equal(patchTaskRes.status, 200);
  const patchedTask = (await patchTaskRes.json()).task;
  assert.equal(patchedTask.status, 'CONFIRMED');

  // Ingest + ChangeEvent transaction & Recovery Banner check
  const ingId = await getNextSequentialId(wsA, 'ING');
  assert.equal(ingId, 'ING-001');
  const ingRec = await saveIngestedRecord(wsA, {
    record_id: ingId,
    raw_text: scen1.raw_text,
    speaker_hint: scen1.speaker_hint,
    channel_hint: scen1.channel_hint,
    ingested_at: new Date().toISOString(),
    routed_opportunity_id: 'OPP-101',
  });
  const chgId = await getNextSequentialId(wsA, 'CHG');
  assert.equal(chgId, 'CHG-001');
  const mockChange: ChangeImpactReport = {
    change_id: chgId,
    raw_record: ingRec,
    routing: {
      target_opportunity_id: 'OPP-101',
      confidence: 0.96,
      decision: 'MATCHED_CURRENT',
      matched_signals: ['唐问溪', '纯离线'],
      rationale: '命中安全负责人唐问溪与内网离线需求',
    },
    affected_premises: ['P1', 'P2', 'P7'],
    impact_matrix: {
      invalidated: [
        {
          target_id: 'D2',
          title: '六环数据流与两周纠偏方案',
          reason: '客户要求全离线内网部署，托管两周方案失效',
          before_text: pbJson.playbook.deliverable_modules[0].content_md,
          before_text_source: 'DB_USER_EDITED',
          proposed_after_text: '切换全内网离线拓扑并请邱时书面评估全离线兼容性。',
        },
      ],
      unplanned_risk_alerts: [],
      needs_reconfirm: [
        {
          task_id: createdTaskId,
          assignee_id: 'S-03',
          assignee_name: '邱时',
          assignee_role: '交付经理',
          why_affected: 'D2 受 P1/P2 变动失效',
          waiting_for_result: '书面确认全离线兼容性与 180 天审计联动范围',
          suggested_due_at: '2026-11-20 18:00',
        },
      ],
      still_valid: [],
    },
    waiting_on_board: [],
    change_event_created_at: new Date().toISOString(),
    impact_reviewed_at: new Date().toISOString(),
    applied_status: 'APPLIED',
    trace_id: 'TRC-TEST-001',
  };

  await applyChangeEventTransaction(wsA, {
    updatedReport: mockChange,
    updatedTasks: [
      {
        ...patchedTask,
        status: 'NEEDS_RECONFIRM',
        linked_change_id: chgId,
        reconfirm_reason: '受 CHG-001 全离线升级波及',
      },
    ],
    setLastChangeId: true,
  });

  // Gate 4 Progression test: Scenario 5 verbal attempt to jump to S5 -> MUST downgrade to S1!
  const progBadRes = await progressionPost(
    new Request(`http://localhost:3000/api/progression?ws=${wsA}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        recorded_by_role: 'S-01',
        claimed_stage: 'S5',
        progression_proof_type: 'verbal_intent',
        summary: '沈澄微信跟我说郁总口头说基本就定我们了，按 35 万口头对齐准备改商务签约',
        proof_ref_id: 'F-008',
        po_number_checked: 'PR-STORE-19',
        client_confirmer: '沈澄转述',
      }),
    })
  );
  assert.equal(progBadRes.status, 200);
  const progBad = await progBadRes.json();
  assert.equal(progBad.gate_passed, false);
  assert.equal(progBad.record.verified_stage, 'S1');
  assert.ok(progBad.downgrade_reason?.includes('PR-STORE-19'));

  // Gate 4 valid S5 with PR-TECH-06 & formal receipt
  const progGoodRes = await progressionPost(
    new Request(`http://localhost:3000/api/progression?ws=${wsA}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        recorded_by_role: 'S-01',
        claimed_stage: 'S5',
        progression_proof_type: 'formal_receipt',
        summary: '远岚企业技术部正式采购单与盖章合同已归档',
        proof_ref_id: 'PROOF-PO-TECH-06',
        po_number_checked: 'PR-TECH-06',
        client_confirmer: '顾苒 (C-04)',
      }),
    })
  );
  assert.equal(progGoodRes.status, 200);
  const progGood = await progGoodRes.json();
  assert.equal(progGood.gate_passed, true);
  assert.equal(progGood.record.verified_stage, 'S5');

  // Verify isolation with wsB
  const bootB = await getWorkspaceBootstrap(wsB);
  assert.equal(bootB.current_playbook, null);
  assert.equal(bootB.colleague_tasks.length, 0);
  assert.equal(bootB.change_events.length, 0);
  assert.equal(bootB.recovery_banner, null);

  // Snapshot Export -> Reset -> Import Round-Trip
  const exportRes = await snapshotGet(new Request(`http://localhost:3000/api/workspace/snapshot?ws=${wsA}`));
  assert.equal(exportRes.status, 200);
  const exportedSnap = await exportRes.json();
  const parsedSnap = DealTruthSnapshotV1Schema.parse(exportedSnap);
  assert.equal(parsedSnap.change_events.length, 1);
  assert.equal(parsedSnap.progression_records.length, 2);

  const resetRes = await resetPost(new Request(`http://localhost:3000/api/workspace/reset?ws=${wsA}`, { method: 'POST' }));
  assert.equal(resetRes.status, 200);
  const afterReset = (await resetRes.json()).bootstrap;
  assert.equal(afterReset.current_playbook, null);
  assert.equal(afterReset.change_events.length, 0);
  assert.equal(afterReset.recovery_banner, null);

  const importRes = await snapshotPost(
    new Request(`http://localhost:3000/api/workspace/snapshot?ws=${wsA}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(exportedSnap),
    })
  );
  assert.equal(importRes.status, 200);
  const afterImport = (await importRes.json()).bootstrap;
  assert.equal(afterImport.workspace.active_role, 'S-03');
  assert.equal(afterImport.current_playbook?.deliverable_modules[0].user_edited, true);
  assert.equal(afterImport.colleague_tasks[0].status, 'NEEDS_RECONFIRM');
  assert.equal(afterImport.recovery_banner?.change_id, 'CHG-001');
  assert.equal(afterImport.progression_records.length, 2);
  assert.ok(afterImport.universal_records['ING-001'], 'Runtime ING-001 must be indexed');

  console.log('PASS: Persistence, API routes, Gate 4 enforcement, ws isolation, and snapshot round-trip 100% verified!');
}

main()
  .then(() => {
    try {
      if (fs.existsSync(tempDbFile)) fs.unlinkSync(tempDbFile);
    } catch {
      // ignore cleanup error
    }
    console.log('\nALL CORE-PLATFORM CHECKS PASSED ✅');
  })
  .catch((err) => {
    console.error('VERIFICATION FAILED:', err);
    try {
      if (fs.existsSync(tempDbFile)) fs.unlinkSync(tempDbFile);
    } catch {
      // ignore
    }
    process.exit(1);
  });
