/**
 * Log attributes for a scene failure. Sentry Logs carry only plain attributes, so the error's
 * name, message, stack and `cause` chain are flattened here; a bitmap decode failure, for one,
 * keeps the browser's reason in `cause` (`svgTexture.ts`).
 */
export function errorReport(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) return { errorMessage: String(error) };
  const report: Record<string, string> = {
    errorName: error.name,
    errorMessage: error.message,
    errorStack: error.stack ?? '',
  };
  if (error.cause !== undefined) report.errorCause = describeCauseChain(error.cause);
  return report;
}

/** `Name: message` for each link of the cause chain, outermost first, joined by ` <- `. */
function describeCauseChain(cause: unknown): string {
  const links: string[] = [];
  let current: unknown = cause;
  while (current !== undefined) {
    if (current instanceof Error) {
      links.push(`${current.name}: ${current.message}`);
      current = current.cause;
    } else {
      links.push(typeof current === 'string' ? current : JSON.stringify(current));
      current = undefined;
    }
  }
  return links.join(' <- ');
}
