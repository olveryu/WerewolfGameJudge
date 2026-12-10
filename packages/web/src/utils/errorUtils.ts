/**
 * errorUtils - Shared error handling helpers
 *
 * Shared error value types and classification/message utilities for cross-module reuse.
 * No React / service / game state / Sentry dependencies.
 */

import { REASON_STEP_STALE, STEP_STALE_MESSAGE } from '@game-judge/game-engine/platform/steps';

import { SESSION_EXPIRED } from '@/config/errorMessages';
import { ApiError } from '@/platform/http/ApiError';
import { type CaughtError, isCaughtError } from '@/utils/caughtError';

import { ROOM_CHASSIS_REASON_MESSAGES } from './roomChassisReasonMessages';

/**
 * Extract a user-friendly error message from an unknown caught value.
 *
 * @param e - The caught error (unknown type)
 * @param fallback - Fallback message when `e` is not an Error instance (default: '请稍后重试')
 */
export function getErrorMessage(e: unknown, fallback = '请稍后重试'): string {
  return e instanceof Error ? e.message : fallback;
}

/** A network operation that exceeded its caller-defined deadline. */
export class NetworkTimeoutError extends Error {
  readonly operation: string;
  readonly timeoutMs: number;

  constructor(operation: string, timeoutMs: number) {
    super(`${operation} timeout after ${timeoutMs}ms`);
    this.name = 'NetworkTimeoutError';
    this.operation = operation;
    this.timeoutMs = timeoutMs;
  }
}

/**
 * The one confirmed WeChat WKWebView (iOS) abort wording.
 *
 * Standard envs throw `AbortError`/`TimeoutError` (DOMException) and are matched
 * by `name`. WeChat iOS instead rewrites an aborted fetch into a `TypeError`
 * whose message is `"AbortError: Fetch is aborted"`, losing the standard `name`.
 * Match only this proven substring — do NOT broaden to speculative variants;
 * unseen cases should surface in Sentry so we can act on real data.
 */
const WECHAT_ABORT_MESSAGE = 'fetch is aborted';

function messageMatchesAbort(message: string): boolean {
  return message.toLowerCase().includes(WECHAT_ABORT_MESSAGE);
}

/**
 * Walk `err` and its `cause` chain. `ApiError` carries its own classification and is a terminal
 * verdict; other candidates are matched heuristically and the walk continues on a miss.
 */
function errorOrCauseMatches(
  err: unknown,
  classifyApiError: (error: ApiError) => boolean,
  matches: (candidate: unknown) => boolean,
): boolean {
  let candidate = err;
  const visitedErrors = new Set<CaughtError>();

  while (isCaughtError(candidate)) {
    if (visitedErrors.has(candidate)) return false;
    visitedErrors.add(candidate);

    if (candidate instanceof ApiError) return classifyApiError(candidate);
    if (matches(candidate)) return true;
    candidate = candidate.cause;
  }

  return matches(candidate);
}

/**
 * Detect fetch AbortError or TimeoutError (user cancel / AbortSignal.timeout / network blip).
 *
 * Handles these shapes:
 * - `DOMException` with `name === 'AbortError'` (user cancel) or `name === 'TimeoutError'` (AbortSignal.timeout)
 * - Standard `Error` instance with `name === 'AbortError'`/`'TimeoutError'`, OR the WeChat WKWebView
 *   wording (it rewrites aborted fetch into `TypeError: AbortError: Fetch is aborted`)
 * - Plain object `{ message, code, details, hint }` carrying the WeChat abort wording
 * - Any supported shape nested through standard `Error.cause` links
 */
export function isAbortError(err: unknown): boolean {
  return errorOrCauseMatches(
    err,
    (error) => error.kind === 'aborted',
    (candidate) => {
      if (candidate instanceof DOMException) {
        return candidate.name === 'AbortError' || candidate.name === 'TimeoutError';
      }
      if (candidate instanceof Error) {
        return (
          candidate.name === 'AbortError' ||
          candidate.name === 'TimeoutError' ||
          messageMatchesAbort(candidate.message)
        );
      }
      if (candidate != null && typeof candidate === 'object' && 'message' in candidate) {
        return messageMatchesAbort(String(candidate.message));
      }
      return false;
    },
  );
}

/**
 * Known error message substrings that indicate a network-level failure.
 *
 * Sources:
 * - `TypeError: Failed to fetch` — Chromium (fetch API network failure)
 * - `TypeError: Network request failed` — React Native / Safari
 * - `TypeError: Load failed` — Safari (newer)
 * - `TypeError: cancelled` — Safari (request cancelled by OS)
 * - `ECONNREFUSED` / `ETIMEDOUT` — Node.js / SSR environments
 * - `network` / `fetch` (case-insensitive) — SDK error messages
 * - `Operation timed out after` — withTimeout() utility
 * - `subscribe timeout` — RealtimeService channel subscription timeout
 * - `NetworkTimeoutError` — an explicit caller-defined network operation deadline
 */
const NETWORK_ERROR_PATTERNS = [
  'failed to fetch',
  'network request failed',
  'load failed',
  'cancelled',
  'econnrefused',
  'etimedout',
  'operation timed out after',
  'subscribe timeout',
];

/**
 * Detect network-level errors (offline, DNS, timeout, connection refused).
 *
 * Network errors are "expected" in the sense that they happen when the user
 * is offline or the server is unreachable — they should NOT be reported to Sentry.
 * Use this alongside `isAbortError()` for complete fetch error classification.
 * Standard `Error.cause` links are traversed so transport wrappers preserve this classification.
 */
export function isNetworkError(err: unknown): boolean {
  return errorOrCauseMatches(
    err,
    (error) => error.kind === 'network' || error.kind === 'timeout',
    (candidate) => {
      if (candidate instanceof NetworkTimeoutError) return true;

      // TypeError is the standard error type thrown by fetch() for network failures
      const message =
        candidate instanceof Error
          ? candidate.message.toLowerCase()
          : candidate != null && typeof candidate === 'object' && 'message' in candidate
            ? String(candidate.message).toLowerCase()
            : '';

      if (!message) return false;

      return NETWORK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
    },
  );
}

/** Server reason code → user-friendly Chinese message map */
const REASON_CODE_MAP: Record<string, string> = {
  // ── Auth ──────────────────────────────────────────────────────────────────
  EMAIL_ALREADY_REGISTERED: '该邮箱已注册',
  INVALID_CREDENTIALS: '邮箱或密码错误',
  ACCOUNT_MERGE_FAILED: '账号合并失败，请稍后重试',
  TOO_MANY_ATTEMPTS: '登录尝试过于频繁，请稍后重试',
  UNAUTHORIZED: '身份验证失败',
  USER_NOT_FOUND: '用户不存在',
  TOKEN_REVOKED: SESSION_EXPIRED,
  ITEM_NOT_UNLOCKED: '物品尚未解锁',
  NO_PASSWORD: '该账户未设置密码',
  INVALID_OLD_PASSWORD: '原密码错误',
  EMAIL_SEND_FAILED: '邮件发送失败，请稍后重试',
  INVALID_OR_EXPIRED_CODE: '验证码无效或已过期',
  WECHAT_TIMEOUT: '微信服务超时，请重试',
  WECHAT_AUTH_FAILED: '微信认证失败',
  INVALID_REFRESH_TOKEN: SESSION_EXPIRED,
  WECHAT_ALREADY_BOUND: '该微信已绑定其他账号',
  // ── Room / Avatar / Share ─────────────────────────────────────────────────
  FILE_REQUIRED: '请选择文件',
  INVALID_FILE_TYPE: '文件类型无效，仅支持 JPEG/PNG/WebP',
  FILE_TOO_LARGE: '文件过大（最大 5MB）',
  INVALID_DATA: '数据格式无效',
  NOT_FOUND: '资源不存在',
  ANONYMOUS_NOT_SUPPORTED: '匿名用户不支持此操作',
  // ── Gacha ─────────────────────────────────────────────────────────────────
  NO_STATS: '请先完成一局游戏',
  INSUFFICIENT_PACKS: '卡包不足',
  INSUFFICIENT_SHARDS: '碎片不足',
  ALREADY_OWNED: '已拥有该物品',
  INVALID_ITEM: '物品不存在',
  CONFLICT: '请求冲突，请重试',
  // ── AI ────────────────────────────────────────────────────────────────────
  QUOTA_EXHAUSTED: 'AI 额度已用完',
  AI_UNAVAILABLE: 'AI 服务暂不可用', // ── Validation ─────────────────────────────────────────────────────────────────
  VALIDATION_ERROR: '输入信息格式有误',
  // ── Seat / lifecycle ──────────────────────────────────────────────────────
  // Platform room-operation codes: copy lives in roomChassisReasonMessages
  // (the one chassis table, audit item B-2) and is spread in here so this
  // map and the room presenters can never diverge.
  ...ROOM_CHASSIS_REASON_MESSAGES,
  // Game control
  invalid_status: '当前状态不允许此操作',
  role_count_mismatch: '角色数量与座位数不匹配',
  forbidden_while_audio_playing: '请等待语音播放完毕',
  // Transport
  INTERNAL_ERROR: '服务器内部错误',
  // Client API layer
  NETWORK_ERROR: '网络异常，请检查网络后重试',
  SERVER_ERROR: '服务暂时不可用，请稍后重试',
  TIMEOUT: '请求超时，请稍后重试',
  RATE_LIMITED: '操作过于频繁，请稍后重试',
  NOT_CONNECTED: '未连接到房间',
  LINK_CANCELLED: '房间连接已结束，请重新进入',
  // Night flow
  not_ongoing: '游戏不在进行中',
  no_pending_acks: '无待确认的操作',
  unknown_audio_batch: '语音批次不存在，请刷新房间',
  no_current_step: '当前步骤异常',
  not_group_confirm_step: '当前非确认步骤',
  no_player_at_seat: '该座位没有玩家',
  userId_mismatch: '身份不匹配',
  // Game engine
  invalid_step: '步骤无效',
  [REASON_STEP_STALE]: STEP_STALE_MESSAGE,
  step_mismatch: '步骤不匹配',
  role_mismatch: '角色不匹配',
  no_resolver: '当前操作暂不可用，请稍后重试',
  wolfrobot_hunter_status_not_viewed: '请先查看猎人状态',
  night_not_complete: '夜晚流程未完成',
  not_learned_hunter: '还未获知猎人信息',
  // Sheriff election
  invalid_election_phase: '当前竞选阶段不允许此操作',
  already_registered: '你已经报名上警',
  not_candidate: '你当前不是候选人',
  already_withdrawn: '你已经退水',
  not_eligible_voter: '你在本轮没有投票权',
  invalid_vote_target: '该玩家不是本轮候选人',
  pending_votes: '仍有玩家未完成投票',
  // HTTP routing
  MISSING_PARAMS: '请求信息不完整，请重试',
  INVALID_ACTION: '无法执行该操作，请重试',
  MISSING_SEAT: '座位参数缺失',
  METHOD_NOT_ALLOWED: '请求方法不允许',
  UNKNOWN_ACTION: '未知操作',
  UNKNOWN_NIGHT_ACTION: '未知夜间操作',
  host_only: '仅房主可以执行此操作',
  forbidden: '无权执行此操作',
  no_db_state: '游戏状态不可用',
};

/**
 * Translate a server reason code to a user-friendly Chinese message.
 *
 * Returns fallback if reason is undefined/null or not in the map.
 */
export function translateReasonCode(
  reason: string | undefined | null,
  fallback = '请稍后重试',
): string {
  if (!reason) return fallback;
  return REASON_CODE_MAP[reason] ?? fallback;
}

/**
 * Extract a user-facing Chinese message from an unknown error object.
 *
 * Priority:
 * 1. Structured `{ reason }` → translateReasonCode
 * 2. Error.message that matches a known reason code
 * 3. Chinese message (contains CJK characters) → return as-is
 * 4. Fallback '操作失败，请稍后重试'
 */
export function getUserFacingMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error == null) return fallback;

  // Structured error with reason code (API responses)
  if (typeof error === 'object' && 'reason' in error) {
    const reason = error.reason;
    if (typeof reason === 'string') {
      const translated = REASON_CODE_MAP[reason];
      if (translated) return translated;
    }
  }

  // Error.message
  const message = error instanceof Error ? error.message : '';
  if (message) {
    // Check if message itself is a known reason code
    const translated = REASON_CODE_MAP[message];
    if (translated) return translated;
    // Network errors (native fetch/TypeError — not from our API)
    if (isNetworkError(error)) return REASON_CODE_MAP['NETWORK_ERROR']!;
    // Chinese message — already user-friendly
    if (/[\u4e00-\u9fff]/.test(message)) return message;
  }

  return fallback;
}

/**
 * Check if an error is expected (user input / rate-limit / known rejection)
 * and should NOT be reported to Sentry.
 *
 * Accepts either a reason code string or an error object with `.reason`.
 */
const EXPECTED_ERROR_CODES = new Set([
  'EMAIL_ALREADY_REGISTERED',
  'INVALID_CREDENTIALS',
  'TOO_MANY_ATTEMPTS',
  'INVALID_OLD_PASSWORD',
  'INVALID_OR_EXPIRED_CODE',
  'NO_PASSWORD',
  'WECHAT_ALREADY_BOUND',
  'WECHAT_AUTH_FAILED',
  'ITEM_NOT_UNLOCKED',
  'VALIDATION_ERROR',
  'INSUFFICIENT_PACKS',
  'INSUFFICIENT_SHARDS',
  'ALREADY_OWNED',
  'NO_STATS',
  'AUTH_EXPIRED',
]);

export function isExpectedError(error: unknown): boolean {
  if (typeof error === 'string') return EXPECTED_ERROR_CODES.has(error);
  // error.message is the reason code after wire format unification
  if (error instanceof Error && EXPECTED_ERROR_CODES.has(error.message)) return true;
  // Also check .reason property (cfFetch attaches it)
  if (error != null && typeof error === 'object' && 'reason' in error) {
    const reason = error.reason;
    if (typeof reason === 'string' && EXPECTED_ERROR_CODES.has(reason)) return true;
  }
  return false;
}
