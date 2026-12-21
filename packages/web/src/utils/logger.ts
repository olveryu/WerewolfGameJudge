/**
 * Named loggers for the web client.
 *
 * A line is a message, optional attributes and, from a catch site, the caught value:
 * `apiLog.warn('request failed', { status }, error)`. Every line goes to the local buffer;
 * the console receives everything in development and warn+ in production; production
 * also forwards info+ to Sentry Structured Logs with the module name, the attributes and the
 * caught value as OpenTelemetry `exception.*` attributes.
 */
import { logger as sentryLogger, reactErrorHandler } from '@sentry/react';

import { type CaughtError, isCaughtError } from '@/utils/caughtError';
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

/**
 * An attribute value: one of the value types Sentry Structured Logs store as a typed attribute
 * (`AttributeValueType` in `@sentry/core`: a string, a number, a boolean or an array of one of
 * them), or `null` / `undefined` for an attribute the line does not have. The logger leaves those
 * out: OpenTelemetry defines a null attribute value as invalid, and Sentry would store it as text.
 * Sentry turns any other value into JSON text and reads an object with a `value` key as a
 * value-with-unit, so neither compiles here: a structured value is logged as named attributes of
 * its own. An `Error` or an `unknown` does not
 * compile either, so a caught value cannot hide in here: it goes in the logger's caught-value
 * argument, and any other value of unknown shape goes in as `describeValue(value)`.
 */
type LogAttributeValue =
  | string
  | number
  | boolean
  | readonly string[]
  | readonly number[]
  | readonly boolean[]
  | null
  | undefined;

/** The attributes of one log line. */
export type LogAttributes = { readonly [key: string]: LogAttributeValue };

/**
 * One log level. The caught value is a separate argument, like the Exception parameter of the
 * OpenTelemetry Logs API, so a thrown `undefined` is still a caught value; pass `{}` when the
 * line has no attributes.
 */
type LogMethod = (
  message: string,
  attributes?: LogAttributes,
  ...caught: readonly [] | readonly [error: unknown]
) => void;

/** A module-scoped logger. */
export interface Logger {
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
  /** A logger for `module`, independent of this one's module name. */
  extend(module: string): Logger;
}

/**
 * Cause links described on a line. Sentry's `linkedErrorsIntegration` keeps the same number of
 * `cause` links on an error event (`DEFAULT_LIMIT` 5), so a log line and the issue it explains go
 * equally deep; the limit also ends a chain that loops back on itself.
 */
const CAUSE_LINK_LIMIT = 5;

/**
 * A value of unknown shape as attribute text: a primitive or a function by its string form (a
 * string as itself, without quotes), an object as JSON, or by its object tag when JSON cannot
 * represent it (a cycle, a BigInt). The logger describes a thrown or `cause` value that is not an
 * error with it, and a caller logs any other `unknown` (an invalid stored setting, an unparsed
 * response body) as `{ value: describeValue(value) }`. The logger runs inside catch blocks, so
 * describing a value never throws over the error it reports.
 */
export function describeValue(value: unknown): string {
  if (typeof value !== 'object' || value === null) return String(value);
  try {
    return JSON.stringify(value) ?? Object.prototype.toString.call(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/** `Name: message` for an error, `describeValue` for any other value. */
function describeCaught(value: unknown): string {
  return isCaughtError(value) ? `${value.name}: ${value.message}` : describeValue(value);
}

/** The cause chain, outermost cause first, joined by ` <- `; a non-Error cause ends it. */
function describeCauseChain(error: CaughtError): string | undefined {
  const links: string[] = [];
  let cause: unknown = error.cause;
  while (cause !== undefined && links.length < CAUSE_LINK_LIMIT) {
    links.push(describeCaught(cause));
    cause = isCaughtError(cause) ? cause.cause : undefined;
  }
  return links.length === 0 ? undefined : links.join(' <- ');
}

/**
 * What a line says about its caught value: `Name: message` (or the description of a value that is
 * not an error), the stack, the cause chain and an `AggregateError`'s errors. The Sentry
 * attributes and the debug panel text are both written from it.
 */
interface CaughtDescription {
  readonly type?: string;
  readonly message: string;
  readonly stacktrace?: string;
  readonly cause?: string;
  readonly errors?: readonly string[];
}

function describeCaughtValue(caught: unknown): CaughtDescription {
  if (!isCaughtError(caught)) return { message: describeValue(caught) };
  return {
    type: caught.name,
    message: caught.message,
    stacktrace: caught.stack,
    cause: describeCauseChain(caught),
    errors: caught instanceof AggregateError ? caught.errors.map(describeCaught) : undefined,
  };
}

/**
 * Each thrown value's description as it was thrown. React hands an error a boundary catches to
 * the root `onCaughtError` before the boundary's `componentDidCatch`, and Sentry's
 * `reactErrorHandler` (`captureReactException`) appends a synthetic `React ErrorBoundary` error to
 * the end of the value's `cause` chain on every capture, so a boundary that logged the live chain
 * would log Sentry's links too. The root callbacks (`reactRootErrorCallbacks`) record each value
 * here before Sentry sees it; one value can reach several boundaries, on any route, and be thrown
 * again on every remount (a cached failure), so the first record stays.
 */
const descriptionsByThrownValue = new WeakMap<object, CaughtDescription>();

/** Records `error`'s description once, before anything extends its `cause` chain. */
function recordThrownValue(error: unknown): void {
  if (typeof error !== 'object' || error === null || descriptionsByThrownValue.has(error)) return;
  descriptionsByThrownValue.set(error, describeCaughtValue(error));
}

/** The caught value as recorded at the React root, or as it is now when nothing recorded it. */
function caughtDescription(caught: unknown): CaughtDescription {
  if (typeof caught !== 'object' || caught === null) return describeCaughtValue(caught);
  return descriptionsByThrownValue.get(caught) ?? describeCaughtValue(caught);
}

type ReactErrorCallback = ReturnType<typeof reactErrorHandler>;

/** A root error callback: records the thrown value, then Sentry reports it and extends it. */
function recordThenReport(): ReactErrorCallback {
  const report = reactErrorHandler();
  return (error, errorInfo) => {
    recordThrownValue(error);
    report(error, errorInfo);
  };
}

/**
 * The React root's error callbacks (`createRoot` options in `main.tsx`). React calls the matching
 * one for every error a boundary catches, every uncaught error and every recovered one, before the
 * boundary's `componentDidCatch`; each records the thrown value and then hands it to Sentry's
 * `reactErrorHandler`. A boundary passes the error to the logger as its caught value, and the
 * logger writes it as recorded here.
 */
export const reactRootErrorCallbacks = {
  onUncaughtError: recordThenReport(),
  onCaughtError: recordThenReport(),
  onRecoverableError: recordThenReport(),
} as const;

/**
 * The caught value as attributes. `exception.type`, `exception.message` and `exception.stacktrace`
 * are the OpenTelemetry semantic conventions for exceptions in logs. `exception.cause` (the cause
 * chain) and `exception.errors` (an `AggregateError`'s errors, one `Name: message` per line) are
 * this app's own names: OpenTelemetry defines neither. A value that is not an error has only its
 * description as `exception.message`, which the conventions require when the type is unknown.
 */
function exceptionAttributes(caught: CaughtDescription): Record<string, string> {
  const attributes: Record<string, string> = { 'exception.message': caught.message };
  if (caught.type !== undefined) attributes['exception.type'] = caught.type;
  if (caught.stacktrace !== undefined) attributes['exception.stacktrace'] = caught.stacktrace;
  if (caught.cause !== undefined) attributes['exception.cause'] = caught.cause;
  if (caught.errors !== undefined) attributes['exception.errors'] = caught.errors.join('\n');
  return attributes;
}

/** Attributes worth printing: a catch site with nothing to add passes `{}`. */
function printedAttributes(
  attributes: LogAttributes | undefined,
): readonly [] | readonly [LogAttributes] {
  return attributes === undefined || Object.keys(attributes).length === 0 ? [] : [attributes];
}

/**
 * The attributes the line has. Sentry would store a `null` as the text `"null"` and an
 * `undefined` as an empty string.
 */
function presentAttributes(attributes: LogAttributes | undefined): LogAttributes {
  return Object.fromEntries(
    Object.entries(attributes ?? {}).filter(([, value]) => value !== null && value !== undefined),
  );
}

/** The debug panel's text: readable, without stacks. */
function describeLine(
  line: string,
  attributes: LogAttributes | undefined,
  caught: CaughtDescription | undefined,
): string {
  const parts = [line, ...printedAttributes(attributes).map((shown) => JSON.stringify(shown))];
  if (caught !== undefined) {
    parts.push(caught.type === undefined ? caught.message : `${caught.type}: ${caught.message}`);
    if (caught.cause !== undefined) parts.push(`<- ${caught.cause}`);
    if (caught.errors !== undefined) parts.push(JSON.stringify(caught.errors));
  }
  return parts.join(' ');
}

function write(
  module: string,
  level: LogLevel,
  message: string,
  attributes: LogAttributes | undefined,
  caught: readonly [] | readonly [unknown],
  diagnostic?: RoomDiagnostic,
): void {
  const line = `[${module}] ${message}`;
  const description = caught.length === 1 ? caughtDescription(caught[0]) : undefined;
  debugLogStore.addLog(
    describeLine(line, attributes, description),
    DEBUG_PANEL_LEVEL[level],
    diagnostic,
  );
  if (SEVERITY[level] >= CONSOLE_MIN_SEVERITY) {
    // The console keeps the native error: expandable, with its cause and source links.
    console[level](line, ...printedAttributes(attributes), ...caught);
  }
  if (import.meta.env.PROD && SEVERITY[level] >= SEVERITY.info) {
    // Line attributes win over exception-derived ones, as the OpenTelemetry Logs SDK requires;
    // `module` names the logger, so it is written last and no line attribute replaces it.
    sentryLogger[level](line, {
      ...(description === undefined ? {} : exceptionAttributes(description)),
      ...presentAttributes(attributes),
      module,
    });
  }
}

type RoomDiagnostic = LogAttributes & { readonly roomCode: string; readonly event: string };

/** Diagnostic checkpoints are searchable logs, not exceptions. Only these reach the room inspector. */
export function writeRoomDiagnostic(fields: RoomDiagnostic): void {
  try {
    write('RoomDiagnostics', 'info', fields.event, fields, [], fields);
  } catch (error) {
    // A failed telemetry sink must not turn a sent command into a transport failure.
    console.error('[RoomDiagnostics] Failed to record checkpoint', fields.event, error);
  }
}

/** Creates a logger whose lines are prefixed with `[module]`. */
export function createLogger(module: string): Logger {
  return {
    debug: (message, attributes, ...caught) => write(module, 'debug', message, attributes, caught),
    info: (message, attributes, ...caught) => write(module, 'info', message, attributes, caught),
    warn: (message, attributes, ...caught) => write(module, 'warn', message, attributes, caught),
    error: (message, attributes, ...caught) => write(module, 'error', message, attributes, caught),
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
