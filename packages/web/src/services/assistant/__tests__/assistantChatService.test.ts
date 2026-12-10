/**
 * assistantChatService.test - askAssistant over the real ApiClient with a fake network: the route
 * per game, the structured body, the 401 refresh, every failure body the Worker answers with,
 * cancellation and SSE parsing.
 */
import type { AssistantChatAsk } from '@game-judge/game-engine/platform/assistant';

import {
  askAssistant,
  type AssistantAskOutcome,
  type AssistantRequestBody,
  assistantRoutePath,
} from '@/services/assistant/assistantChatService';
import { createUnsignedAccessToken, jsonResponse, requestJson } from '@/test-utils/httpClient';

const harness = await vi.hoisted(async () => {
  const { createTestApiClient } = await import('@/test-utils/httpClient');
  const assistantLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { http: createTestApiClient(), assistantLog };
});

vi.mock('@/platform/http/client', () => ({ apiClient: harness.http.client }));
vi.mock('@/utils/logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/logger')>()),
  log: { extend: () => harness.assistantLog },
}));

const { network, tokens } = harness.http;
const { assistantLog } = harness;

const scope = { gameType: 'werewolf', roomId: 'room-1' } as const;
const chatAsk: AssistantChatAsk = { kind: 'chat', text: '你好' };
const ROUTE_URL = 'https://api.test/api/games/werewolf/assistant';
const UNAVAILABLE = { tone: 'error', title: '发送失败', message: 'AI 服务暂时不可用，请稍后重试' };
const STREAM_CUT = { tone: 'error', title: '回答中断', message: '请稍后重试' };

function chatBody(overrides: Partial<AssistantRequestBody> = {}): AssistantRequestBody {
  return { context: { status: 'ongoing' }, history: [], ask: chatAsk, ...overrides };
}

function sse(chunks: readonly string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

async function ask(body = chatBody(), signal = new AbortController().signal) {
  const deltas: string[] = [];
  const outcome: AssistantAskOutcome = await askAssistant(scope, body, signal, (text) => {
    deltas.push(text);
  });
  return { outcome, deltas };
}

function signIn(): string {
  const token = createUnsignedAccessToken('u1', Date.now() / 1000 + 3600);
  tokens.saveTokens(token, 'refresh-1');
  return token;
}

describe('assistantChatService', () => {
  beforeEach(() => {
    network.requests.length = 0;
    vi.clearAllMocks();
    signIn();
  });

  it.each(['werewolf', 'avalon', 'secrethitler'] as const)(
    "asks %s at that game's declared assistant route",
    (gameType) => {
      expect(assistantRoutePath(gameType)).toBe(`/api/games/${gameType}/assistant`);
    },
  );

  it('fails fast for a game that declares no assistant route', () => {
    expect(() => assistantRoutePath('pictionary')).toThrow(
      'pictionary declares no assistant route',
    );
  });

  it('sends exactly context, history and ask with the bearer, never a system prompt', async () => {
    const token = signIn();
    network.respond(() => sse(['data: [DONE]\n\n']));
    const body = chatBody({ history: [{ role: 'user', content: '上一句' }] });

    expect((await ask(body)).outcome).toEqual({ kind: 'answered' });

    const [request] = network.requests;
    expect(request?.url).toBe(ROUTE_URL);
    expect(request?.method).toBe('POST');
    expect(request?.headers['authorization']).toBe(`Bearer ${token}`);
    expect(requestJson(request)).toEqual(body);
  });

  it('fails fast on a history longer than the shared limit', async () => {
    const history = Array.from({ length: 7 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `message ${index}`,
    }));
    await expect(ask(chatBody({ history }))).rejects.toThrow(
      'Assistant history exceeds the shared limit',
    );
    expect(network.requests).toEqual([]);
  });

  it('refreshes an expired access token once and asks again', async () => {
    const fresh = createUnsignedAccessToken('u1', Date.now() / 1000 + 7200);
    network.respond(() => jsonResponse(401, { error: 'unauthorized' }));
    network.respond(() => jsonResponse(200, { access_token: fresh, refresh_token: 'refresh-2' }));
    network.respond(() =>
      sse(['data: {"choices":[{"delta":{"content":"好"}}]}\n\n', 'data: [DONE]\n\n']),
    );

    expect(await ask()).toEqual({ outcome: { kind: 'answered' }, deltas: ['好'] });
    expect(network.requests.map((request) => request.url)).toEqual([
      ROUTE_URL,
      'https://api.test/auth/refresh',
      ROUTE_URL,
    ]);
    expect(network.requests[2]?.headers['authorization']).toBe(`Bearer ${fresh}`);
  });

  it('tells the player the sign-in is gone when the refresh is rejected', async () => {
    network.respond(() => jsonResponse(401, { error: 'token_revoked' }));
    network.respond(() => jsonResponse(401, { reason: 'INVALID_REFRESH_TOKEN' }));

    expect((await ask()).outcome).toEqual({
      kind: 'failed',
      failure: { tone: 'error', title: '发送失败', message: '登录已过期，请重新登录' },
    });
    expect(assistantLog.warn).toHaveBeenCalledWith(
      'Assistant ask unauthorized',
      expect.objectContaining({ status: 401, reason: 'AUTH_EXPIRED' }),
    );
  });

  it.each([
    [429, 'RATE_LIMITED', { tone: 'notice', title: '问得太快了', message: '稍等一会儿再问' }],
    [
      429,
      'QUOTA_EXHAUSTED',
      { tone: 'notice', title: '今天的额度用完了', message: '明天再来问吧' },
    ],
    [503, 'AI_UNAVAILABLE', UNAVAILABLE],
    [400, 'GEMINI_REQUEST_REJECTED', UNAVAILABLE],
  ])('maps the route failure %i %s to what the player sees', async (status, reason, failure) => {
    network.respond(() => jsonResponse(status, { success: false, reason }));
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure });
    const level = failure.tone === 'notice' ? assistantLog.warn : assistantLog.error;
    expect(level).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ reason }));
  });

  it('logs the schema detail of a rejected request body', async () => {
    network.respond(() =>
      jsonResponse(400, {
        success: false,
        reason: 'VALIDATION_ERROR',
        detail: 'history.1.content: Too big',
      }),
    );
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: UNAVAILABLE });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant ask failed with an unexpected response',
      expect.objectContaining({
        status: 400,
        reason: 'VALIDATION_ERROR',
        detail: 'history.1.content: Too big',
      }),
      expect.anything(),
    );
  });

  it('logs the Worker 404 of an undeployed route with its status and reason', async () => {
    network.respond(() => jsonResponse(404, { error: 'not found' }));
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: UNAVAILABLE });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant ask failed with an unexpected response',
      expect.objectContaining({ status: 404, reason: 'not found', detail: null }),
      expect.anything(),
    );
  });

  it('logs a non-JSON failure page as an invalid response', async () => {
    network.respond(
      () =>
        new Response('<html>Bad Gateway</html>', {
          status: 502,
          headers: { 'content-type': 'text/html' },
        }),
    );
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: UNAVAILABLE });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant ask failed with an unexpected response',
      expect.objectContaining({ status: 502, reason: 'response_invalid' }),
      expect.anything(),
    );
  });

  it('logs a 2xx that is not an event stream as an invalid response', async () => {
    network.respond(() => jsonResponse(200, { ok: true }));
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: UNAVAILABLE });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant reply is not an event stream',
      expect.objectContaining({
        status: 200,
        reason: 'response_invalid',
        body: '{"contentType":"application/json","hasBody":true}',
      }),
      expect.anything(),
    );
  });

  it('reports a network failure', async () => {
    network.respond(() => new TypeError('Failed to fetch'));
    expect((await ask()).outcome).toEqual({
      kind: 'failed',
      failure: { tone: 'error', title: '发送失败', message: '网络异常，请检查网络后重试' },
    });
    expect(assistantLog.warn).toHaveBeenCalledWith(
      'Assistant request failed (network)',
      expect.objectContaining({ reason: 'network' }),
      expect.anything(),
    );
  });

  it('reports a network failure, not an expired session, when the refresh is offline', async () => {
    network.respond(() => jsonResponse(401, { reason: 'TOKEN_EXPIRED' }));
    network.respond(() => new TypeError('Failed to fetch'));
    expect((await ask()).outcome).toEqual({
      kind: 'failed',
      failure: { tone: 'error', title: '发送失败', message: '网络异常，请检查网络后重试' },
    });
    expect(assistantLog.warn).not.toHaveBeenCalledWith(
      'Assistant ask unauthorized',
      expect.anything(),
    );
  });

  it('resolves cancelled when the caller aborts, keeping the text already delivered', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    network.respond(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(stream) {
              stream.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"一半"}}]}\n\n'),
              );
              // fetch errors the body of an aborted request with the abort reason.
              controller.signal.addEventListener(
                'abort',
                () => stream.error(controller.signal.reason),
                {
                  once: true,
                },
              );
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const deltas: string[] = [];
    const outcome = await askAssistant(scope, chatBody(), controller.signal, (text) => {
      deltas.push(text);
      controller.abort();
    });
    expect({ outcome, deltas }).toEqual({ outcome: { kind: 'cancelled' }, deltas: ['一半'] });
  });

  it('parses the SSE stream into deltas until [DONE]', async () => {
    network.respond(() =>
      sse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
        ': keep-alive\n',
        'data: {"choices":[{"delta":{"con',
        'tent":"好"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    expect(await ask()).toEqual({ outcome: { kind: 'answered' }, deltas: ['你', '好'] });
  });

  it('cuts the reply off on an unreadable frame instead of skipping it', async () => {
    network.respond(() => sse(['data: {invalid json}\n\n', 'data: [DONE]\n\n']));
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: STREAM_CUT });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant stream frame is invalid',
      expect.objectContaining({ reason: 'stream_frame_invalid', frame: '{invalid json}' }),
    );
  });

  it('reports a stream that ends before [DONE] as a cut-off reply', async () => {
    network.respond(() => sse(['data: {"choices":[{"delta":{"content":"一半"}}]}\n\n']));
    expect(await ask()).toEqual({
      outcome: { kind: 'failed', failure: STREAM_CUT },
      deltas: ['一半'],
    });
    expect(assistantLog.error).toHaveBeenCalledWith(
      'Assistant stream ended before [DONE]',
      expect.objectContaining({ ...scope, reason: 'stream_interrupted' }),
    );
  });

  it('reports a connection that breaks mid-stream as a cut-off reply', async () => {
    const encoder = new TextEncoder();
    network.respond(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(stream) {
              stream.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"一"}}]}\n\n'));
              stream.error(new TypeError('network connection lost'));
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    expect((await ask()).outcome).toEqual({ kind: 'failed', failure: STREAM_CUT });
    expect(assistantLog.warn).toHaveBeenCalledWith(
      'Assistant stream broke',
      expect.objectContaining({ reason: 'stream_interrupted', status: 200 }),
      expect.anything(),
    );
  });
});
