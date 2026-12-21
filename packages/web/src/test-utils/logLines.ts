import { vi } from 'vitest';

const levels = ['debug', 'info', 'warn', 'error'] as const;

function formatLine([message, ...details]: readonly unknown[]): string {
  return [
    String(message),
    ...details.map((value) => (value instanceof Error ? String(value) : JSON.stringify(value))),
  ].join(' ');
}

export function observeLogLines(onDebug?: (line: string) => void) {
  const spies = levels.map((level) => {
    const spy = vi.spyOn(console, level);
    if (level === 'debug' && onDebug)
      spy.mockImplementation((...args: unknown[]) => onDebug(formatLine(args)));
    return { level, spy };
  });
  return {
    lines: (level?: (typeof levels)[number]) =>
      spies
        .filter((entry) => !level || entry.level === level)
        .flatMap(({ spy }) => spy.mock.calls.map(formatLine)),
    restore: () => spies.forEach(({ spy }) => spy.mockRestore()),
  };
}
