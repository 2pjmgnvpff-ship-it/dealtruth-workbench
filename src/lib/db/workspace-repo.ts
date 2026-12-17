import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { computeChangeReconfirmCounts, polishBackendText } from '../dependency-graph';
import { getSeedRegistry } from '../seed/adapter';
import type {
  ActionablePlaybook,
  AgentExecutionTrace,
  AuditDossier,
  ChangeImpactReport,
  ChangeRecoveryBannerData,
  ColleagueTask,
  DealTruthSnapshotV1,
  DeliverableId,
  DeliverableModule,
  IngestedRecord,
  InternalAssigneeId,
  LlmProviderType,
  LlmRuntimeStatus,
  OpportunityPortfolioSummary,
  PremiseId,
  ProgressionRecord,
  SourceCitationRef,
  TruthStage,
  UniversalRecordItem,
  WorkbenchRole,
  WorkspaceBootstrapPayload,
  WorkspaceClockMode,
  WorkspaceStateRow,
  WorkspaceUiPrefs,
} from '../types';
import { getDb, getLibsqlClient, schema } from './client';

export const WORKSPACE_COOKIE_NAME = 'dt_ws_id';
const WORKSPACE_ID_PATTERN = /^ws_[a-zA-Z0-9_-]{4,32}$/;

const AGY_MODEL_CATALOG: LlmRuntimeStatus['agyModels'] = [
  {
    id: 'gemini-4-hydrogen-low',
    label: 'Gemini 4 Hydrogen (Low · 默认高速)',
    description: '约 5–12 秒返回，结构化 JSON 极稳，适合现场多轮压测',
  },
  {
    id: 'gemini-4-hydrogen-medium',
    label: 'Gemini 4 Hydrogen (Medium · 均衡推理)',
    description: '更深推理力度，适合复杂变更与策略精修',
  },
  {
    id: 'gemini-4-carbon-low',
    label: 'Gemini 4 Carbon (Low · 轻量极速)',
    description: '极低延迟备选通道',
  },
  {
    id: 'gemini-4-neon-low',
    label: 'Gemini 4 Neon (Low · 深度分析)',
    description: '高复杂度场景深度推理',
  },
  {
    id: 'claude-sonnet-5-5-low',
    label: 'Claude Sonnet 5.5 (Low · 跨家族备选)',
    description: 'Anthropic 家族高质量中文长文本策略生成',
  },
];

export function generateWorkspaceId(): string {
  return `ws_${crypto.randomBytes(5).toString('hex')}`;
}

export function isValidWorkspaceId(id: string | null | undefined): id is string {
  return Boolean(id && WORKSPACE_ID_PATTERN.test(id));
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function resolveWorkspaceIdFromRequest(req: Request): {
  workspaceId: string;
  isNew: boolean;
} {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get('ws')?.trim();
  if (isValidWorkspaceId(fromQuery)) {
    return { workspaceId: fromQuery, isNew: false };
  }

  const fromHeader = req.headers.get('x-workspace-id')?.trim();
  if (isValidWorkspaceId(fromHeader)) {
    return { workspaceId: fromHeader, isNew: false };
  }

  const cookies = parseCookieHeader(req.headers.get('cookie'));
  const fromCookie = cookies[WORKSPACE_COOKIE_NAME]?.trim();
  if (isValidWorkspaceId(fromCookie)) {
    return { workspaceId: fromCookie, isNew: false };
  }

  return { workspaceId: generateWorkspaceId(), isNew: true };
}

export function buildWorkspaceSetCookieHeader(workspaceId: string): string {
  return `${WORKSPACE_COOKIE_NAME}=${encodeURIComponent(workspaceId)}; Path=/; Max-Age=2592000; SameSite=Lax`;
}

function sanitizeAgyCliDisplayPath(
  resolvedPath: string,
  fromPathLookup: boolean,
  available: boolean
): string {
  if (!available) return '未检测到本机 CLI';
  if (fromPathLookup) return 'agy (PATH)';
  const homeDir = os.homedir();
  if (resolvedPath === homeDir || resolvedPath.startsWith(homeDir + path.sep)) {
    return `~${resolvedPath.slice(homeDir.length)}`;
  }
  return path.basename(resolvedPath) === 'agy' ? 'agy (自定义路径)' : 'agy (已就绪)';
}

export function detectDefaultLlmStatus(): LlmRuntimeStatus {
  const defaultLocalAgyPath = path.join(os.homedir(), '.local', 'bin', 'agy');
  const configuredPath = process.env.AGY_CLI_PATH?.trim() || defaultLocalAgyPath;
  let resolvedAgyPath = configuredPath;
  let agyAvailable = false;
  let foundFromPath = false;

  if (fs.existsSync(configuredPath)) {
    agyAvailable = true;
  } else {
    const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
    for (const dir of pathEntries) {
      const candidate = path.join(dir, 'agy');
      if (fs.existsSync(candidate)) {
        resolvedAgyPath = candidate;
        agyAvailable = true;
        foundFromPath = true;
        break;
      }
    }
  }

  const safeAgyCliLabel = sanitizeAgyCliDisplayPath(resolvedAgyPath, foundFromPath, agyAvailable);
  const openaiConfigured = Boolean(process.env.DEMO_LLM_API_KEY?.trim());
  const envDefault = process.env.LLM_DEFAULT_PROVIDER?.trim() as LlmProviderType | undefined;
  let defaultProvider: LlmProviderType;
  if (envDefault === 'antigravity-cli' && agyAvailable) {
    defaultProvider = 'antigravity-cli';
  } else if (envDefault === 'openai-compatible' && openaiConfigured) {
    defaultProvider = 'openai-compatible';
  } else if (agyAvailable) {
    defaultProvider = 'antigravity-cli';
  } else {
    defaultProvider = 'openai-compatible';
  }

  return {
    defaultProvider,
    agyAvailable,
    agyCliPath: safeAgyCliLabel,
    agyDefaultModel: process.env.AGY_DEFAULT_MODEL?.trim() || 'gemini-4-hydrogen-low',
    agyModels: AGY_MODEL_CATALOG,
    openaiConfigured,
    openaiDefaultModel: process.env.DEMO_LLM_MODEL?.trim() || 'deepseek-chat',
    openaiBaseUrl: process.env.DEMO_LLM_BASE_URL?.trim() || 'https://api.deepseek.com/v1',
  };
}

// ==================== 1. Workspace 实例管理与演示时钟（Demo Clock） ====================

const DEMO_SNAPSHOT_ISO = '2026-11-18T18:00:00+08:00';
const DEMO_SNAPSHOT_MS = Date.parse(DEMO_SNAPSHOT_ISO);
const DEMO_DAY_CEILING_MS = Date.parse('2026-11-18T23:59:59+08:00');
const DEMO_MIN_STEP_MS = 2 * 60 * 1000;
const DEMO_MAX_ELAPSED_MS = 238 * 60 * 1000;

const demoClockLastMsByWs = new Map<string, number>();

function formatIsoPlus08(epochMs: number): string {
  const shifted = new Date(epochMs + 8 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const h = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  const s = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${y}-${mo}-${d}T${h}:${mi}:${s}+08:00`;
}

function dedupeStringIds(ids: string[] | undefined): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function parseWorkspaceUiPrefs(rawJson: string | null | undefined): WorkspaceUiPrefs {
  const defaults: WorkspaceUiPrefs = {
    clock_mode: 'demo',
    resolved_claim_ids: [],
    completed_map_step_ids: [],
  };
  if (!rawJson) return defaults;
  try {
    const parsed = JSON.parse(rawJson) as Partial<WorkspaceUiPrefs>;
    return {
      clock_mode: parsed.clock_mode === 'realtime' ? 'realtime' : 'demo',
      resolved_claim_ids: dedupeStringIds(parsed.resolved_claim_ids),
      completed_map_step_ids: dedupeStringIds(parsed.completed_map_step_ids),
    };
  } catch {
    return defaults;
  }
}

function serializeWorkspaceUiPrefs(prefs: WorkspaceUiPrefs): string {
  return JSON.stringify({
    clock_mode: prefs.clock_mode === 'realtime' ? 'realtime' : 'demo',
    resolved_claim_ids: dedupeStringIds(prefs.resolved_claim_ids),
    completed_map_step_ids: dedupeStringIds(prefs.completed_map_step_ids),
  });
}

/**
 * 确定性工作区时钟：
 * - clock_mode === 'demo'（默认）：基于快照时刻 2026-11-18T18:00:00+08:00 加上工作区创建后经过时间
 *   （至少 +2 分钟，至多 +240 分钟落至 22:00，单调递增且硬封顶 2026-11-18T23:59:59+08:00），彻底消灭跨月穿越时间戳。
 * - clock_mode === 'realtime'：返回当前真实时间（+08:00 ISO 格式）。
 */
export function getWorkspaceNowIso(
  workspace?: Pick<WorkspaceStateRow, 'workspace_id' | 'clock_mode' | 'created_at'> | null,
  options?: { advance?: boolean }
): string {
  const clockMode: WorkspaceClockMode = workspace?.clock_mode === 'realtime' ? 'realtime' : 'demo';
  if (clockMode === 'realtime') {
    return formatIsoPlus08(Date.now());
  }

  const createdMs = workspace?.created_at ? Date.parse(workspace.created_at) : Date.now();
  const rawElapsedMs = Number.isFinite(createdMs) ? Math.max(0, Date.now() - createdMs) : 0;
  const offsetMs = DEMO_MIN_STEP_MS + Math.min(DEMO_MAX_ELAPSED_MS, rawElapsedMs);
  let targetMs = DEMO_SNAPSHOT_MS + offsetMs;

  const wsKey = workspace?.workspace_id ?? '__default__';
  const prevMs = demoClockLastMsByWs.get(wsKey);
  if (prevMs !== undefined && targetMs <= prevMs) {
    targetMs = options?.advance === false ? prevMs : prevMs + 1000;
  }
  if (targetMs > DEMO_DAY_CEILING_MS) {
    targetMs = DEMO_DAY_CEILING_MS;
  }
  if (options?.advance !== false) {
    demoClockLastMsByWs.set(wsKey, targetMs);
  }
  return formatIsoPlus08(targetMs);
}

export async function resolveWorkspaceNowIso(
  workspaceId: string,
  options?: { advance?: boolean }
): Promise<string> {
  const workspace = await ensureWorkspace(workspaceId);
  return getWorkspaceNowIso(workspace, options);
}

export async function ensureWorkspace(workspaceId: string): Promise<WorkspaceStateRow> {
  const db = await getDb();
  const existing = await db
    .select()
    .from(schema.workspaces)
    .where(eq(schema.workspaces.workspace_id, workspaceId))
    .limit(1);

  if (existing[0]) {
    const prefs = parseWorkspaceUiPrefs(existing[0].ui_prefs_json);
    return {
      workspace_id: existing[0].workspace_id,
      active_role: existing[0].active_role as WorkbenchRole,
      active_opp_id: existing[0].active_opp_id,
      last_change_id: existing[0].last_change_id ?? null,
      clock_mode: prefs.clock_mode,
      resolved_claim_ids: prefs.resolved_claim_ids,
      completed_map_step_ids: prefs.completed_map_step_ids,
      created_at: existing[0].created_at,
      updated_at: existing[0].updated_at,
    };
  }

  const now = new Date().toISOString();
  const defaultPrefs: WorkspaceUiPrefs = {
    clock_mode: 'demo',
    resolved_claim_ids: [],
    completed_map_step_ids: [],
  };
  const row: WorkspaceStateRow = {
    workspace_id: workspaceId,
    active_role: 'S-01',
    active_opp_id: 'OPP-101',
    last_change_id: null,
    clock_mode: defaultPrefs.clock_mode,
    resolved_claim_ids: defaultPrefs.resolved_claim_ids,
    completed_map_step_ids: defaultPrefs.completed_map_step_ids,
    created_at: now,
    updated_at: now,
  };

  await db
    .insert(schema.workspaces)
    .values({
      workspace_id: row.workspace_id,
      active_role: row.active_role,
      active_opp_id: row.active_opp_id,
      last_change_id: row.last_change_id,
      ui_prefs_json: serializeWorkspaceUiPrefs(defaultPrefs),
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .onConflictDoNothing();
  return row;
}

export async function updateWorkspacePrefs(
  workspaceId: string,
  patch: {
    active_role?: WorkbenchRole;
    active_opp_id?: string;
    clock_mode?: WorkspaceClockMode;
    resolved_claim_ids?: string[];
    completed_map_step_ids?: string[];
  }
): Promise<WorkspaceStateRow> {
  const current = await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = new Date().toISOString();

  const nextPrefs: WorkspaceUiPrefs = {
    clock_mode: patch.clock_mode ?? current.clock_mode,
    resolved_claim_ids:
      patch.resolved_claim_ids !== undefined
        ? dedupeStringIds(patch.resolved_claim_ids)
        : current.resolved_claim_ids,
    completed_map_step_ids:
      patch.completed_map_step_ids !== undefined
        ? dedupeStringIds(patch.completed_map_step_ids)
        : current.completed_map_step_ids,
  };

  const updated: WorkspaceStateRow = {
    ...current,
    active_role: patch.active_role ?? current.active_role,
    active_opp_id: patch.active_opp_id ?? current.active_opp_id,
    clock_mode: nextPrefs.clock_mode,
    resolved_claim_ids: nextPrefs.resolved_claim_ids,
    completed_map_step_ids: nextPrefs.completed_map_step_ids,
    updated_at: now,
  };

  await db
    .update(schema.workspaces)
    .set({
      active_role: updated.active_role,
      active_opp_id: updated.active_opp_id,
      ui_prefs_json: serializeWorkspaceUiPrefs(nextPrefs),
      updated_at: now,
    })
    .where(eq(schema.workspaces.workspace_id, workspaceId));

  return updated;
}

export async function setWorkspaceLastChangeId(
  workspaceId: string,
  lastChangeId: string | null
): Promise<void> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  await db
    .update(schema.workspaces)
    .set({
      last_change_id: lastChangeId,
      updated_at: new Date().toISOString(),
    })
    .where(eq(schema.workspaces.workspace_id, workspaceId));
}

export async function resetWorkspace(workspaceId: string): Promise<WorkspaceStateRow> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = new Date().toISOString();
  const defaultPrefsJson = serializeWorkspaceUiPrefs({
    clock_mode: 'demo',
    resolved_claim_ids: [],
    completed_map_step_ids: [],
  });
  demoClockLastMsByWs.delete(workspaceId);

  await db.transaction(async (tx) => {
    await tx
      .delete(schema.ingestedRecords)
      .where(eq(schema.ingestedRecords.workspace_id, workspaceId));
    await tx
      .delete(schema.auditDossiers)
      .where(eq(schema.auditDossiers.workspace_id, workspaceId));
    await tx.delete(schema.playbooks).where(eq(schema.playbooks.workspace_id, workspaceId));
    await tx
      .delete(schema.colleagueTasks)
      .where(eq(schema.colleagueTasks.workspace_id, workspaceId));
    await tx.delete(schema.changeEvents).where(eq(schema.changeEvents.workspace_id, workspaceId));
    await tx
      .delete(schema.progressionRecords)
      .where(eq(schema.progressionRecords.workspace_id, workspaceId));
    await tx
      .delete(schema.executionTraces)
      .where(eq(schema.executionTraces.workspace_id, workspaceId));
    await tx
      .delete(schema.workspaceCounters)
      .where(eq(schema.workspaceCounters.workspace_id, workspaceId));
    await tx
      .update(schema.workspaces)
      .set({
        active_role: 'S-01',
        active_opp_id: 'OPP-101',
        last_change_id: null,
        ui_prefs_json: defaultPrefsJson,
        created_at: now,
        updated_at: now,
      })
      .where(eq(schema.workspaces.workspace_id, workspaceId));
  });

  return ensureWorkspace(workspaceId);
}

// ==================== 2. 原子顺序编号生成器（ING-001+ / CHG-001+ / TSK-001+ / PROG-001+） ====================

export async function getNextSequentialId(
  workspaceId: string,
  prefix: 'ING' | 'CHG' | 'TSK' | 'PROG' | 'TRC' | 'PB' | 'DOS'
): Promise<string> {
  await getDb();
  const client = getLibsqlClient();
  const res = await client.execute({
    sql: `INSERT INTO workspace_counters (workspace_id, prefix, current_val)
          VALUES (?, ?, 1)
          ON CONFLICT(workspace_id, prefix) DO UPDATE SET current_val = current_val + 1
          RETURNING current_val`,
    args: [workspaceId, prefix],
  });
  const rawVal = res.rows[0]?.current_val ?? res.rows[0]?.[0] ?? 1;
  const nextNum = Number(rawVal);
  return `${prefix}-${String(nextNum).padStart(3, '0')}`;
}

// ==================== 3. 审计包 / 方案 / 协办单 / 变更 / 推进 / 轨迹读写 ====================

export async function listAuditDossiers(workspaceId: string): Promise<AuditDossier[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.auditDossiers)
    .where(eq(schema.auditDossiers.workspace_id, workspaceId))
    .orderBy(desc(schema.auditDossiers.created_at));
  return rows.map((r) => JSON.parse(r.payload_json) as AuditDossier);
}

export async function getLatestAuditDossier(
  workspaceId: string,
  opportunityId = 'OPP-101'
): Promise<AuditDossier> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.auditDossiers)
    .where(
      and(
        eq(schema.auditDossiers.workspace_id, workspaceId),
        eq(schema.auditDossiers.opportunity_id, opportunityId)
      )
    )
    .orderBy(desc(schema.auditDossiers.created_at))
    .limit(1);

  if (rows[0]) {
    return JSON.parse(rows[0].payload_json) as AuditDossier;
  }
  return getSeedRegistry().opp101BaselineDossier;
}

export async function saveAuditDossier(
  workspaceId: string,
  dossier: AuditDossier
): Promise<AuditDossier> {
  const workspace = await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = dossier.snapshot_at || getWorkspaceNowIso(workspace);
  await db
    .insert(schema.auditDossiers)
    .values({
      dossier_id: dossier.dossier_id,
      workspace_id: workspaceId,
      opportunity_id: dossier.opportunity_id,
      payload_json: JSON.stringify(dossier),
      created_at: now,
    })
    .onConflictDoUpdate({
      target: [schema.auditDossiers.workspace_id, schema.auditDossiers.dossier_id],
      set: {
        payload_json: JSON.stringify(dossier),
        created_at: now,
      },
    });
  return dossier;
}

export async function listPlaybooks(
  workspaceId: string,
  opportunityId?: string
): Promise<ActionablePlaybook[]> {
  const db = await getDb();
  const rows = opportunityId
    ? await db
        .select()
        .from(schema.playbooks)
        .where(
          and(
            eq(schema.playbooks.workspace_id, workspaceId),
            eq(schema.playbooks.opportunity_id, opportunityId)
          )
        )
        .orderBy(desc(schema.playbooks.updated_at))
    : await db
        .select()
        .from(schema.playbooks)
        .where(eq(schema.playbooks.workspace_id, workspaceId))
        .orderBy(desc(schema.playbooks.updated_at));
  return rows.map((r) => JSON.parse(r.payload_json) as ActionablePlaybook);
}

export async function getCurrentPlaybook(
  workspaceId: string,
  opportunityId = 'OPP-101'
): Promise<ActionablePlaybook | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.playbooks)
    .where(
      and(
        eq(schema.playbooks.workspace_id, workspaceId),
        eq(schema.playbooks.opportunity_id, opportunityId),
        eq(schema.playbooks.is_current, 1)
      )
    )
    .orderBy(desc(schema.playbooks.updated_at))
    .limit(1);

  if (rows[0]) {
    return JSON.parse(rows[0].payload_json) as ActionablePlaybook;
  }

  const fallbackRows = await db
    .select()
    .from(schema.playbooks)
    .where(
      and(
        eq(schema.playbooks.workspace_id, workspaceId),
        eq(schema.playbooks.opportunity_id, opportunityId)
      )
    )
    .orderBy(desc(schema.playbooks.updated_at))
    .limit(1);

  return fallbackRows[0] ? (JSON.parse(fallbackRows[0].payload_json) as ActionablePlaybook) : null;
}

export async function savePlaybook(
  workspaceId: string,
  playbook: ActionablePlaybook,
  markCurrent = true
): Promise<ActionablePlaybook> {
  const workspace = await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = getWorkspaceNowIso(workspace);
  const updatedPlaybook: ActionablePlaybook = {
    ...playbook,
    updated_at: playbook.updated_at || now,
  };

  await db.transaction(async (tx) => {
    if (markCurrent) {
      await tx
        .update(schema.playbooks)
        .set({ is_current: 0 })
        .where(
          and(
            eq(schema.playbooks.workspace_id, workspaceId),
            eq(schema.playbooks.opportunity_id, updatedPlaybook.opportunity_id)
          )
        );
    }

    await tx
      .insert(schema.playbooks)
      .values({
        playbook_id: updatedPlaybook.playbook_id,
        workspace_id: workspaceId,
        opportunity_id: updatedPlaybook.opportunity_id,
        version: updatedPlaybook.version,
        is_current: markCurrent ? 1 : 0,
        payload_json: JSON.stringify(updatedPlaybook),
        updated_at: updatedPlaybook.updated_at,
      })
      .onConflictDoUpdate({
        target: [schema.playbooks.workspace_id, schema.playbooks.playbook_id],
        set: {
          version: updatedPlaybook.version,
          is_current: markCurrent ? 1 : 0,
          payload_json: JSON.stringify(updatedPlaybook),
          updated_at: updatedPlaybook.updated_at,
        },
      });
  });

  return updatedPlaybook;
}

function bumpMinorVersion(version: string): string {
  const m = /^v(\d+)\.(\d+)(?:\.(\d+))?$/.exec(version.trim());
  if (!m) return 'v1.1';
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = m[3] ? Number(m[3]) + 1 : 1;
  return `v${major}.${minor}.${patch}`;
}

export async function patchPlaybookModules(
  workspaceId: string,
  input: {
    playbook_id?: string;
    opportunity_id: string;
    updates: Array<{
      module_id: DeliverableId;
      title?: string;
      content_md: string;
      depends_on_premises?: PremiseId[];
      depends_on_claim_ids?: string[];
      capability_guardrails?: string[];
      source_refs?: SourceCitationRef[];
    }>;
    add_modules: Array<{
      module_id: DeliverableId;
      title: string;
      content_md: string;
      depends_on_premises: PremiseId[];
      depends_on_claim_ids: string[];
      capability_guardrails: string[];
      source_refs: SourceCitationRef[];
    }>;
  }
): Promise<ActionablePlaybook> {
  const workspace = await ensureWorkspace(workspaceId);
  const now = getWorkspaceNowIso(workspace);

  let target = input.playbook_id
    ? (await listPlaybooks(workspaceId, input.opportunity_id)).find(
        (p) => p.playbook_id === input.playbook_id
      ) ?? null
    : await getCurrentPlaybook(workspaceId, input.opportunity_id);

  if (!target) {
    const newId = await getNextSequentialId(workspaceId, 'PB');
    const baseline = await getLatestAuditDossier(workspaceId, input.opportunity_id);
    target = {
      playbook_id: newId,
      opportunity_id: input.opportunity_id,
      version: 'v1.0',
      source_dossier_id: baseline.dossier_id,
      selected_blocker_ids: [],
      deliverable_modules: [],
      citation_check_summary: {
        total_refs: 0,
        valid_refs: 0,
        invalid_refs_stripped: 0,
        cross_opp_blocked: 0,
        grade_downgrades: [],
        guardrail_violations: [],
      },
      trace_id: 'MANUAL-EDIT',
      created_at: now,
      updated_at: now,
    };
  }

  const modulesMap = new Map<DeliverableId, DeliverableModule>();
  for (const mod of target.deliverable_modules) {
    modulesMap.set(mod.module_id, { ...mod });
  }

  for (const upd of input.updates) {
    const existing = modulesMap.get(upd.module_id);
    if (existing) {
      modulesMap.set(upd.module_id, {
        ...existing,
        title: upd.title ?? existing.title,
        content_md: upd.content_md,
        depends_on_premises: upd.depends_on_premises ?? existing.depends_on_premises,
        depends_on_claim_ids: upd.depends_on_claim_ids ?? existing.depends_on_claim_ids,
        capability_guardrails: upd.capability_guardrails ?? existing.capability_guardrails,
        source_refs: upd.source_refs ?? existing.source_refs,
        user_edited: true,
        updated_at: now,
      });
    } else {
      modulesMap.set(upd.module_id, {
        module_id: upd.module_id,
        title: upd.title ?? `${upd.module_id} 人工修订模块`,
        content_md: upd.content_md,
        depends_on_premises: upd.depends_on_premises ?? ['P1'],
        depends_on_claim_ids: upd.depends_on_claim_ids ?? [],
        capability_guardrails: upd.capability_guardrails ?? [],
        source_refs: upd.source_refs ?? [],
        status: 'ACTIVE',
        last_change_id: null,
        user_edited: true,
        updated_at: now,
      });
    }
  }

  for (const added of input.add_modules) {
    modulesMap.set(added.module_id, {
      module_id: added.module_id,
      title: added.title,
      content_md: added.content_md,
      depends_on_premises: added.depends_on_premises,
      depends_on_claim_ids: added.depends_on_claim_ids,
      capability_guardrails: added.capability_guardrails,
      source_refs: added.source_refs,
      status: 'ACTIVE',
      last_change_id: null,
      user_edited: true,
      updated_at: now,
    });
  }

  const orderedModules = Array.from(modulesMap.values()).sort((a, b) =>
    a.module_id.localeCompare(b.module_id)
  );

  const nextPlaybook: ActionablePlaybook = {
    ...target,
    version: bumpMinorVersion(target.version),
    deliverable_modules: orderedModules,
    updated_at: now,
  };

  return savePlaybook(workspaceId, nextPlaybook, true);
}

export async function listColleagueTasks(
  workspaceId: string,
  filters?: { opportunity_id?: string; assignee_id?: string }
): Promise<ColleagueTask[]> {
  const db = await getDb();
  const conditions = [eq(schema.colleagueTasks.workspace_id, workspaceId)];
  if (filters?.opportunity_id) {
    conditions.push(eq(schema.colleagueTasks.opportunity_id, filters.opportunity_id));
  }
  if (filters?.assignee_id) {
    conditions.push(eq(schema.colleagueTasks.assignee_id, filters.assignee_id));
  }

  const rows = await db
    .select()
    .from(schema.colleagueTasks)
    .where(and(...conditions))
    .orderBy(desc(schema.colleagueTasks.updated_at));
  return rows.map((r) => JSON.parse(r.payload_json) as ColleagueTask);
}

export async function upsertColleagueTasks(
  workspaceId: string,
  tasks: ColleagueTask[]
): Promise<ColleagueTask[]> {
  const workspace = await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = getWorkspaceNowIso(workspace);

  await db.transaction(async (tx) => {
    for (const task of tasks) {
      await tx
        .insert(schema.colleagueTasks)
        .values({
          task_id: task.task_id,
          workspace_id: workspaceId,
          opportunity_id: task.opportunity_id,
          assignee_id: task.assignee_id,
          status: task.status,
          linked_change_id: task.linked_change_id ?? null,
          payload_json: JSON.stringify(task),
          updated_at: now,
        })
        .onConflictDoUpdate({
          target: [schema.colleagueTasks.workspace_id, schema.colleagueTasks.task_id],
          set: {
            opportunity_id: task.opportunity_id,
            assignee_id: task.assignee_id,
            status: task.status,
            linked_change_id: task.linked_change_id ?? null,
            payload_json: JSON.stringify(task),
            updated_at: now,
          },
        });
    }
  });

  return tasks;
}

export async function getColleagueTask(
  workspaceId: string,
  taskId: string
): Promise<ColleagueTask | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.colleagueTasks)
    .where(
      and(
        eq(schema.colleagueTasks.workspace_id, workspaceId),
        eq(schema.colleagueTasks.task_id, taskId)
      )
    )
    .limit(1);
  return rows[0] ? (JSON.parse(rows[0].payload_json) as ColleagueTask) : null;
}

export async function patchColleagueTask(
  workspaceId: string,
  taskId: string,
  patch: {
    status?: ColleagueTask['status'];
    colleague_feedback?: string | null;
    deliverable?: string;
    due_at?: string;
    dependencies?: string[];
    assignee_id?: InternalAssigneeId;
    reconfirm_reason?: string | null;
  }
): Promise<ColleagueTask | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.colleagueTasks)
    .where(
      and(
        eq(schema.colleagueTasks.workspace_id, workspaceId),
        eq(schema.colleagueTasks.task_id, taskId)
      )
    )
    .limit(1);

  if (!rows[0]) return null;
  const current = JSON.parse(rows[0].payload_json) as ColleagueTask;
  const workspace = await ensureWorkspace(workspaceId);
  const now = getWorkspaceNowIso(workspace);

  let assigneeName = current.assignee_name;
  let assigneeRole = current.assignee_role;
  if (patch.assignee_id && patch.assignee_id !== current.assignee_id) {
    const colleague = getSeedRegistry().contactsById.get(patch.assignee_id);
    if (colleague) {
      assigneeName = colleague.name;
      assigneeRole = colleague.title;
    }
  }

  const nextStatus = patch.status ?? current.status;
  const updated: ColleagueTask = {
    ...current,
    status: nextStatus,
    colleague_feedback:
      patch.colleague_feedback !== undefined ? patch.colleague_feedback : current.colleague_feedback,
    deliverable: patch.deliverable ?? current.deliverable,
    due_at: patch.due_at ?? current.due_at,
    dependencies: patch.dependencies ?? current.dependencies,
    assignee_id: patch.assignee_id ?? current.assignee_id,
    assignee_name: assigneeName,
    assignee_role: assigneeRole,
    reconfirm_reason:
      patch.reconfirm_reason !== undefined
        ? patch.reconfirm_reason
        : nextStatus === 'CONFIRMED'
          ? null
          : current.reconfirm_reason,
    confirmed_at: nextStatus === 'CONFIRMED' ? now : current.confirmed_at,
  };

  await db
    .update(schema.colleagueTasks)
    .set({
      assignee_id: updated.assignee_id,
      status: updated.status,
      payload_json: JSON.stringify(updated),
      updated_at: now,
    })
    .where(
      and(
        eq(schema.colleagueTasks.workspace_id, workspaceId),
        eq(schema.colleagueTasks.task_id, taskId)
      )
    );

  return updated;
}

export async function markTasksNeedsReconfirm(
  workspaceId: string,
  taskIds: string[],
  changeId: string,
  reasonsByTaskId?: Record<string, string>
): Promise<ColleagueTask[]> {
  if (taskIds.length === 0) return [];
  const allTasks = await listColleagueTasks(workspaceId);
  const idSet = new Set(taskIds);
  const toUpdate: ColleagueTask[] = [];
  for (const t of allTasks) {
    if (!idSet.has(t.task_id)) continue;
    toUpdate.push({
      ...t,
      status: 'NEEDS_RECONFIRM',
      linked_change_id: changeId,
      reconfirm_reason: polishBackendText(
        reasonsByTaskId?.[t.task_id] ?? '受本次变更波及，需重新核对交付边界与排期'
      ),
      confirmed_at: null,
    });
  }
  if (toUpdate.length > 0) {
    await upsertColleagueTasks(workspaceId, toUpdate);
  }
  return toUpdate;
}

export async function saveIngestedRecord(
  workspaceId: string,
  record: IngestedRecord
): Promise<IngestedRecord> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  await db
    .insert(schema.ingestedRecords)
    .values({
      record_id: record.record_id,
      workspace_id: workspaceId,
      routed_opportunity_id: record.routed_opportunity_id ?? null,
      channel_hint: record.channel_hint ?? null,
      speaker_hint: record.speaker_hint ?? null,
      raw_text: record.raw_text,
      ingested_at: record.ingested_at,
    })
    .onConflictDoUpdate({
      target: [schema.ingestedRecords.workspace_id, schema.ingestedRecords.record_id],
      set: {
        routed_opportunity_id: record.routed_opportunity_id ?? null,
        channel_hint: record.channel_hint ?? null,
        speaker_hint: record.speaker_hint ?? null,
        raw_text: record.raw_text,
      },
    });
  return record;
}

export async function listIngestedRecords(workspaceId: string): Promise<IngestedRecord[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.ingestedRecords)
    .where(eq(schema.ingestedRecords.workspace_id, workspaceId))
    .orderBy(desc(schema.ingestedRecords.ingested_at));
  return rows.map((r) => ({
    record_id: r.record_id,
    raw_text: r.raw_text,
    speaker_hint: r.speaker_hint ?? undefined,
    channel_hint: (r.channel_hint as IngestedRecord['channel_hint']) ?? undefined,
    ingested_at: r.ingested_at,
    routed_opportunity_id: r.routed_opportunity_id ?? null,
  }));
}

export async function saveChangeEvent(
  workspaceId: string,
  report: ChangeImpactReport
): Promise<ChangeImpactReport> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  await db
    .insert(schema.changeEvents)
    .values({
      change_id: report.change_id,
      workspace_id: workspaceId,
      target_opportunity_id: report.routing.target_opportunity_id,
      routing_decision: report.routing.decision,
      applied_status: report.applied_status,
      change_event_created_at: report.change_event_created_at,
      impact_reviewed_at: report.impact_reviewed_at ?? null,
      payload_json: JSON.stringify(report),
    })
    .onConflictDoUpdate({
      target: [schema.changeEvents.workspace_id, schema.changeEvents.change_id],
      set: {
        target_opportunity_id: report.routing.target_opportunity_id,
        routing_decision: report.routing.decision,
        applied_status: report.applied_status,
        impact_reviewed_at: report.impact_reviewed_at ?? null,
        payload_json: JSON.stringify(report),
      },
    });
  return report;
}

export async function getChangeEvent(
  workspaceId: string,
  changeId: string
): Promise<ChangeImpactReport | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.changeEvents)
    .where(
      and(
        eq(schema.changeEvents.workspace_id, workspaceId),
        eq(schema.changeEvents.change_id, changeId)
      )
    )
    .limit(1);
  return rows[0] ? (JSON.parse(rows[0].payload_json) as ChangeImpactReport) : null;
}

export async function listChangeEvents(workspaceId: string): Promise<ChangeImpactReport[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.changeEvents)
    .where(eq(schema.changeEvents.workspace_id, workspaceId))
    .orderBy(desc(schema.changeEvents.change_event_created_at));
  return rows.map((r) => JSON.parse(r.payload_json) as ChangeImpactReport);
}

/** Gate 3 单事务原子提交变更应用结果（供 ai-engine /api/changes/[changeId]/apply 直接调用） */
export async function applyChangeEventTransaction(
  workspaceId: string,
  params: {
    updatedReport: ChangeImpactReport;
    updatedPlaybook?: ActionablePlaybook | null;
    updatedTasks?: ColleagueTask[];
    newTasks?: ColleagueTask[];
    routedOppId?: string;
    setLastChangeId?: boolean;
  }
): Promise<{
  changeEvent: ChangeImpactReport;
  playbook: ActionablePlaybook | null;
  tasks: ColleagueTask[];
  workspace: WorkspaceStateRow;
}> {
  const workspaceRow = await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = getWorkspaceNowIso(workspaceRow);
  const realUpdatedAt = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx
      .insert(schema.changeEvents)
      .values({
        change_id: params.updatedReport.change_id,
        workspace_id: workspaceId,
        target_opportunity_id: params.updatedReport.routing.target_opportunity_id,
        routing_decision: params.updatedReport.routing.decision,
        applied_status: params.updatedReport.applied_status,
        change_event_created_at: params.updatedReport.change_event_created_at,
        impact_reviewed_at: params.updatedReport.impact_reviewed_at ?? now,
        payload_json: JSON.stringify(params.updatedReport),
      })
      .onConflictDoUpdate({
        target: [schema.changeEvents.workspace_id, schema.changeEvents.change_id],
        set: {
          target_opportunity_id: params.updatedReport.routing.target_opportunity_id,
          routing_decision: params.updatedReport.routing.decision,
          applied_status: params.updatedReport.applied_status,
          impact_reviewed_at: params.updatedReport.impact_reviewed_at ?? now,
          payload_json: JSON.stringify(params.updatedReport),
        },
      });

    if (params.routedOppId) {
      await tx
        .update(schema.ingestedRecords)
        .set({ routed_opportunity_id: params.routedOppId })
        .where(
          and(
            eq(schema.ingestedRecords.workspace_id, workspaceId),
            eq(schema.ingestedRecords.record_id, params.updatedReport.raw_record.record_id)
          )
        );
    }

    if (params.updatedPlaybook) {
      const pb = params.updatedPlaybook;
      await tx
        .update(schema.playbooks)
        .set({ is_current: 0 })
        .where(
          and(
            eq(schema.playbooks.workspace_id, workspaceId),
            eq(schema.playbooks.opportunity_id, pb.opportunity_id)
          )
        );
      await tx
        .insert(schema.playbooks)
        .values({
          playbook_id: pb.playbook_id,
          workspace_id: workspaceId,
          opportunity_id: pb.opportunity_id,
          version: pb.version,
          is_current: 1,
          payload_json: JSON.stringify(pb),
          updated_at: pb.updated_at || now,
        })
        .onConflictDoUpdate({
          target: [schema.playbooks.workspace_id, schema.playbooks.playbook_id],
          set: {
            version: pb.version,
            is_current: 1,
            payload_json: JSON.stringify(pb),
            updated_at: pb.updated_at || now,
          },
        });
    }

    const allTasksToWrite = [...(params.updatedTasks ?? []), ...(params.newTasks ?? [])];
    for (const t of allTasksToWrite) {
      await tx
        .insert(schema.colleagueTasks)
        .values({
          task_id: t.task_id,
          workspace_id: workspaceId,
          opportunity_id: t.opportunity_id,
          assignee_id: t.assignee_id,
          status: t.status,
          linked_change_id: t.linked_change_id ?? null,
          payload_json: JSON.stringify(t),
          updated_at: now,
        })
        .onConflictDoUpdate({
          target: [schema.colleagueTasks.workspace_id, schema.colleagueTasks.task_id],
          set: {
            opportunity_id: t.opportunity_id,
            assignee_id: t.assignee_id,
            status: t.status,
            linked_change_id: t.linked_change_id ?? null,
            payload_json: JSON.stringify(t),
            updated_at: now,
          },
        });
    }

    if (params.setLastChangeId !== false) {
      await tx
        .update(schema.workspaces)
        .set({
          last_change_id: params.updatedReport.change_id,
          updated_at: realUpdatedAt,
        })
        .where(eq(schema.workspaces.workspace_id, workspaceId));
    }
  });

  const [playbook, tasks, workspace] = await Promise.all([
    getCurrentPlaybook(workspaceId, 'OPP-101'),
    listColleagueTasks(workspaceId),
    ensureWorkspace(workspaceId),
  ]);

  return {
    changeEvent: params.updatedReport,
    playbook,
    tasks,
    workspace,
  };
}

export async function listProgressionRecords(
  workspaceId: string,
  opportunityId?: string
): Promise<ProgressionRecord[]> {
  const db = await getDb();
  const rows = opportunityId
    ? await db
        .select()
        .from(schema.progressionRecords)
        .where(
          and(
            eq(schema.progressionRecords.workspace_id, workspaceId),
            eq(schema.progressionRecords.opportunity_id, opportunityId)
          )
        )
        .orderBy(desc(schema.progressionRecords.recorded_at))
    : await db
        .select()
        .from(schema.progressionRecords)
        .where(eq(schema.progressionRecords.workspace_id, workspaceId))
        .orderBy(desc(schema.progressionRecords.recorded_at));
  return rows.map((r) => JSON.parse(r.payload_json) as ProgressionRecord);
}

export async function saveProgressionRecord(
  workspaceId: string,
  record: ProgressionRecord
): Promise<ProgressionRecord> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  await db
    .insert(schema.progressionRecords)
    .values({
      entry_id: record.entry_id,
      workspace_id: workspaceId,
      opportunity_id: record.opportunity_id,
      claimed_stage: record.claimed_stage,
      verified_stage: record.verified_stage,
      progression_proof_type: record.progression_proof_type,
      gate_passed: record.gate_passed ? 1 : 0,
      payload_json: JSON.stringify(record),
      recorded_at: record.recorded_at,
    })
    .onConflictDoUpdate({
      target: [schema.progressionRecords.workspace_id, schema.progressionRecords.entry_id],
      set: {
        claimed_stage: record.claimed_stage,
        verified_stage: record.verified_stage,
        progression_proof_type: record.progression_proof_type,
        gate_passed: record.gate_passed ? 1 : 0,
        payload_json: JSON.stringify(record),
      },
    });
  return record;
}

export async function listExecutionTraces(workspaceId: string): Promise<AgentExecutionTrace[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.executionTraces)
    .where(eq(schema.executionTraces.workspace_id, workspaceId))
    .orderBy(desc(schema.executionTraces.created_at));
  return rows.map((r) => JSON.parse(r.payload_json) as AgentExecutionTrace);
}

export async function saveExecutionTrace(
  workspaceId: string,
  trace: AgentExecutionTrace
): Promise<AgentExecutionTrace> {
  await ensureWorkspace(workspaceId);
  const db = await getDb();
  await db
    .insert(schema.executionTraces)
    .values({
      trace_id: trace.trace_id,
      workspace_id: workspaceId,
      agent_role: trace.agent_role,
      execution_mode: trace.execution_mode,
      status: trace.status,
      payload_json: JSON.stringify(trace),
      created_at: trace.created_at,
    })
    .onConflictDoUpdate({
      target: [schema.executionTraces.workspace_id, schema.executionTraces.trace_id],
      set: {
        status: trace.status,
        payload_json: JSON.stringify(trace),
      },
    });
  return trace;
}

// ==================== 4. 合并运行时 156+ 原文锚点索引 & Bootstrap 水合 ====================

export async function getRuntimeUniversalRecords(
  workspaceId: string
): Promise<Record<string, UniversalRecordItem>> {
  const seed = getSeedRegistry();
  const mapObj: Record<string, UniversalRecordItem> = {};
  for (const [id, item] of seed.universalIndex.entries()) {
    mapObj[id] = item;
  }

  const [ingested, progressions] = await Promise.all([
    listIngestedRecords(workspaceId),
    listProgressionRecords(workspaceId),
  ]);

  for (const ing of ingested) {
    const shortSpeaker = (ing.speaker_hint || '现场输入').split(/[（(]/)[0].trim().slice(0, 8);
    const shortChannel =
      ing.channel_hint === '飞书内部群G-02'
        ? '内部群'
        : ing.channel_hint === '飞书外部群'
          ? '外部群'
          : ing.channel_hint || '新增记录';
    const mdMatch = /(\d{2})-(\d{2})/.exec(ing.ingested_at.slice(5, 10));
    const md = mdMatch ? `${mdMatch[1]}-${mdMatch[2]}` : '';

    mapObj[ing.record_id] = {
      record_id: ing.record_id,
      kind: 'ingested_record',
      title: `现场注入新记录｜${ing.record_id}${ing.channel_hint ? `（${ing.channel_hint}）` : ''}`,
      display_label: `${shortSpeaker} · ${shortChannel}${md ? ` ${md}` : ''}`,
      opportunity_id: ing.routed_opportunity_id ?? undefined,
      is_internal_chat: ing.channel_hint === '飞书内部群G-02',
      is_secondhand_crm_log: ing.channel_hint === '微信转述',
      speaker_name: ing.speaker_hint || '现场输入记录',
      speaker_side: ing.channel_hint === '微信转述' ? '衡准' : '客户',
      timestamp: ing.ingested_at,
      raw_text: ing.raw_text,
    };
  }

  for (const prog of progressions) {
    if (prog.proof_ref_id && !mapObj[prog.proof_ref_id]) {
      mapObj[prog.proof_ref_id] = {
        record_id: prog.proof_ref_id,
        kind: 'progression_proof',
        title: `推进登记凭据｜${prog.proof_ref_id}（${prog.entry_id}）`,
        display_label: `推进凭据 · ${prog.entry_id}`,
        opportunity_id: prog.opportunity_id,
        is_internal_chat: false,
        is_secondhand_crm_log: false,
        speaker_name: prog.client_confirmer || prog.recorded_by_role,
        speaker_side: prog.client_confirmer ? '客户' : '衡准',
        timestamp: prog.recorded_at,
        raw_text: `${prog.summary}${prog.po_number_checked ? `（核验采购号：${prog.po_number_checked}）` : ''}`,
      };
    }
  }

  return mapObj;
}

const TRUTH_STAGE_ORDER: Record<TruthStage, number> = {
  S1: 1,
  S2: 2,
  S3: 3,
  S4: 4,
  S5: 5,
};

function getCrmStageExpectedMinOrder(crmStage: string): number {
  if (crmStage.includes('签约')) return 5;
  if (crmStage.includes('商务谈判')) return 4;
  if (crmStage.includes('方案验证') || crmStage.includes('PoC')) return 3;
  if (crmStage.includes('方案')) return 2;
  return 1;
}

function applyProgressionsToPortfolioSummaries(
  baseSummaries: OpportunityPortfolioSummary[],
  progressionRecords: ProgressionRecord[]
): OpportunityPortfolioSummary[] {
  const byOpp = new Map<string, ProgressionRecord[]>();
  for (const rec of progressionRecords) {
    const list = byOpp.get(rec.opportunity_id) ?? [];
    list.push(rec);
    byOpp.set(rec.opportunity_id, list);
  }

  return baseSummaries.map((base) => {
    const oppProgs = byOpp.get(base.opportunity_id);
    if (!oppProgs || oppProgs.length === 0) {
      return {
        ...base,
        is_crm_inflated: base.is_stage_inflated,
      };
    }

    const passedProgs = oppProgs.filter((p) => p.gate_passed);
    let truthStage: TruthStage = base.truth_stage;
    let hasFormalQuote = base.has_formal_quote;
    let quoteAccepted = base.quote_accepted;
    let hasClientCloseCommitment = base.has_client_close_commitment;

    if (passedProgs.length > 0) {
      let bestPassed = passedProgs[0];
      for (const p of passedProgs) {
        if (TRUTH_STAGE_ORDER[p.verified_stage] > TRUTH_STAGE_ORDER[bestPassed.verified_stage]) {
          bestPassed = p;
        }
      }
      if (TRUTH_STAGE_ORDER[bestPassed.verified_stage] > TRUTH_STAGE_ORDER[truthStage]) {
        truthStage = bestPassed.verified_stage;
      }
      if (bestPassed.verified_stage === 'S5' || bestPassed.progression_proof_type === 'formal_receipt') {
        hasFormalQuote = true;
        quoteAccepted = true;
        hasClientCloseCommitment = true;
      } else if (
        bestPassed.verified_stage === 'S4' ||
        bestPassed.progression_proof_type === 'poc_formal_acceptance'
      ) {
        hasClientCloseCommitment = true;
      }
    }

    const minOrderForCrm = getCrmStageExpectedMinOrder(base.crm_stage);
    const isStageInflated =
      TRUTH_STAGE_ORDER[truthStage] < minOrderForCrm &&
      (base.is_stage_inflated || TRUTH_STAGE_ORDER[truthStage] < TRUTH_STAGE_ORDER[base.truth_stage]);

    const flags: string[] = [];
    if (!hasFormalQuote) flags.push('无正式报价单（内部估算或测算）');
    else if (!quoteAccepted) {
      flags.push('正式报价初稿尚未获客户书面接受');
    }
    if (!hasClientCloseCommitment) flags.push('无客户正式采购时间承诺');
    if (isStageInflated) flags.push(`CRM 阶段「${base.crm_stage}」高于实证水位 ${truthStage}`);
    if (base.owner_mismatch_with_account) {
      flags.push('客户主责与商机负责人分离（跨线协同）');
    }

    return {
      ...base,
      truth_stage: truthStage,
      is_stage_inflated: isStageInflated,
      is_crm_inflated: isStageInflated,
      has_formal_quote: hasFormalQuote,
      quote_accepted: quoteAccepted,
      has_client_close_commitment: hasClientCloseCommitment,
      crm_inflation_flags: flags,
    };
  });
}

export function hydrateChangeEventsWithCounts(
  changeEvents: ChangeImpactReport[],
  tasks: ColleagueTask[]
): ChangeImpactReport[] {
  return changeEvents.map((chg) => {
    const counts = computeChangeReconfirmCounts(chg, tasks);
    const linkedTasks = tasks.filter((t) => t.linked_change_id === chg.change_id);
    const syncedWaitingBoard = chg.waiting_on_board.map((item) => {
      if (item.side !== 'INTERNAL') return item;
      const personTasks = linkedTasks.filter(
        (t) => t.assignee_id === item.person_id || t.assignee_name === item.person_name
      );
      if (personTasks.length > 0 && personTasks.every((t) => t.status === 'CONFIRMED')) {
        return { ...item, status: 'RESOLVED' as const };
      }
      return item;
    });
    return {
      ...chg,
      waiting_on_board: syncedWaitingBoard,
      reconfirm_counts: counts,
    };
  });
}

export function buildRecoveryBanner(
  workspace: WorkspaceStateRow,
  changeEvents: ChangeImpactReport[],
  tasks: ColleagueTask[]
): ChangeRecoveryBannerData | null {
  const targetChange =
    (workspace.last_change_id
      ? changeEvents.find((c) => c.change_id === workspace.last_change_id)
      : undefined) ?? changeEvents[0];

  if (!targetChange) return null;

  // 单一计数真相源：与 TabChanges 共用 computeChangeReconfirmCounts，彻底消灭“横幅 3 vs 卡片 4”
  const counts = computeChangeReconfirmCounts(targetChange, tasks);

  return {
    change_id: targetChange.change_id,
    raw_text_excerpt:
      targetChange.raw_record.raw_text.length > 72
        ? `${targetChange.raw_record.raw_text.slice(0, 72)}…`
        : targetChange.raw_record.raw_text,
    target_opportunity_id: targetChange.routing.target_opportunity_id,
    routing_decision: targetChange.routing.decision,
    applied_status: targetChange.applied_status,
    invalidated_count: targetChange.impact_matrix.invalidated.length,
    unplanned_risk_count: targetChange.impact_matrix.unplanned_risk_alerts.length,
    total_reconfirm_count: counts.total_reconfirm_count,
    internal_reconfirm_count: counts.internal_reconfirm_count,
    client_reconfirm_count: counts.client_reconfirm_count,
    needs_reconfirm_count: counts.total_reconfirm_count,
    still_valid_count: targetChange.impact_matrix.still_valid.length,
    pending_tasks_count: counts.pending_tasks_count,
    all_resolved: counts.all_resolved,
    created_at: targetChange.change_event_created_at,
  };
}

export async function getWorkspaceBootstrap(
  workspaceId: string
): Promise<WorkspaceBootstrapPayload> {
  const seed = getSeedRegistry();
  const workspace = await ensureWorkspace(workspaceId);

  const [
    activeDossier,
    allPlaybooks,
    currentPlaybook,
    tasks,
    ingested,
    changeEvents,
    progressionRecords,
    dbTraces,
    universalRecords,
  ] = await Promise.all([
    getLatestAuditDossier(workspaceId, 'OPP-101'),
    listPlaybooks(workspaceId),
    getCurrentPlaybook(workspaceId, 'OPP-101'),
    listColleagueTasks(workspaceId),
    listIngestedRecords(workspaceId),
    listChangeEvents(workspaceId),
    listProgressionRecords(workspaceId),
    listExecutionTraces(workspaceId),
    getRuntimeUniversalRecords(workspaceId),
  ]);

  // 合并基线 Agent 1 Trace（如果 DB 中尚未写入重审 Trace，始终置于末尾供审阅）
  const baselineTrace: AgentExecutionTrace = {
    ...seed.opp101BaselineTrace,
    workspace_id: workspaceId,
  };
  const hasBaseline = dbTraces.some((t) => t.trace_id === baselineTrace.trace_id);
  const executionTraces = hasBaseline ? dbTraces : [...dbTraces, baselineTrace];

  const dynamicPortfolioSummaries = applyProgressionsToPortfolioSummaries(
    seed.portfolioSummaries,
    progressionRecords
  );

  const totalPipeline = dynamicPortfolioSummaries.reduce((sum, o) => sum + o.amount_cny, 0);
  const quotedPipeline = dynamicPortfolioSummaries
    .filter((o) => o.has_formal_quote)
    .reduce((sum, o) => sum + o.amount_cny, 0);
  const acceptedPipeline = dynamicPortfolioSummaries
    .filter((o) => o.quote_accepted)
    .reduce((sum, o) => sum + o.amount_cny, 0);
  const withoutFormalQuote = dynamicPortfolioSummaries.filter((o) => !o.has_formal_quote).length;
  const withoutCloseCommitment = dynamicPortfolioSummaries.filter(
    (o) => !o.has_client_close_commitment
  ).length;
  const inflatedStageCount = dynamicPortfolioSummaries.filter((o) => o.is_stage_inflated).length;

  const hydratedChangeEvents = hydrateChangeEventsWithCounts(changeEvents, tasks);

  return {
    workspace,
    snapshot_at: seed.snapshotAt,
    workspace_now_iso: getWorkspaceNowIso(workspace, { advance: false }),
    seed_fingerprint_sha256: seed.seedFingerprintSha256,
    portfolio_kpis: {
      total_accounts: seed.raw.accounts.length,
      total_opportunities: seed.raw.opportunities.length,
      total_pipeline_cny: totalPipeline,
      quoted_pipeline_cny: quotedPipeline,
      accepted_pipeline_cny: acceptedPipeline,
      without_formal_quote_count: withoutFormalQuote,
      without_client_close_commitment_count: withoutCloseCommitment,
      inflated_stage_count: inflatedStageCount,
      universal_record_count: seed.totalIndexCount,
      raw_record_count: seed.rawIndexCount,
      extension_record_count: seed.extensionIndexCount,
    },
    portfolio_summaries: dynamicPortfolioSummaries,
    internal_colleagues: seed.internalColleagues,
    baseline_dossier: seed.opp101BaselineDossier,
    active_dossier: activeDossier,
    current_playbook: currentPlaybook,
    playbooks: allPlaybooks,
    colleague_tasks: tasks,
    ingested_records: ingested,
    change_events: hydratedChangeEvents,
    progression_records: progressionRecords,
    execution_traces: executionTraces,
    recovery_banner: buildRecoveryBanner(workspace, hydratedChangeEvents, tasks),
    universal_records: universalRecords,
    preset_scenarios: seed.stressScenariosExt.scenarios,
    capability_redlines: seed.capabilitiesExt.capability_redlines,
    llm_status: detectDefaultLlmStatus(),
  };
}

// ==================== 5. 快照导出与导入（DealTruthSnapshotV1） ====================

export async function exportWorkspaceSnapshot(workspaceId: string): Promise<DealTruthSnapshotV1> {
  const seed = getSeedRegistry();
  const workspace = await ensureWorkspace(workspaceId);
  const [
    ingested,
    dossiers,
    allPlaybooks,
    tasks,
    changeEvents,
    progressions,
    traces,
  ] = await Promise.all([
    listIngestedRecords(workspaceId),
    listAuditDossiers(workspaceId),
    listPlaybooks(workspaceId),
    listColleagueTasks(workspaceId),
    listChangeEvents(workspaceId),
    listProgressionRecords(workspaceId),
    listExecutionTraces(workspaceId),
  ]);

  return {
    schema_version: '1.0',
    seed_fingerprint_sha256: seed.seedFingerprintSha256,
    exported_at: new Date().toISOString(),
    workspace_state: workspace,
    ingested_records: ingested,
    audit_dossiers: dossiers,
    playbooks: allPlaybooks,
    colleague_tasks: tasks,
    change_events: changeEvents,
    progression_records: progressions,
    execution_traces: traces,
  };
}

export async function importWorkspaceSnapshot(
  workspaceId: string,
  snapshot: DealTruthSnapshotV1
): Promise<WorkspaceBootstrapPayload> {
  const seed = getSeedRegistry();
  if (snapshot.seed_fingerprint_sha256 !== seed.seedFingerprintSha256) {
    throw new Error(
      `快照种子指纹不匹配（快照=${snapshot.seed_fingerprint_sha256.slice(0, 12)}，当前=${seed.seedFingerprintSha256.slice(0, 12)}），拒绝导入以防数据错位。`
    );
  }

  await ensureWorkspace(workspaceId);
  const db = await getDb();
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx
      .delete(schema.ingestedRecords)
      .where(eq(schema.ingestedRecords.workspace_id, workspaceId));
    await tx
      .delete(schema.auditDossiers)
      .where(eq(schema.auditDossiers.workspace_id, workspaceId));
    await tx.delete(schema.playbooks).where(eq(schema.playbooks.workspace_id, workspaceId));
    await tx
      .delete(schema.colleagueTasks)
      .where(eq(schema.colleagueTasks.workspace_id, workspaceId));
    await tx.delete(schema.changeEvents).where(eq(schema.changeEvents.workspace_id, workspaceId));
    await tx
      .delete(schema.progressionRecords)
      .where(eq(schema.progressionRecords.workspace_id, workspaceId));
    await tx
      .delete(schema.executionTraces)
      .where(eq(schema.executionTraces.workspace_id, workspaceId));
    await tx
      .delete(schema.workspaceCounters)
      .where(eq(schema.workspaceCounters.workspace_id, workspaceId));

    const importedPrefsJson = serializeWorkspaceUiPrefs({
      clock_mode: snapshot.workspace_state.clock_mode ?? 'demo',
      resolved_claim_ids: snapshot.workspace_state.resolved_claim_ids ?? [],
      completed_map_step_ids: snapshot.workspace_state.completed_map_step_ids ?? [],
    });

    await tx
      .update(schema.workspaces)
      .set({
        active_role: snapshot.workspace_state.active_role,
        active_opp_id: snapshot.workspace_state.active_opp_id,
        last_change_id: snapshot.workspace_state.last_change_id ?? null,
        ui_prefs_json: importedPrefsJson,
        updated_at: now,
      })
      .where(eq(schema.workspaces.workspace_id, workspaceId));

    for (const ing of snapshot.ingested_records) {
      await tx.insert(schema.ingestedRecords).values({
        record_id: ing.record_id,
        workspace_id: workspaceId,
        routed_opportunity_id: ing.routed_opportunity_id ?? null,
        channel_hint: ing.channel_hint ?? null,
        speaker_hint: ing.speaker_hint ?? null,
        raw_text: ing.raw_text,
        ingested_at: ing.ingested_at,
      });
    }

    for (const dos of snapshot.audit_dossiers) {
      await tx.insert(schema.auditDossiers).values({
        dossier_id: dos.dossier_id,
        workspace_id: workspaceId,
        opportunity_id: dos.opportunity_id,
        payload_json: JSON.stringify(dos),
        created_at: dos.snapshot_at || now,
      });
    }

    for (let i = 0; i < snapshot.playbooks.length; i += 1) {
      const pb = snapshot.playbooks[i];
      await tx.insert(schema.playbooks).values({
        playbook_id: pb.playbook_id,
        workspace_id: workspaceId,
        opportunity_id: pb.opportunity_id,
        version: pb.version,
        is_current: i === 0 ? 1 : 0,
        payload_json: JSON.stringify(pb),
        updated_at: pb.updated_at || now,
      });
    }

    for (const t of snapshot.colleague_tasks) {
      await tx.insert(schema.colleagueTasks).values({
        task_id: t.task_id,
        workspace_id: workspaceId,
        opportunity_id: t.opportunity_id,
        assignee_id: t.assignee_id,
        status: t.status,
        linked_change_id: t.linked_change_id ?? null,
        payload_json: JSON.stringify(t),
        updated_at: t.confirmed_at || t.created_at || now,
      });
    }

    for (const chg of snapshot.change_events) {
      await tx.insert(schema.changeEvents).values({
        change_id: chg.change_id,
        workspace_id: workspaceId,
        target_opportunity_id: chg.routing.target_opportunity_id,
        routing_decision: chg.routing.decision,
        applied_status: chg.applied_status,
        change_event_created_at: chg.change_event_created_at,
        impact_reviewed_at: chg.impact_reviewed_at ?? null,
        payload_json: JSON.stringify(chg),
      });
    }

    for (const prog of snapshot.progression_records) {
      await tx.insert(schema.progressionRecords).values({
        entry_id: prog.entry_id,
        workspace_id: workspaceId,
        opportunity_id: prog.opportunity_id,
        claimed_stage: prog.claimed_stage,
        verified_stage: prog.verified_stage,
        progression_proof_type: prog.progression_proof_type,
        gate_passed: prog.gate_passed ? 1 : 0,
        payload_json: JSON.stringify(prog),
        recorded_at: prog.recorded_at,
      });
    }

    for (const trc of snapshot.execution_traces) {
      await tx.insert(schema.executionTraces).values({
        trace_id: trc.trace_id,
        workspace_id: workspaceId,
        agent_role: trc.agent_role,
        execution_mode: trc.execution_mode,
        status: trc.status,
        payload_json: JSON.stringify({ ...trc, workspace_id: workspaceId }),
        created_at: trc.created_at,
      });
    }

    // 同步重建原子计数器最大值，防止导入快照后继续生成新 ID 撞号
    const counterSeeds: Array<[string, string[]]> = [
      ['ING', snapshot.ingested_records.map((r) => r.record_id)],
      ['CHG', snapshot.change_events.map((r) => r.change_id)],
      ['TSK', snapshot.colleague_tasks.map((r) => r.task_id)],
      ['PROG', snapshot.progression_records.map((r) => r.entry_id)],
      ['TRC', snapshot.execution_traces.map((r) => r.trace_id)],
      ['PB', snapshot.playbooks.map((r) => r.playbook_id)],
      ['DOS', snapshot.audit_dossiers.map((r) => r.dossier_id)],
    ];
    for (const [prefix, ids] of counterSeeds) {
      const re = new RegExp(`^${prefix}-(\\d+)$`);
      let maxNum = 0;
      for (const id of ids) {
        const m = re.exec(id);
        if (m) {
          const n = Number.parseInt(m[1], 10);
          if (n > maxNum) maxNum = n;
        }
      }
      if (maxNum > 0) {
        await tx.insert(schema.workspaceCounters).values({
          workspace_id: workspaceId,
          prefix,
          current_val: maxNum,
        });
      }
    }
  });

  return getWorkspaceBootstrap(workspaceId);
}
