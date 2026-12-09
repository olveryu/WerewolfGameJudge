/**
 * Named loggers for the web client.
 *
 * Every entry goes to the on-screen debug panel. The console receives everything in
 * development and warn+ in production; production also forwards info+ to Sentry Structured
 * Logs with the module name and any plain-object details as attributes.
 *
 * Usage: `apiLog.warn('request failed', { status })`.
 */
import { logger as sentryLogger, reactErrorHandler } from '@sentry/react';

import { type DebugLogEntry, debugLogStore } from '@/utils/debugLogStore';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const SEVERITY: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const DEBUG_PANEL_LEVEL: Record<LogLevel, DebugLogEntry['level']> = {
  debug: 'debug',
  info: 'log',
  warn: 'warn',
  error: 'error',
};
const CONSOLE_MIN_SEVERITY = import.meta.env.DEV ? SEVERITY.debug : SEVERITY.warn;

/** A module-scoped logger. */
export interface Logger {
  debug(message: string, ...details: unknown[]): void;
  info(message: string, ...details: unknown[]): void;
  warn(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
  /** A logger for `module`, independent of this one's module name. */
  extend(module: string): Logger;
}

function isAttributes(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Error)
  );
}

function describe(detail: unknown): string {
  if (detail instanceof Error) return `${detail.name}: ${detail.message}`;
  if (typeof detail === 'string') return detail;
  return JSON.stringify(detail);
}

/**
 * An error as log attributes. An `Error` detail is not a plain object, so production keeps it out
 * of the Sentry log attributes; spread this next to it to keep the cause queryable on the line.
 * The name, message, stack and `cause` chain are flattened (a bitmap decode failure, for one,
 * keeps the browser's reason in `cause`). Callers log from a catch block or an error boundary, so
 * any thrown value and any `cause` value is described rather than thrown on: one that JSON cannot
 * represent, or a chain that loops back on itself.
 */
export function errorAttributes(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) return { errorMessage: describeValue(error) };
  const report: Record<string, string> = {
    errorName: error.name,
    errorMessage: error.message,
    errorStack: error.stack ?? '',
  };
  if (error.cause !== undefined) report.errorCause = describeCauseChain(error, error.cause);
  return report;
}

/**
 * Each thrown value's log attributes as it was thrown. React hands a caught error to the root
 * `onCaughtError` before the boundary's `componentDidCatch`, and Sentry's `reactErrorHandler`
 * appends a synthetic React ErrorBoundary error to the value's `cause` chain on every catch, so a
 * boundary that read the chain itself would log Sentry's links too. The root callbacks
 * (`reactRootErrorCallbacks`) record each value here before Sentry sees it; one value can reach
 * several boundaries, on any route, and be thrown again on every remount (a cached failure).
 */
const attributesByThrownValue = new WeakMap<object, Record<string, string>>();

/** Records `error`'s attributes once, before anything extends its `cause` chain. */
function recordThrownError(error: unknown): void {
  if (typeof error !== 'object' || error === null || attributesByThrownValue.has(error)) return;
  attributesByThrownValue.set(error, errorAttributes(error));
}

type ReactErrorCallback = ReturnType<typeof reactErrorHandler>;

/** A root error callback: records the thrown value, then Sentry reports it and extends it. */
function recordThenReport(): ReactErrorCallback {
  const report = reactErrorHandler();
  return (error, errorInfo) => {
    recordThrownError(error);
    report(error, errorInfo);
  };
}

/**
 * The React root's error callbacks (`createRoot` options in `main.tsx`). React calls the matching
 * one for every error a boundary catches, every uncaught error and every recovered one, before the
 * boundary's `componentDidCatch`; each records the thrown value (`recordThrownError`) and then
 * hands it to Sentry's `reactErrorHandler`.
 */
export const reactRootErrorCallbacks = {
  onUncaughtError: recordThenReport(),
  onCaughtError: recordThenReport(),
  onRecoverableError: recordThenReport(),
} as const;

/**
 * `error`'s attributes as recorded by `recordThrownError`, or as it is now when nothing recorded
 * it (no root handler ran, so nothing extended it). A primitive has no chain to extend.
 */
export function thrownErrorAttributes(error: unknown): Record<string, string> {
  if (typeof error !== 'object' || error === null) return errorAttributes(error);
  return attributesByThrownValue.get(error) ?? errorAttributes(error);
}

/**
 * `Name: message` for each link of the cause chain, outermost first, joined by ` <- `. A link
 * that points back into the chain is written as `[cycle]` and ends it.
 */
function describeCauseChain(error: Error, cause: unknown): string {
  const seen = new Set<unknown>([error]);
  const links: string[] = [];
  let current: unknown = cause;
  while (current !== undefined) {
    if (seen.has(current)) {
      links.push('[cycle]');
      break;
    }
    seen.add(current);
    if (!(current instanceof Error)) {
      links.push(describeValue(current));
      break;
    }
    links.push(`${current.name}: ${current.message}`);
    current = current.cause;
  }
  return links.join(' <- ');
}

/**
 * A thrown or `cause` value that is not an Error: a string as is, a function or symbol by its
 * source text or description, anything else as JSON, or by its object tag when JSON cannot
 * represent it (a cycle, a BigInt, a value JSON drops).
 */
function describeValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'function' || typeof value === 'symbol') return value.toString();
  try {
    const json: string | undefined = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch {
    // JSON cannot represent the value; the object tag below still names its kind.
  }
  return Object.prototype.toString.call(value);
}

function write(module: string, level: LogLevel, message: string, details: unknown[]): void {
  const line = `[${module}] ${message}`;
  debugLogStore.addLog([line, ...details.map(describe)].join(' '), DEBUG_PANEL_LEVEL[level]);
  if (SEVERITY[level] >= CONSOLE_MIN_SEVERITY) {
    console[level](line, ...details);
  }
  if (import.meta.env.PROD && SEVERITY[level] >= SEVERITY.info) {
    const attributes: Record<string, unknown> = { module };
    for (const detail of details) {
      if (isAttributes(detail)) Object.assign(attributes, detail);
    }
    sentryLogger[level](line, attributes);
  }
}

/** Creates a logger whose lines are prefixed with `[module]`. */
export function createLogger(module: string): Logger {
  return {
    debug: (message, ...details) => write(module, 'debug', message, details),
    info: (message, ...details) => write(module, 'info', message, details),
    warn: (message, ...details) => write(module, 'warn', message, details),
    error: (message, ...details) => write(module, 'error', message, details),
    extend: createLogger,
  };
}

/** Root logger; modules derive their own with `log.extend('Module')`. */
export const log = createLogger('App');

/** HTTP API client. */
export const apiLog = createLogger('Api');
/** Auth flow. */
export const authLog = createLogger('Auth');
/** Home page. */
export const homeLog = createLogger('Home');
/** Room screen. */
export const roomScreenLog = createLogger('RoomScreen');
/** Shared room session and command lifecycle. */
export const roomSessionLog = createLogger('RoomSession');

export const realtimeLog = createLogger('Realtime');
/** Audio playback. */
export const audioLog = createLogger('Audio');
/** Room configuration. */
export const configLog = createLogger('Config');
/** Stats / personal data. */
export const statsLog = createLogger('Stats');
/** Gacha system. */
export const gachaLog = createLogger('Gacha');
/** Review sharing. */
export const shareLog = createLogger('Share');
/** Static image assets (role portraits) that failed to load or decode. */
export const assetLog = createLogger('Asset');
