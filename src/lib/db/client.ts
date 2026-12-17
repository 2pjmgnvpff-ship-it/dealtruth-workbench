import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

const INIT_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    workspace_id    TEXT PRIMARY KEY,
    active_role     TEXT NOT NULL DEFAULT 'S-01',
    active_opp_id   TEXT NOT NULL DEFAULT 'OPP-101',
    last_change_id  TEXT,
    ui_prefs_json   TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ingested_records (
    record_id             TEXT NOT NULL,
    workspace_id          TEXT NOT NULL,
    routed_opportunity_id TEXT,
    channel_hint          TEXT,
    speaker_hint          TEXT,
    raw_text              TEXT NOT NULL,
    ingested_at           TEXT NOT NULL,
    PRIMARY KEY (workspace_id, record_id)
  )`,
  `CREATE TABLE IF NOT EXISTS audit_dossiers (
    dossier_id     TEXT NOT NULL,
    workspace_id   TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    payload_json   TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    PRIMARY KEY (workspace_id, dossier_id)
  )`,
  `CREATE TABLE IF NOT EXISTS playbooks (
    playbook_id    TEXT NOT NULL,
    workspace_id   TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    version        TEXT NOT NULL,
    is_current     INTEGER NOT NULL DEFAULT 1,
    payload_json   TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    PRIMARY KEY (workspace_id, playbook_id)
  )`,
  `CREATE TABLE IF NOT EXISTS colleague_tasks (
    task_id           TEXT NOT NULL,
    workspace_id      TEXT NOT NULL,
    opportunity_id    TEXT NOT NULL,
    assignee_id       TEXT NOT NULL,
    status            TEXT NOT NULL,
    linked_change_id  TEXT,
    payload_json      TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    PRIMARY KEY (workspace_id, task_id)
  )`,
  `CREATE TABLE IF NOT EXISTS change_events (
    change_id               TEXT NOT NULL,
    workspace_id            TEXT NOT NULL,
    target_opportunity_id   TEXT NOT NULL,
    routing_decision        TEXT NOT NULL,
    applied_status          TEXT NOT NULL,
    change_event_created_at TEXT NOT NULL,
    impact_reviewed_at      TEXT,
    payload_json            TEXT NOT NULL,
    PRIMARY KEY (workspace_id, change_id)
  )`,
  `CREATE TABLE IF NOT EXISTS progression_records (
    entry_id               TEXT NOT NULL,
    workspace_id           TEXT NOT NULL,
    opportunity_id         TEXT NOT NULL,
    claimed_stage          TEXT NOT NULL,
    verified_stage         TEXT NOT NULL,
    progression_proof_type TEXT NOT NULL,
    gate_passed            INTEGER NOT NULL,
    payload_json           TEXT NOT NULL,
    recorded_at            TEXT NOT NULL,
    PRIMARY KEY (workspace_id, entry_id)
  )`,
  `CREATE TABLE IF NOT EXISTS execution_traces (
    trace_id       TEXT NOT NULL,
    workspace_id   TEXT NOT NULL,
    agent_role     TEXT NOT NULL,
    execution_mode TEXT NOT NULL,
    status         TEXT NOT NULL,
    payload_json   TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    PRIMARY KEY (workspace_id, trace_id)
  )`,
  `CREATE TABLE IF NOT EXISTS workspace_counters (
    workspace_id TEXT NOT NULL,
    prefix       TEXT NOT NULL,
    current_val  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (workspace_id, prefix)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_ws_assignee ON colleague_tasks(workspace_id, assignee_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_changes_ws_created ON change_events(workspace_id, change_event_created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_traces_ws_created ON execution_traces(workspace_id, created_at DESC)`,
];

export type DealTruthDb = LibSQLDatabase<typeof schema>;

interface GlobalDbHolder {
  client: Client;
  db: DealTruthDb;
  url: string;
  initPromise: Promise<void> | null;
}

const globalForDb = globalThis as unknown as {
  __dealtruthDbHolder?: GlobalDbHolder;
};

const VERCEL_FALLBACK_DB_PATH = '/tmp/dealtruth-workbench.db';

function isDirWritable(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();
  if (!configured) {
    const defaultDataDir = path.resolve(process.cwd(), 'data');
    if (process.env.VERCEL || !isDirWritable(defaultDataDir)) {
      fs.mkdirSync(path.dirname(VERCEL_FALLBACK_DB_PATH), { recursive: true });
      return `file:${VERCEL_FALLBACK_DB_PATH}`;
    }
    const absDbPath = path.join(defaultDataDir, 'workbench.db');
    return `file:${absDbPath}`;
  }
  if (configured.startsWith('file:')) {
    const rawPath = configured.slice('file:'.length);
    if (rawPath !== ':memory:' && !rawPath.startsWith(':memory:')) {
      const absPath = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      return `file:${absPath}`;
    }
  }
  return configured;
}

export function getLibsqlClient(): Client {
  const url = resolveDatabaseUrl();
  if (globalForDb.__dealtruthDbHolder && globalForDb.__dealtruthDbHolder.url === url) {
    return globalForDb.__dealtruthDbHolder.client;
  }

  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  const client = createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });
  const db = drizzle(client, { schema });

  globalForDb.__dealtruthDbHolder = {
    client,
    db,
    url,
    initPromise: null,
  };
  return client;
}

async function ensureWorkspacesUiPrefsColumn(client: Client): Promise<void> {
  const info = await client.execute('PRAGMA table_info(workspaces)');
  const hasColumn = info.rows.some((row) => String(row.name ?? row[1] ?? '') === 'ui_prefs_json');
  if (!hasColumn) {
    try {
      await client.execute('ALTER TABLE workspaces ADD COLUMN ui_prefs_json TEXT');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/duplicate column/i.test(msg)) throw err;
    }
  }
}

async function backfillExistingCounters(client: Client): Promise<void> {
  const specs: Array<{ table: string; column: string; prefix: string }> = [
    { table: 'ingested_records', column: 'record_id', prefix: 'ING' },
    { table: 'change_events', column: 'change_id', prefix: 'CHG' },
    { table: 'colleague_tasks', column: 'task_id', prefix: 'TSK' },
    { table: 'progression_records', column: 'entry_id', prefix: 'PROG' },
    { table: 'execution_traces', column: 'trace_id', prefix: 'TRC' },
    { table: 'playbooks', column: 'playbook_id', prefix: 'PB' },
    { table: 'audit_dossiers', column: 'dossier_id', prefix: 'DOS' },
  ];

  for (const spec of specs) {
    const res = await client.execute(`SELECT workspace_id, ${spec.column} AS id FROM ${spec.table}`);
    const maxByWs = new Map<string, number>();
    const re = new RegExp(`^${spec.prefix}-(\\d+)$`);
    for (const row of res.rows) {
      const wsId = String(row.workspace_id ?? row[0] ?? '');
      const id = String(row.id ?? row[1] ?? '');
      const m = re.exec(id);
      if (!wsId || !m) continue;
      const n = Number.parseInt(m[1], 10);
      if (n > (maxByWs.get(wsId) ?? 0)) maxByWs.set(wsId, n);
    }
    for (const [wsId, maxVal] of maxByWs.entries()) {
      await client.execute({
        sql: `INSERT INTO workspace_counters (workspace_id, prefix, current_val)
              VALUES (?, ?, ?)
              ON CONFLICT(workspace_id, prefix) DO UPDATE SET
                current_val = CASE WHEN excluded.current_val > current_val THEN excluded.current_val ELSE current_val END`,
        args: [wsId, spec.prefix, maxVal],
      });
    }
  }
}

export async function getDb(): Promise<DealTruthDb> {
  getLibsqlClient();
  const holder = globalForDb.__dealtruthDbHolder!;
  if (!holder.initPromise) {
    holder.initPromise = (async () => {
      if (holder.url.startsWith('file:') && !holder.url.includes(':memory:')) {
        try {
          await holder.client.execute('PRAGMA busy_timeout = 5000');
          await holder.client.execute('PRAGMA journal_mode = WAL');
        } catch {
          // 忽略不支持 PRAGMA 的托管 libSQL 连接
        }
      }
      for (const stmt of INIT_DDL_STATEMENTS) {
        await holder.client.execute(stmt);
      }
      await ensureWorkspacesUiPrefsColumn(holder.client);
      await backfillExistingCounters(holder.client);
    })().catch((err) => {
      holder.initPromise = null;
      throw err;
    });
  }
  await holder.initPromise;
  return holder.db;
}

export { schema };
