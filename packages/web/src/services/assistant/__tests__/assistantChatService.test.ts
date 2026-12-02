/**
 * assistantChatService.test - streamAssistantReply with a mocked fetch: the route per game, the
 * structured body, failure reasons, cancellation and SSE parsing.
 */
import type { AssistantChatAsk } from '@game-judge/game-engine/platform/assistant';
import type { Mock } from 'vitest';

import { API_BASE_URL } from '@/config/api';
import {
  assistantEndpoint,
  type AssistantRequestBody,
  AssistantStreamError,
  streamAssistantReply,
} from '@/services/assistant/assistantChatService';

vi.mock('@/platform/http/client', () => ({
  apiClient: { currentAccessToken: () => 'test-jwt-token' },
}));

type FetchMock = Mock<typeof fetch>;

const scope = { gameType: 'werewolf', roomId: 'room-1' } as const;
const chatAsk: AssistantChatAsk = { kind: 'chat', text: '你好' };

function chatBody(overrides: Partial<AssistantRequestBody> = {}): AssistantRequestBody {
  return {
    context: { status: 'ongoing' },
    history: [],
    ask: chatAsk,
    ...overrides,
  };
}

function stubFetch(implementation: (input: RequestInfo | URL, init?: RequestInit) => unknown) {
  const fetchMock: FetchMock = vi.fn(
    async (input, init) => implementation(input, init) as Response,
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A 200 response whose body reader yields `chunks` (encoded) and then ends. */
function stubStreamingFetch(chunks: readonly string[]) {
  const encoder = new TextEncoder();
  let chunkIndex = 0;
  const reader = {
    read: vi.fn(() => {
      const chunk = chunks[chunkIndex];
      chunkIndex += 1;
      return Promise.resolve(
        chunk === undefined
          ? { done: true, value: undefined }
          : { done: false, value: encoder.encode(chunk) },
      );
    }),
    releaseLock: vi.fn(),
  };
  return stubFetch(() => ({ ok: true, status: 200, body: { getReader: () => reader } }));
}

async function collect(generator: AsyncGenerator<unknown>): Promise<unknown[]> {
  const results: unknown[] = [];
  for await (const chunk of generator) results.push(chunk);
  return results;
}

function sentBody(fetchMock: FetchMock): unknown {
  const body = fetchMock.mock.calls[0]?.[1]?.body;
  if (typeof body !== 'string') throw new Error('Expected a JSON request body');
  return JSON.parse(body);
}

function failingFetch(status: number, body: unknown) {
  return stubFetch(() => ({ ok: false, status, json: () => Promise.resolve(body) }));
}

describe('assistantChatService', () => {
  const originalAbortSignalAny = AbortSignal.any;

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true,
      writable: true,
      value: originalAbortSignalAny,
    });
  });

  it.each(['werewolf', 'avalon', 'secrethitler'] as const)(
    "posts %s asks to that game's declared assistant route",
    (gameType) => {
      expect(assistantEndpoint(gameType)).toBe(`${API_BASE_URL}/api/games/${gameType}/assistant`);
    },
  );

  it('fails fast for a game that declares no assistant route', () => {
    expect(() => assistantEndpoint('pictionary')).toThrow('pictionary declares no assistant route');
  });

  it('sends exactly context, history and ask, never a system prompt', async () => {
    const fetchMock = stubStreamingFetch(['data: [DONE]\n\n']);
    const body = chatBody({ history: [{ role: 'user', content: '上一句' }] });

    await collect(streamAssistantReply(scope, body, new AbortController().signal));

    expect(sentBody(fetchMock)).toEqual(body);
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/games/werewolf/assistant`,
      expect.objectContaining<RequestInit>({ method: 'POST' }),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer test-jwt-token',
    });
  });

  it('fails fast on a history longer than the shared limit', async () => {
    const history = Array.from({ length: 7 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `message ${index}`,
    }));
    await expect(
      streamAssistantReply(scope, chatBody({ history }), new AbortController().signal).next(),
    ).rejects.toThrow('Assistant history exceeds the shared limit');
  });

  it('yields a network failure', async () => {
    stubFetch(() => {
      throw new TypeError('network error');
    });
    const result = await streamAssistantReply(
      scope,
      chatBody(),
      new AbortController().signal,
    ).next();
    expect(result.value).toEqual({
      type: 'failed',
      failure: { tone: 'error', title: '发送失败', message: '网络异常，请检查网络后重试' },
    });
  });

  it('re-throws AbortError', async () => {
    const abortErr = new Error('AbortError');
    abortErr.name = 'AbortError';
    stubFetch(() => {
      throw abortErr;
    });
    await expect(
      streamAssistantReply(scope, chatBody(), new AbortController().signal).next(),
    ).rejects.toThrow('AbortError');
  });

  it('keeps caller cancellation attached while reading the SSE stream', async () => {
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    const controller = new AbortController();
    const releaseDetachedRead = new AbortController();
    const abortError = new DOMException('Streaming request cancelled', 'AbortError');
    let notifyStreamReadStarted: (() => void) | null = null;
    const streamReadStarted = new Promise<void>((resolve) => {
      notifyStreamReadStarted = resolve;
    });
    const releaseLock = vi.fn();

    const fetchMock = stubFetch((_input, init) => {
      const signal = init?.signal;
      if (signal === null || signal === undefined) {
        throw new Error('Expected streaming fetch to receive an AbortSignal');
      }
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: () =>
              new Promise((_resolve, reject) => {
                if (notifyStreamReadStarted === null) {
                  throw new Error('Expected stream read observer');
                }
                notifyStreamReadStarted();
                signal.addEventListener('abort', () => reject(abortError), { once: true });
                releaseDetachedRead.signal.addEventListener('abort', () => reject(abortError), {
                  once: true,
                });
              }),
            releaseLock,
          }),
        },
      };
    });

    const generator = streamAssistantReply(scope, chatBody(), controller.signal);
    const next = generator.next();
    void next.catch(() => undefined);
    await streamReadStarted;
    controller.abort(abortError);

    const requestSignal = fetchMock.mock.calls[0]?.[1]?.signal;
    if (requestSignal === null || requestSignal === undefined) {
      throw new Error('Expected the streaming request signal');
    }
    const didRequestAbort = requestSignal.aborted;
    if (!didRequestAbort) releaseDetachedRead.abort();
    expect(didRequestAbort).toBe(true);
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [429, 'RATE_LIMITED', { tone: 'notice', title: '问得太快了', message: '稍等一会儿再问' }],
    [
      429,
      'QUOTA_EXHAUSTED',
      { tone: 'notice', title: '今天的额度用完了', message: '明天再来问吧' },
    ],
    [
      502,
      'AI_UNAVAILABLE',
      { tone: 'error', title: '发送失败', message: 'AI 服务暂时不可用，请稍后重试' },
    ],
    [
      500,
      'INTERNAL',
      { tone: 'error', title: '发送失败', message: 'AI 服务暂时不可用，请稍后重试' },
    ],
  ])('maps HTTP %i %s to what the player sees', async (status, reason, failure) => {
    failingFetch(status, { success: false, reason });
    const result = await streamAssistantReply(
      scope,
      chatBody(),
      new AbortController().signal,
    ).next();
    expect(result.value).toEqual({ type: 'failed', failure });
  });

  it('treats a failure body without a reason as a generic error', async () => {
    failingFetch(404, { error: 'not found' });
    const result = await streamAssistantReply(
      scope,
      chatBody(),
      new AbortController().signal,
    ).next();
    expect(result.value).toMatchObject({ type: 'failed', failure: { tone: 'error' } });
  });

  it('fails fast when a 200 response has no body', async () => {
    stubFetch(() => ({ ok: true, status: 200, body: null }));
    await expect(
      streamAssistantReply(scope, chatBody(), new AbortController().signal).next(),
    ).rejects.toThrow('Assistant stream response has no body');
  });

  it('parses the SSE stream into deltas', async () => {
    stubStreamingFetch([
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      ': keep-alive\n',
      'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    const results = await collect(
      streamAssistantReply(scope, chatBody(), new AbortController().signal),
    );
    expect(results).toEqual([
      { type: 'delta', content: '你' },
      { type: 'delta', content: '好' },
      { type: 'done' },
    ]);
  });

  it('stops the reply on an unreadable frame instead of skipping it', async () => {
    stubStreamingFetch(['data: {invalid json}\n\n']);
    await expect(
      collect(streamAssistantReply(scope, chatBody(), new AbortController().signal)),
    ).rejects.toBeInstanceOf(AssistantStreamError);
  });

  it('ends with done when the stream closes without [DONE]', async () => {
    stubStreamingFetch(['data: {"choices":[{"delta":{"content":"test"}}]}\n\n']);
    const results = await collect(
      streamAssistantReply(scope, chatBody(), new AbortController().signal),
    );
    expect(results).toEqual([{ type: 'delta', content: 'test' }, { type: 'done' }]);
  });
});
