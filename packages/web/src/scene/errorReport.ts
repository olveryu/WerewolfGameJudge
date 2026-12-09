/**
 * Log attributes for a scene failure. Sentry Logs carry only plain attributes, so the error's
 * name, message, stack and `cause` chain are flattened here; a bitmap decode failure, for one,
 * keeps the browser's reason in `cause` (`svgTexture.ts`). Callers log from a catch block or an
 * error boundary, so any thrown value and any `cause` value is described rather than thrown on:
 * one that JSON cannot represent, or a chain that loops back on itself.
 */
export function errorReport(error: unknown): Record<string, string> {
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
