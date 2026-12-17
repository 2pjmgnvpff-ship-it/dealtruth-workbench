import { buildWorkspaceSetCookieHeader } from '../db/workspace-repo';
import type { AgentProgressStageEvent } from '../types';

export function wantsEventStream(req: Request): boolean {
  const accept = req.headers.get('accept') ?? '';
  return accept.toLowerCase().includes('text/event-stream');
}

function formatSseEvent(eventName: string, data: unknown): Uint8Array {
  const encoder = new TextEncoder();
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  return encoder.encode(`event: ${eventName}\ndata: ${payload}\n\n`);
}

function formatSseComment(comment: string): Uint8Array {
  return new TextEncoder().encode(`: ${comment}\n\n`);
}

export interface AgentSseRunnerContext {
  signal: AbortSignal;
  emitStage: (stage: 1 | 2 | 3 | 4, label: string, detail: string) => void;
}

/**
 * 构建真实分阶段 SSE 响应流：
 * - 实时推送 event: stage ({ stage, label, detail, elapsed_ms })
 * - 每 8 秒发送注释心跳防代理断连
 * - 将 req.signal 与 stream.cancel() 双重绑定至 AbortController，用户点击「取消运行」秒杀底层推理
 * - 完成后推送 event: result（与标准 JSON 载荷 100% 同构），异常推送 event: error
 */
export function createAgentSseResponse(params: {
  req: Request;
  workspaceId: string;
  run: (ctx: AgentSseRunnerContext) => Promise<unknown>;
  mapError: (err: unknown) => Record<string, unknown>;
}): Response {
  const { req, workspaceId, run, mapError } = params;
  const startedAt = Date.now();
  const controller = new AbortController();

  const onReqAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
  };
  if (req.signal.aborted) {
    controller.abort();
  } else {
    req.signal.addEventListener('abort', onReqAbort, { once: true });
  }

  let closed = false;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    closed = true;
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    req.signal.removeEventListener('abort', onReqAbort);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed || controller.signal.aborted) return;
        try {
          streamController.enqueue(chunk);
        } catch {
          closed = true;
        }
      };

      const safeClose = () => {
        if (closed) return;
        cleanup();
        try {
          streamController.close();
        } catch {
          // stream already closed
        }
      };

      keepAliveTimer = setInterval(() => {
        safeEnqueue(formatSseComment(`keep-alive ${Date.now() - startedAt}ms`));
      }, 8000);

      const emitStage = (stage: 1 | 2 | 3 | 4, label: string, detail: string) => {
        const evt: AgentProgressStageEvent = {
          stage,
          label,
          detail,
          elapsed_ms: Date.now() - startedAt,
        };
        safeEnqueue(formatSseEvent('stage', evt));
      };

      void (async () => {
        try {
          const resultPayload = await run({
            signal: controller.signal,
            emitStage,
          });
          safeEnqueue(formatSseEvent('result', resultPayload));
        } catch (err) {
          if (!controller.signal.aborted && !closed) {
            safeEnqueue(formatSseEvent('error', mapError(err)));
          }
        } finally {
          safeClose();
        }
      })();
    },
    cancel() {
      if (!controller.signal.aborted) {
        controller.abort();
      }
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Set-Cookie': buildWorkspaceSetCookieHeader(workspaceId),
    },
  });
}
