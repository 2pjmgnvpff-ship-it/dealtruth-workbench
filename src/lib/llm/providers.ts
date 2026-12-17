import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectDefaultLlmStatus } from '../db/workspace-repo';
import type { LlmProviderType, LlmSettingsConfig } from '../types';

const SAFE_MODEL_ID_REGEX = /^[a-zA-Z0-9._:/-]+$/;

export const SUPPORTED_AGY_MODELS = new Set<string>([
  'gemini-4-hydrogen-low',
  'gemini-4-hydrogen-medium',
  'gemini-4-hydrogen-high',
  'gemini-4-hydrogen-xhigh',
  'gemini-4-carbon-low',
  'gemini-4-carbon-medium',
  'gemini-4-carbon-high',
  'gemini-4-neon-low',
  'gemini-4-neon-medium',
  'gemini-4-neon-high',
  'gemini-4-neon-xhigh',
  'claude-sonnet-5-5-low',
  'claude-sonnet-5-5-medium',
  'claude-sonnet-5-5-high',
  'claude-opus-5-5-low',
  'claude-opus-5-5-medium',
  'claude-opus-5-5-high',
]);

export type LlmErrorCode =
  | 'REQUEST_ABORTED'
  | 'AGY_NOT_FOUND'
  | 'AGY_TIMEOUT'
  | 'AGY_EXEC_ERROR'
  | 'AGY_NON_SUCCESS'
  | 'OPENAI_NO_KEY'
  | 'OPENAI_AUTH_ERROR'
  | 'OPENAI_RATE_LIMIT'
  | 'OPENAI_TIMEOUT'
  | 'OPENAI_HTTP_ERROR'
  | 'JSON_PARSE_ERROR'
  | 'SCHEMA_VALIDATION_ERROR'
  | 'VERIFIER_REJECTED'
  | 'RATE_LIMITED';

export class LlmGatewayError extends Error {
  readonly code: LlmErrorCode;
  readonly httpStatus: number;
  readonly provider: LlmProviderType;
  readonly modelName: string;
  readonly latencyMs: number;
  readonly troubleshootingHint: string;

  constructor(params: {
    code: LlmErrorCode;
    message: string;
    httpStatus: number;
    provider: LlmProviderType;
    modelName: string;
    latencyMs: number;
    troubleshootingHint: string;
  }) {
    super(params.message);
    this.name = 'LlmGatewayError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.provider = params.provider;
    this.modelName = params.modelName;
    this.latencyMs = params.latencyMs;
    this.troubleshootingHint = params.troubleshootingHint;
  }

  toSafeJson() {
    return {
      ok: false,
      error_code: this.code,
      error: this.message,
      hint: this.troubleshootingHint,
      troubleshooting_hint: this.troubleshootingHint,
      provider: this.provider,
      model_name: this.modelName,
      latency_ms: this.latencyMs,
      can_retry: this.code !== 'OPENAI_NO_KEY' && this.code !== 'AGY_NOT_FOUND',
      can_use_offline_fallback: true,
    };
  }
}

export interface ResolvedLlmConfig {
  provider: LlmProviderType;
  agyCliPath: string;
  agyModel: string;
  baseUrl: string;
  model: string;
  /** 仅驻留内存，绝不落盘、绝不打进日志或响应 */
  apiKey: string;
  isCustomUserConfig: boolean;
  allowOfflineFallback: boolean;
}

export interface RawProviderCallResult {
  rawText: string;
  provider: LlmProviderType;
  modelName: string;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  conversationId?: string;
}

function sanitizeCliPathForDisplay(
  resolvedPath: string,
  fromPathLookup: boolean,
  available: boolean
): string {
  if (!available) return '~/.local/bin/agy';
  if (fromPathLookup) return 'agy (PATH)';
  const homeDir = os.homedir();
  if (resolvedPath === homeDir || resolvedPath.startsWith(homeDir + path.sep)) {
    return `~${resolvedPath.slice(homeDir.length)}`;
  }
  return path.basename(resolvedPath) === 'agy' ? 'agy (自定义路径)' : 'agy (已配置)';
}

export function resolveAgyCliPath(): {
  available: boolean;
  cliPath: string;
  displayPath: string;
} {
  const defaultLocalPath = path.join(os.homedir(), '.local', 'bin', 'agy');
  const configured = process.env.AGY_CLI_PATH?.trim() || defaultLocalPath;
  if (fs.existsSync(configured)) {
    return {
      available: true,
      cliPath: configured,
      displayPath: sanitizeCliPathForDisplay(configured, false, true),
    };
  }
  const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of pathEntries) {
    const candidate = path.join(dir, 'agy');
    if (fs.existsSync(candidate)) {
      return {
        available: true,
        cliPath: candidate,
        displayPath: sanitizeCliPathForDisplay(candidate, true, true),
      };
    }
  }
  return {
    available: false,
    cliPath: configured,
    displayPath: sanitizeCliPathForDisplay(configured, false, false),
  };
}

export function ensureAgySandboxDir(): string {
  const sandboxDir = path.join(process.cwd(), '.agy-sandbox');
  if (!fs.existsSync(sandboxDir)) {
    fs.mkdirSync(sandboxDir, { recursive: true });
  }
  return sandboxDir;
}

export function resolveLlmConfigFromRequest(
  req?: Request | null,
  bodyOverride?: Partial<LlmSettingsConfig> & { allowOfflineFallback?: boolean }
): ResolvedLlmConfig {
  const runtime = detectDefaultLlmStatus();
  const agyInfo = resolveAgyCliPath();

  const headerProvider = req?.headers.get('x-custom-llm-provider')?.trim();
  const headerBaseUrl = req?.headers.get('x-custom-llm-base-url')?.trim();
  const headerModel = req?.headers.get('x-custom-llm-model')?.trim();
  const headerKey = req?.headers.get('x-custom-llm-key')?.trim();

  const rawProvider =
    bodyOverride?.provider ||
    (headerProvider === 'antigravity-cli' || headerProvider === 'openai-compatible'
      ? headerProvider
      : undefined) ||
    (headerKey || headerBaseUrl ? 'openai-compatible' : undefined) ||
    runtime.defaultProvider;

  const provider: LlmProviderType =
    rawProvider === 'openai-compatible' ? 'openai-compatible' : 'antigravity-cli';

  const requestedAgyModel =
    bodyOverride?.agyModel?.trim() ||
    (provider === 'antigravity-cli' ? bodyOverride?.model?.trim() || headerModel : undefined) ||
    runtime.agyDefaultModel ||
    'gemini-4-hydrogen-low';

  const agyModel =
    SAFE_MODEL_ID_REGEX.test(requestedAgyModel) && SUPPORTED_AGY_MODELS.has(requestedAgyModel)
      ? requestedAgyModel
      : runtime.agyDefaultModel || 'gemini-4-hydrogen-low';

  const baseUrl =
    bodyOverride?.baseUrl?.trim() ||
    headerBaseUrl ||
    process.env.DEMO_LLM_BASE_URL?.trim() ||
    'https://api.deepseek.com/v1';

  const model =
    (provider === 'openai-compatible'
      ? bodyOverride?.model?.trim() || headerModel
      : undefined) ||
    process.env.DEMO_LLM_MODEL?.trim() ||
    'deepseek-chat';

  const apiKey =
    bodyOverride?.apiKey?.trim() || headerKey || process.env.DEMO_LLM_API_KEY?.trim() || '';

  const isCustomUserConfig = Boolean(
    headerBaseUrl || headerKey || bodyOverride?.apiKey || bodyOverride?.baseUrl
  );

  return {
    provider,
    agyCliPath: agyInfo.cliPath,
    agyModel,
    baseUrl,
    model,
    apiKey,
    isCustomUserConfig,
    allowOfflineFallback: Boolean(bodyOverride?.allowOfflineFallback),
  };
}

export function resolveBackupLlmConfigs(primary: ResolvedLlmConfig): ResolvedLlmConfig[] {
  // 用户显式传入自定义 OpenAI 配置时，不静默切走（确保 401/错误态清晰暴露给评审）
  if (primary.isCustomUserConfig) return [];

  const backups: ResolvedLlmConfig[] = [];
  const seenKey = new Set<string>([
    primary.provider === 'antigravity-cli'
      ? `agy:${primary.agyModel}`
      : `oai:${primary.baseUrl}|${primary.model}`,
  ]);

  const pushUnique = (cfg: ResolvedLlmConfig) => {
    const sig =
      cfg.provider === 'antigravity-cli'
        ? `agy:${cfg.agyModel}`
        : `oai:${cfg.baseUrl}|${cfg.model}`;
    if (seenKey.has(sig)) return;
    seenKey.add(sig);
    backups.push(cfg);
  };

  // L2 / L3 云端备用通道：FALLBACK_LLM_* 与可选 FALLBACK2_LLM_*
  const fallbackPrefixes = ['FALLBACK_LLM', 'FALLBACK2_LLM'] as const;
  for (const prefix of fallbackPrefixes) {
    const fbProviderEnv = process.env[`${prefix}_PROVIDER`]?.trim();
    const fbApiKey = process.env[`${prefix}_API_KEY`]?.trim() || '';
    const fbBaseUrl = process.env[`${prefix}_BASE_URL`]?.trim() || '';
    const fbModel = process.env[`${prefix}_MODEL`]?.trim() || '';

    if ((!fbProviderEnv || fbProviderEnv === 'openai-compatible') && fbApiKey && fbBaseUrl) {
      pushUnique({
        ...primary,
        provider: 'openai-compatible',
        baseUrl: fbBaseUrl,
        model: fbModel || 'deepseek-chat',
        apiKey: fbApiKey,
        isCustomUserConfig: false,
      });
    }
  }

  // 主通道为 agy 时，若服务端配了 DEMO_LLM_API_KEY，则可作为备用通道
  if (primary.provider === 'antigravity-cli' && process.env.DEMO_LLM_API_KEY?.trim()) {
    pushUnique({
      ...primary,
      provider: 'openai-compatible',
      baseUrl: process.env.DEMO_LLM_BASE_URL?.trim() || 'https://api.deepseek.com/v1',
      model: process.env.DEMO_LLM_MODEL?.trim() || 'deepseek-chat',
      apiKey: process.env.DEMO_LLM_API_KEY.trim(),
      isCustomUserConfig: false,
    });
  }

  // 主通道为服务端默认 openai-compatible 时，若本机 agy 可用，则可作为备用通道
  if (primary.provider === 'openai-compatible') {
    const agy = resolveAgyCliPath();
    if (agy.available) {
      pushUnique({
        ...primary,
        provider: 'antigravity-cli',
        agyCliPath: agy.cliPath,
        agyModel: process.env.AGY_DEFAULT_MODEL?.trim() || 'gemini-4-hydrogen-low',
        isCustomUserConfig: false,
      });
    }
  }

  return backups;
}

export function resolveBackupLlmConfig(primary: ResolvedLlmConfig): ResolvedLlmConfig | null {
  return resolveBackupLlmConfigs(primary)[0] ?? null;
}

interface AgyEnvelope {
  conversation_id?: string;
  status?: string;
  response?: string;
  error?: string;
  duration_seconds?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    thinking_tokens?: number;
    total_tokens?: number;
  };
}

function parseAgyStdoutEnvelope(stdout: string): AgyEnvelope {
  const trimmed = stdout.trim();
  try {
    return JSON.parse(trimmed) as AgyEnvelope;
  } catch {
    // 若前置存在非 JSON 日志行，提取最后一个顶层 JSON 对象
    const lastBrace = trimmed.lastIndexOf('}');
    const firstBrace = trimmed.indexOf('{');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const candidate = trimmed.slice(firstBrace, lastBrace + 1);
      return JSON.parse(candidate) as AgyEnvelope;
    }
    throw new Error('无法解析 agy CLI 返回的外层 JSON 封包');
  }
}

/**
 * 通道 1：Antigravity CLI 真模型直连（安全 execFile 参数数组，严禁 shell 拼接；支持 AbortSignal 秒杀中止子进程）
 */
export async function callAntigravityCli(params: {
  systemPrompt: string;
  userPrompt: string;
  config: ResolvedLlmConfig;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<RawProviderCallResult> {
  const { systemPrompt, userPrompt, config, signal } = params;
  const startMs = Date.now();
  const agyInfo = resolveAgyCliPath();
  const model = config.agyModel || 'gemini-4-hydrogen-low';

  if (signal?.aborted) {
    throw new LlmGatewayError({
      code: 'REQUEST_ABORTED',
      message: '已取消本次运行。',
      httpStatus: 499,
      provider: 'antigravity-cli',
      modelName: model,
      latencyMs: 0,
      troubleshootingHint: '您已手动取消本次推理，可随时重新发起。',
    });
  }

  if (!agyInfo.available) {
    throw new LlmGatewayError({
      code: 'AGY_NOT_FOUND',
      message: `未检测到本机 Antigravity CLI（${agyInfo.displayPath}）。`,
      httpStatus: 503,
      provider: 'antigravity-cli',
      modelName: model,
      latencyMs: Date.now() - startMs,
      troubleshootingHint:
        '请打开「引擎诊断 → 真模型配置」切换至 OpenAI-Compatible API 并填入兼容端点与 Key，或确认本机已安装 agy。',
    });
  }

  if (!SAFE_MODEL_ID_REGEX.test(model)) {
    throw new LlmGatewayError({
      code: 'AGY_EXEC_ERROR',
      message: `非法的 Antigravity 模型标识：${model}`,
      httpStatus: 400,
      provider: 'antigravity-cli',
      modelName: model,
      latencyMs: Date.now() - startMs,
      troubleshootingHint: '请从「引擎诊断 → 真模型配置」下拉菜单选择受支持的 Gemini 4 或 Claude 模型。',
    });
  }

  const sandboxDir = ensureAgySandboxDir();
  const fullPrompt = [
    '[SYSTEM INSTRUCTIONS]',
    systemPrompt.trim(),
    '',
    '[USER TASK]',
    userPrompt.trim(),
    '',
    '[STRICT OUTPUT CONTRACT]',
    '重要：禁止调用任何文件/终端/搜索工具，请直接在单轮内仅输出一个合法的 UTF-8 JSON 对象（不要输出任何解释文字）。',
  ].join('\n');

  const execTimeoutMs = params.timeoutMs ?? 65000;
  const printTimeoutSeconds = Math.max(15, Math.min(60, Math.floor((execTimeoutMs - 5000) / 1000)));

  const args = [
    '-p',
    fullPrompt,
    '--output-format',
    'json',
    '--disable-slash-commands',
    '--model',
    model,
    '--print-timeout',
    `${printTimeoutSeconds}s`,
  ];

  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      let abortedBySignal = false;
      let forceKillTimer: ReturnType<typeof setTimeout> | null = null;

      const child = execFile(
        agyInfo.cliPath,
        args,
        {
          cwd: sandboxDir,
          env: process.env,
          timeout: execTimeoutMs,
          maxBuffer: 10 * 1024 * 1024,
          windowsHide: true,
          signal,
        },
        (error, out, stderr) => {
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
          if (forceKillTimer) {
            clearTimeout(forceKillTimer);
            forceKillTimer = null;
          }
          if (error) {
            const enriched = error as NodeJS.ErrnoException & {
              stderr?: string;
              abortedBySignal?: boolean;
            };
            enriched.stderr = stderr;
            enriched.abortedBySignal = abortedBySignal || Boolean(signal?.aborted);
            reject(enriched);
            return;
          }
          resolve(out);
        }
      );

      const onAbort = () => {
        abortedBySignal = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        forceKillTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 1200);
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
        } else {
          signal.addEventListener('abort', onAbort, { once: true });
        }
      }
    });

    const latencyMs = Date.now() - startMs;
    const envelope = parseAgyStdoutEnvelope(stdout);

    if (envelope.status && envelope.status !== 'SUCCESS') {
      throw new LlmGatewayError({
        code: 'AGY_NON_SUCCESS',
        message: `Antigravity CLI 返回非成功状态：${envelope.status}${envelope.error ? ` (${envelope.error})` : ''}`,
        httpStatus: 502,
        provider: 'antigravity-cli',
        modelName: model,
        latencyMs,
        troubleshootingHint: '可点击「重试」或切换至 gemini-4-hydrogen-low / OpenAI-Compatible API。',
      });
    }

    if (typeof envelope.response !== 'string' || !envelope.response.trim()) {
      throw new LlmGatewayError({
        code: 'AGY_NON_SUCCESS',
        message: 'Antigravity CLI 返回空响应内容。',
        httpStatus: 502,
        provider: 'antigravity-cli',
        modelName: model,
        latencyMs,
        troubleshootingHint: '请重试请求，或切换其他模型通道。',
      });
    }

    return {
      rawText: envelope.response,
      provider: 'antigravity-cli',
      modelName: model,
      latencyMs,
      promptTokens:
        typeof envelope.usage?.input_tokens === 'number' ? envelope.usage.input_tokens : null,
      completionTokens:
        typeof envelope.usage?.output_tokens === 'number' ? envelope.usage.output_tokens : null,
      conversationId: envelope.conversation_id,
    };
  } catch (err) {
    if (err instanceof LlmGatewayError) throw err;
    const latencyMs = Date.now() - startMs;
    const e = err as NodeJS.ErrnoException & {
      killed?: boolean;
      signal?: string;
      stderr?: string;
      abortedBySignal?: boolean;
    };

    if (e.abortedBySignal || signal?.aborted || e.code === 'ABORT_ERR' || e.name === 'AbortError') {
      throw new LlmGatewayError({
        code: 'REQUEST_ABORTED',
        message: '已取消本次模型推理并终止后台进程。',
        httpStatus: 499,
        provider: 'antigravity-cli',
        modelName: model,
        latencyMs,
        troubleshootingHint: '本次运行已安全中止，未写入任何脏数据，可随时重新发起。',
      });
    }

    if (e.killed || e.signal === 'SIGTERM' || /timed?\s*out/i.test(e.message ?? '')) {
      throw new LlmGatewayError({
        code: 'AGY_TIMEOUT',
        message: `Antigravity CLI 推理超时（>${Math.round(execTimeoutMs / 1000)}s）。`,
        httpStatus: 504,
        provider: 'antigravity-cli',
        modelName: model,
        latencyMs,
        troubleshootingHint:
          '请切回高速模型 gemini-4-hydrogen-low 后重试，或在「引擎诊断 → 真模型配置」配置 OpenAI-Compatible API。',
      });
    }

    const safeDetail = (e.stderr || e.message || '未知子进程错误')
      .replace(new RegExp(os.homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '~')
      .slice(0, 260);
    throw new LlmGatewayError({
      code: 'AGY_EXEC_ERROR',
      message: `Antigravity CLI 调用失败：${safeDetail}`,
      httpStatus: 502,
      provider: 'antigravity-cli',
      modelName: model,
      latencyMs,
      troubleshootingHint:
        '请确认本机 agy 登录态有效，或打开「引擎诊断 → 真模型配置」切换至 OpenAI-Compatible API。',
    });
  }
}

function buildOpenAiChatUrl(baseUrl: string): string {
  const cleaned = baseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(cleaned)) {
    return cleaned;
  }
  return `${cleaned}/chat/completions`;
}

function isLocalhostEndpoint(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url.trim());
}

/**
 * 通道 2：标准 OpenAI-Compatible Chat Completions HTTP 通道
 * 兼容 OpenAI / DeepSeek / 通义千问 / OpenRouter / Gemini 官方兼容端点 / ZCode
 * 严禁把自定义 API Key 落盘或打进日志！
 */
export async function callOpenAiCompatible(params: {
  systemPrompt: string;
  userPrompt: string;
  config: ResolvedLlmConfig;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<RawProviderCallResult> {
  const { systemPrompt, userPrompt, config, signal } = params;
  const startMs = Date.now();
  const model = config.model || 'deepseek-chat';
  const endpoint = buildOpenAiChatUrl(config.baseUrl);
  const effectiveKey = config.apiKey || (isLocalhostEndpoint(endpoint) ? 'local-dev-key' : '');

  if (signal?.aborted) {
    throw new LlmGatewayError({
      code: 'REQUEST_ABORTED',
      message: '已取消本次运行。',
      httpStatus: 499,
      provider: 'openai-compatible',
      modelName: model,
      latencyMs: 0,
      troubleshootingHint: '您已手动取消本次推理，可随时重新发起。',
    });
  }

  if (!effectiveKey) {
    throw new LlmGatewayError({
      code: 'OPENAI_NO_KEY',
      message: '当前选择 OpenAI-Compatible 通道，但未配置 API Key。',
      httpStatus: 400,
      provider: 'openai-compatible',
      modelName: model,
      latencyMs: Date.now() - startMs,
      troubleshootingHint:
        '请打开「引擎诊断 → 真模型配置」填入您的 API Key（仅存于浏览器 sessionStorage，绝不落盘），或切回本机零配置 Antigravity CLI。',
    });
  }

  const timeoutMs = params.timeoutMs ?? 42000;

  // 对推理/思考型模型自动收紧思考档，防止在云端 Serverless 60s 红线内超时
  const buildReasoningPatch = (): Record<string, unknown> => {
    const lowUrl = endpoint.toLowerCase();
    const lowModel = model.toLowerCase();
    if (lowUrl.includes('openrouter.ai')) {
      if (/(glm-5|gemini-3|gemini-4|deepseek-r1|deepseek-v4|thinking)/i.test(lowModel)) {
        return { reasoning: { effort: 'low' } };
      }
      return {};
    }
    if (lowUrl.includes('generativelanguage.googleapis.com')) {
      if (/(gemini-3|gemini-4)/i.test(lowModel) && !lowModel.includes('lite')) {
        return { reasoning_effort: 'low' };
      }
      return {};
    }
    if (lowUrl.includes('openuncensored.com')) {
      if (/(glm-5|thinking)/i.test(lowModel)) {
        return { reasoning_effort: 'low' };
      }
      return {};
    }
    return {};
  };

  const reasoningPatch = buildReasoningPatch();
  const hasReasoningPatch = Object.keys(reasoningPatch).length > 0;

  const doFetch = async (useJsonObjectFormat: boolean, useReasoningPatch: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    try {
      const payload: Record<string, unknown> = {
        model,
        temperature: params.temperature ?? 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        ...(useReasoningPatch ? reasoningPatch : {}),
      };
      if (useJsonObjectFormat) {
        payload.response_format = { type: 'json_object' };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${effectiveKey}`,
      };
      if (endpoint.toLowerCase().includes('openrouter.ai')) {
        headers['X-Title'] = 'DealTruth Workbench';
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await res.text();
      return { res, text };
    } finally {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  try {
    let useJsonFormat = true;
    let useReasoning = hasReasoningPatch;
    let { res, text } = await doFetch(useJsonFormat, useReasoning);

    // 部分中转站/模型不支持 response_format 或 reasoning 参数，自动剥离无损降级重试
    if (res.status === 400 && /response_format|json_object/i.test(text) && useJsonFormat) {
      useJsonFormat = false;
      ({ res, text } = await doFetch(useJsonFormat, useReasoning));
    }
    if (res.status === 400 && /reasoning|reasoning_effort/i.test(text) && useReasoning) {
      useReasoning = false;
      ({ res, text } = await doFetch(useJsonFormat, useReasoning));
    }

    const latencyMs = Date.now() - startMs;

    if (!res.ok) {
      const safeExcerpt = text
        .replace(/(?:sk-|ou-|AIza)[a-zA-Z0-9_-]{8,}/g, '***')
        .slice(0, 240);

      if (res.status === 401 || res.status === 403) {
        throw new LlmGatewayError({
          code: 'OPENAI_AUTH_ERROR',
          message: `模型 API 鉴权失败（HTTP ${res.status}）：请检查 API Key 权限或余额。`,
          httpStatus: 401,
          provider: 'openai-compatible',
          modelName: model,
          latencyMs,
          troubleshootingHint:
            '请打开顶栏「模型设置」核对 Base URL、Model 名称与 API Key 是否匹配，并点击「一键连通性测试」。',
        });
      }
      if (res.status === 429) {
        throw new LlmGatewayError({
          code: 'OPENAI_RATE_LIMIT',
          message: `模型服务触发限流或配额不足（HTTP 429）：${safeExcerpt}`,
          httpStatus: 429,
          provider: 'openai-compatible',
          modelName: model,
          latencyMs,
          troubleshootingHint: '请稍后点击「重试」，或在「模型设置」切换至其他可用模型/通道。',
        });
      }

      throw new LlmGatewayError({
        code: 'OPENAI_HTTP_ERROR',
        message: `OpenAI-Compatible 接口返回异常（HTTP ${res.status}）：${safeExcerpt}`,
        httpStatus: 502,
        provider: 'openai-compatible',
        modelName: model,
        latencyMs,
        troubleshootingHint: '请核对 Base URL（需含 /v1）与 Model 名称，或切换备用通道。',
      });
    }

    const parsed = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = parsed.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new LlmGatewayError({
        code: 'OPENAI_HTTP_ERROR',
        message: '模型接口返回了空的 choices[0].message.content。',
        httpStatus: 502,
        provider: 'openai-compatible',
        modelName: model,
        latencyMs,
        troubleshootingHint: '请重试请求，或切换其他模型。',
      });
    }

    return {
      rawText: content,
      provider: 'openai-compatible',
      modelName: model,
      latencyMs,
      promptTokens:
        typeof parsed.usage?.prompt_tokens === 'number' ? parsed.usage.prompt_tokens : null,
      completionTokens:
        typeof parsed.usage?.completion_tokens === 'number'
          ? parsed.usage.completion_tokens
          : null,
    };
  } catch (err) {
    if (err instanceof LlmGatewayError) throw err;
    const latencyMs = Date.now() - startMs;
    const e = err as Error;
    if (signal?.aborted) {
      throw new LlmGatewayError({
        code: 'REQUEST_ABORTED',
        message: '已取消本次模型请求。',
        httpStatus: 499,
        provider: 'openai-compatible',
        modelName: model,
        latencyMs,
        troubleshootingHint: '本次运行已安全中止，未写入任何脏数据，可随时重新发起。',
      });
    }
    if (e.name === 'AbortError' || /abort|timeout/i.test(e.message)) {
      throw new LlmGatewayError({
        code: 'OPENAI_TIMEOUT',
        message: `模型请求超时（>${Math.round(timeoutMs / 1000)}s）。`,
        httpStatus: 504,
        provider: 'openai-compatible',
        modelName: model,
        latencyMs,
        troubleshootingHint: '请检查网络可达性后点击「重试」，或切换响应更快的模型。',
      });
    }

    throw new LlmGatewayError({
      code: 'OPENAI_HTTP_ERROR',
      message: `无法连接模型端点：${e.message.replace(/(?:sk-|ou-|AIza)[a-zA-Z0-9_-]{8,}/g, '***')}`,
      httpStatus: 502,
      provider: 'openai-compatible',
      modelName: model,
      latencyMs,
      troubleshootingHint: '请检查 Base URL 网络连通性，或切回本机 Antigravity CLI 通道。',
    });
  }
}

export async function callRawProvider(params: {
  systemPrompt: string;
  userPrompt: string;
  config: ResolvedLlmConfig;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<RawProviderCallResult> {
  if (params.config.provider === 'antigravity-cli') {
    return callAntigravityCli(params);
  }
  return callOpenAiCompatible(params);
}
