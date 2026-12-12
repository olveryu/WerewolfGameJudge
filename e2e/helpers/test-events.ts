/**
 * The running test's event record: driver decisions (night steps, swept prompts) as structured
 * entries. The `commandFrameReport` fixture attaches it as `events.json` when a test fails or is
 * retried; nothing is printed to the console.
 */
import { test } from '@playwright/test';

export interface TestEvent {
  readonly atMs: number;
  readonly source: string;
  readonly message: string;
}

const eventsByTest = new Map<string, TestEvent[]>();

/** Append one entry to the running test's event record. */
export function recordTestEvent(source: string, message: string): void {
  const { testId } = test.info();
  const events = eventsByTest.get(testId) ?? [];
  events.push({ atMs: Date.now(), source, message });
  eventsByTest.set(testId, events);
}

/** The test's event record, removed from the registry. */
export function takeTestEvents(testId: string): readonly TestEvent[] {
  const events = eventsByTest.get(testId) ?? [];
  eventsByTest.delete(testId);
  return events;
}
