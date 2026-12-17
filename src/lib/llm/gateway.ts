import type { z } from 'zod';
import type { LlmProviderType } from '../types';
import {
  callRawProvider,
  LlmGatewayError,
  resolveBackupLlmConfigs,
  type RawProviderCallResult,
  type ResolvedLlmConfig,
} from './providers';

// 轻量工作区内存限流（防滥用服务端演示 Key；单 ws 每分钟最多 24 次真模型调用）
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_CALLS = 24;
const rateLimitBuckets = new Map<string, number[]>();

function checkWorkspaceRateLimit(workspaceId: string, config: ResolvedLlmConfig): void {
  // 用户自填自定义 Key 不走演示配额限流
  if (config.isCustomUserConfig) return;
  const now = Date.now();
  const timestamps = (rateLimitBuckets.get(workspaceId) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX_CALLS) {
    throw new LlmGatewayError({
      code: 'RATE_LIMITED',
      message: `演示工作区 ${workspaceId} 请求过于频繁（每分钟上限 ${RATE_LIMIT_MAX_CALLS} 次）。`,
      httpStatus: 429,
      provider: config.provider,
      modelName: config.provider === 'antigravity-cli' ? config.agyModel : config.model,
      latencyMs: 0,
      troubleshootingHint: '请等待数秒后重试，或在「模型设置」填入自有 API Key 解除演示限流。',
    });
  }
  timestamps.push(now);
  rateLimitBuckets.set(workspaceId, timestamps);
}

/**
 * 从模型输出文本中稳健提取剥离 markdown fence 与 <think> 块后的顶层 JSON 对象
 */
export function extractJsonFromLlmText(rawText: string): unknown {
  let cleaned = rawText.trim();

  // 1. 剥离推理模型可能附带的 <think>...</think>
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // 2. 剥离 ```json ... ``` 或 ``` ... ``` 代码围栏
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const inner = fenced[1].trim();
    try {
      return JSON.parse(inner);
    } catch {
      cleaned = inner;
    }
  }

  // 3. 尝试直接解析
  try {
    return JSON.parse(cleaned);
  } catch {
    // 4. 括号配平提取首个完整 JSON 对象
    const startIdx = cleaned.indexOf('{');
    if (startIdx < 0) {
      throw new Error('模型输出中未找到 JSON 对象起始符 "{"');
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = cleaned.slice(startIdx, i + 1);
          return JSON.parse(slice);
        }
      }
    }
    throw new Error('模型输出的 JSON 对象未闭合或语法损坏');
  }
}

export interface StructuredLlmInvocationResult<T> {
  data: T;
  executionMode: 'LIVE_LLM' | 'FALLBACK_RULE_ONLY';
  provider: string;
  modelName: string;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  retryCount: number;
  providerSwitchedFrom?: string;
  status: 'SUCCESS' | 'DEGRADED';
  errorMessage?: string | null;
}

export interface InvokeStructuredLlmParams<T> {
  workspaceId: string;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  config: ResolvedLlmConfig;
  /** 可选业务/红线校验器：返回 errors 非空时会触发 L1 自动自愈重试 1 次 */
  postValidate?: (data: T) => { ok: boolean; errors: string[] };
  /** L4：仅当 config.allowOfflineFallback === true 且全部真模型失败时触发 */
  offlineFallbackGenerator?: () => T;
  maxRetries?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

async function runWithL1RepairRetry<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  config: ResolvedLlmConfig;
  postValidate?: (data: T) => { ok: boolean; errors: string[] };
  maxRetries: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{
  data: T;
  rawResult: RawProviderCallResult;
  retryCount: number;
  totalLatencyMs: number;
  totalPromptTokens: number | null;
  totalCompletionTokens: number | null;
}> {
  const { systemPrompt, userPrompt, schema, config, postValidate, maxRetries, signal } = params;
  let currentUserPrompt = userPrompt;
  let retryCount = 0;
  let totalLatencyMs = 0;
  let totalPromptTokens: number | null = null;
  let totalCompletionTokens: number | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (signal?.aborted) {
      throw new LlmGatewayError({
        code: 'REQUEST_ABORTED',
        message: '已取消本次运行。',
        httpStatus: 499,
        provider: config.provider,
        modelName: config.provider === 'antigravity-cli' ? config.agyModel : config.model,
        latencyMs: totalLatencyMs,
        troubleshootingHint: '本次推理已被用户主动取消。',
      });
    }

    const rawResult = await callRawProvider({
      systemPrompt,
      userPrompt: currentUserPrompt,
      config,
      temperature: params.temperature,
      timeoutMs: params.timeoutMs,
      signal,
    });

    totalLatencyMs += rawResult.latencyMs;
    if (rawResult.promptTokens !== null) {
      totalPromptTokens = (totalPromptTokens ?? 0) + rawResult.promptTokens;
    }
    if (rawResult.completionTokens !== null) {
      totalCompletionTokens = (totalCompletionTokens ?? 0) + rawResult.completionTokens;
    }

    const validationErrors: string[] = [];
    let parsedJson: unknown = null;

    try {
      parsedJson = extractJsonFromLlmText(rawResult.rawText);
    } catch (err) {
      validationErrors.push(
        `JSON 解析失败：${err instanceof Error ? err.message : '格式非法'}`
      );
    }

    if (validationErrors.length === 0) {
      const zodRes = schema.safeParse(parsedJson);
      if (!zodRes.success) {
        const issues = zodRes.error.issues
          .slice(0, 8)
          .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`);
        validationErrors.push(...issues);
      } else if (postValidate) {
        const postRes = postValidate(zodRes.data);
        if (!postRes.ok && postRes.errors.length > 0) {
          validationErrors.push(...postRes.errors);
        } else {
          return {
            data: zodRes.data,
            rawResult,
            retryCount,
            totalLatencyMs,
            totalPromptTokens,
            totalCompletionTokens,
          };
        }
      } else {
        return {
          data: zodRes.data,
          rawResult,
          retryCount,
          totalLatencyMs,
          totalPromptTokens,
          totalCompletionTokens,
        };
      }
    }

    // 若还有 L1 重试机会，把精确 validation_errors[] 拼入修正提示
    if (attempt < maxRetries) {
      retryCount += 1;
      currentUserPrompt = [
        userPrompt,
        '',
        '【L1 自动修正指令 — 你上一次输出的 JSON 未通过严格 Schema/确定性校验器】',
        '请修复以下全部精确错误并重新仅输出一个合法 JSON 对象：',
        ...validationErrors.map((e, idx) => `${idx + 1}. ${e}`),
        '',
        `（上一次问题片段摘要：${rawResult.rawText.slice(0, 420)}）`,
      ].join('\n');
      continue;
    }

    throw new LlmGatewayError({
      code:
        parsedJson === null
          ? 'JSON_PARSE_ERROR'
          : postValidate
            ? 'VERIFIER_REJECTED'
            : 'SCHEMA_VALIDATION_ERROR',
      message: `模型输出在自愈重试 ${retryCount} 次后仍未通过校验：${validationErrors.slice(0, 3).join('；')}`,
      httpStatus: 422,
      provider: rawResult.provider,
      modelName: rawResult.modelName,
      latencyMs: totalLatencyMs,
      troubleshootingHint:
        '请重试请求，或切换推理能力更强的模型（如 gemini-4-hydrogen-medium / claude-sonnet-5-5-low）。',
    });
  }

  throw new Error('Unreachable retry loop');
}

/**
 * 统一双通道 LlmGateway（内置 L1 自愈重试 + L2 备用通道切换 + L3 结构化错误 + L4 显式离线降级）
 */
export async function invokeStructuredLlm<T>(
  params: InvokeStructuredLlmParams<T>
): Promise<StructuredLlmInvocationResult<T>> {
  const { workspaceId, config, offlineFallbackGenerator } = params;
  const maxRetries = params.maxRetries ?? 1;

  checkWorkspaceRateLimit(workspaceId, config);

  const backupConfigs = resolveBackupLlmConfigs(config);
  const overallStartMs = Date.now();
  // 在 Vercel Serverless 60s 预算下为主通道留足切换余量；在完整 Node/Docker 容器中允许更充裕推理时长
  const hasCloudBackup = backupConfigs.some((b) => b.provider === 'openai-compatible');
  const primaryTimeoutMs =
    params.timeoutMs ??
    (config.provider === 'openai-compatible'
      ? process.env.VERCEL
        ? hasCloudBackup
          ? 36000
          : 48000
        : 55000
      : undefined);

  let primaryError: LlmGatewayError | null = null;

  try {
    const res = await runWithL1RepairRetry({
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      schema: params.schema,
      config,
      postValidate: params.postValidate,
      maxRetries,
      temperature: params.temperature,
      timeoutMs: primaryTimeoutMs,
      signal: params.signal,
    });

    return {
      data: res.data,
      executionMode: 'LIVE_LLM',
      provider: res.rawResult.provider,
      modelName: res.rawResult.modelName,
      latencyMs: res.totalLatencyMs,
      promptTokens: res.totalPromptTokens,
      completionTokens: res.totalCompletionTokens,
      retryCount: res.retryCount,
      status: 'SUCCESS',
      errorMessage: null,
    };
  } catch (err) {
    if (err instanceof LlmGatewayError && err.code === 'REQUEST_ABORTED') {
      throw err;
    }
    if (params.signal?.aborted) {
      throw new LlmGatewayError({
        code: 'REQUEST_ABORTED',
        message: '已取消本次模型运行。',
        httpStatus: 499,
        provider: config.provider,
        modelName: config.provider === 'antigravity-cli' ? config.agyModel : config.model,
        latencyMs: 0,
        troubleshootingHint: '本次推理已被用户主动取消。',
      });
    }
    primaryError =
      err instanceof LlmGatewayError
        ? err
        : new LlmGatewayError({
            code: 'OPENAI_HTTP_ERROR',
            message: err instanceof Error ? err.message : '未知模型网关错误',
            httpStatus: 502,
            provider: config.provider,
            modelName: config.provider === 'antigravity-cli' ? config.agyModel : config.model,
            latencyMs: 0,
            troubleshootingHint: '请稍后重试或检查模型设置。',
          });
  }

  // L2 / L3：若配置了备用 Provider（如 FALLBACK_LLM_* / FALLBACK2_LLM_*），依次在剩余总预算内无缝自动切换
  let cumulativeLatencyMs = primaryError.latencyMs || Date.now() - overallStartMs;
  for (let idx = 0; idx < backupConfigs.length; idx += 1) {
    if (params.signal?.aborted) break;
    const backupConfig = backupConfigs[idx];
    const elapsedTotalMs = Date.now() - overallStartMs;
    const remainingBudgetMs = 54000 - elapsedTotalMs;
    if (process.env.VERCEL && remainingBudgetMs < 8000) {
      break;
    }
    const hopTimeoutMs =
      params.timeoutMs ??
      (backupConfig.provider === 'openai-compatible'
        ? Math.max(12000, Math.min(36000, process.env.VERCEL ? remainingBudgetMs : 42000))
        : undefined);
    try {
      const backupRes = await runWithL1RepairRetry({
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        schema: params.schema,
        config: backupConfig,
        postValidate: params.postValidate,
        maxRetries: idx === backupConfigs.length - 1 ? 1 : 0,
        temperature: params.temperature,
        timeoutMs: hopTimeoutMs,
        signal: params.signal,
      });

      return {
        data: backupRes.data,
        executionMode: 'LIVE_LLM',
        provider: `${backupRes.rawResult.provider} (switched from ${primaryError.modelName})`,
        modelName: backupRes.rawResult.modelName,
        latencyMs: cumulativeLatencyMs + backupRes.totalLatencyMs,
        promptTokens: backupRes.totalPromptTokens,
        completionTokens: backupRes.totalCompletionTokens,
        retryCount: backupRes.retryCount + idx + 1,
        providerSwitchedFrom: `${primaryError.provider}:${primaryError.modelName}`,
        status: 'SUCCESS',
        errorMessage: null,
      };
    } catch (backupErr) {
      if (backupErr instanceof LlmGatewayError && backupErr.code === 'REQUEST_ABORTED') {
        throw backupErr;
      }
      cumulativeLatencyMs += backupErr instanceof LlmGatewayError ? backupErr.latencyMs : 0;
      // 当前备用通道亦失败，继续尝试下一跳或落入 L3 / L4
    }
  }

  // L4：仅当调用方显式允许 allowOfflineFallback 时启用确定性规则降级，强制标红 FALLBACK_RULE_ONLY
  if (config.allowOfflineFallback && offlineFallbackGenerator) {
    return {
      data: offlineFallbackGenerator(),
      executionMode: 'FALLBACK_RULE_ONLY',
      provider: 'deterministic-offline-fallback',
      modelName: 'FALLBACK_RULE_ONLY (非真实模型运行)',
      latencyMs: primaryError.latencyMs,
      promptTokens: null,
      completionTokens: null,
      retryCount: maxRetries,
      status: 'DEGRADED',
      errorMessage: `真模型不可用（${primaryError.code}: ${primaryError.message}），已按用户显式指令降级为确定性规则。`,
    };
  }

  // L3：绝不静默伪装，抛出结构化可读错误由 API 优雅返回
  throw primaryError;
}

/**
 * 一键连通性探测（测试真实 antigravity-cli 或 openai-compatible 通道）
 */
export async function testLlmConnection(
  config: ResolvedLlmConfig,
  signal?: AbortSignal
): Promise<{
  ok: true;
  provider: LlmProviderType;
  model_name: string;
  latency_ms: number;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reply_preview: string;
  message: string;
}> {
  const candidates = [config, ...resolveBackupLlmConfigs(config)];
  let lastError: unknown = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    try {
      const res = await callRawProvider({
        systemPrompt: '你是连通性探测助手。请只返回一个严格 JSON 对象：{"ok":true,"status":"connected"}',
        userPrompt: '请立即返回 {"ok":true,"status":"connected"}',
        config: candidate,
        temperature: 0,
        timeoutMs: candidate.provider === 'antigravity-cli' ? 45000 : 15000,
        signal,
      });

      let replyPreview = res.rawText.trim().slice(0, 120);
      try {
        const parsed = extractJsonFromLlmText(res.rawText);
        replyPreview = JSON.stringify(parsed);
      } catch {
        // 连通探测只要真模型成功回复即算连通
      }

      const switchedNote = i > 0 ? `（主通道限流，已自动切至备用通道）` : '';
      return {
        ok: true,
        provider: res.provider,
        model_name: res.modelName,
        latency_ms: res.latencyMs,
        prompt_tokens: res.promptTokens,
        completion_tokens: res.completionTokens,
        reply_preview: replyPreview,
        message: `真模型连通成功${switchedNote}（${res.provider} / ${res.modelName}，耗时 ${res.latencyMs} ms）`,
      };
    } catch (err) {
      if (err instanceof LlmGatewayError && err.code === 'REQUEST_ABORTED') {
        throw err;
      }
      lastError = err;
    }
  }

  throw lastError;
}
