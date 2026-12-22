/** Cloudflare cron composition for owner-local maintenance tasks. */

import type { Env } from '../env';
import { cleanupAnonymousUsers } from '../features/account/maintenance';
import {
  cleanupExpiredRefreshTokenFamilies,
  cleanupExpiredWechatClaims,
  cleanupOldLoginAttempts,
} from '../features/auth/maintenance';
import { WORKER_GAME_MAINTENANCE_TASKS } from '../games/catalog';
import { createLogger } from '../platform/observability/logger';
import { expireStaleRooms, reconcileRooms } from '../platform/room/maintenance';
import { RoomReconciliationError } from '../platform/room/roomSaga';
import { measureDatabaseCapacity } from '../platform/storage/capacity';

const log = createLogger('scheduled');

const ROOM_RECONCILIATION_CRON = '*/5 * * * *';
const DAILY_CLEANUP_CRON = '0 3 * * *';

function getGameMaintenanceTasks(env: Env, cron: string, nowMs: number) {
  return WORKER_GAME_MAINTENANCE_TASKS.filter((task) => task.cron === cron).map((task) => ({
    name: task.name,
    run: () => task.run(env.DB, nowMs),
  }));
}

async function runMaintenanceTasks(
  tasks: readonly { readonly name: string; run(): Promise<unknown> }[],
  scope: string,
): Promise<void> {
  const failures: Error[] = [];
  for (const task of tasks) {
    try {
      await task.run();
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      failures.push(cause);
      const context = { task: task.name, error: cause.message };
      if (cause instanceof RoomReconciliationError) log.warn(`${scope} task failed`, context);
      else log.error(`${scope} task failed`, context, cause);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} ${scope} tasks failed`);
  }
}

/** Run daily retention tasks after marking stale rooms for saga deletion. */
async function runDailyCleanup(env: Env, nowMs: number): Promise<void> {
  const tasks = [
    { name: 'room expiry', run: () => expireStaleRooms(env, nowMs) },
    { name: 'room reconciliation', run: () => reconcileRooms(env, nowMs) },
    { name: 'anonymous user cleanup', run: () => cleanupAnonymousUsers(env) },
    ...getGameMaintenanceTasks(env, DAILY_CLEANUP_CRON, nowMs),
    { name: 'database capacity', run: () => measureDatabaseCapacity(env.DB) },
    { name: 'login attempt cleanup', run: () => cleanupOldLoginAttempts(env) },
    {
      name: 'refresh-token family cleanup',
      run: () => cleanupExpiredRefreshTokenFamilies(env, nowMs),
    },
    { name: 'WeChat claim cleanup', run: () => cleanupExpiredWechatClaims(env) },
  ] as const;
  await runMaintenanceTasks(tasks, 'daily cleanup');
  log.info('cleanup complete');
}

/** Dispatch one configured cron expression; unknown schedules are configuration errors. */
export async function runScheduledCron(env: Env, cron: string, nowMs: number): Promise<void> {
  switch (cron) {
    case ROOM_RECONCILIATION_CRON:
      await runMaintenanceTasks(
        [
          { name: 'room reconciliation', run: () => reconcileRooms(env, nowMs) },
          { name: 'database capacity', run: () => measureDatabaseCapacity(env.DB) },
          ...getGameMaintenanceTasks(env, ROOM_RECONCILIATION_CRON, nowMs),
        ],
        'periodic maintenance',
      );
      return;
    case DAILY_CLEANUP_CRON:
      await runDailyCleanup(env, nowMs);
      return;
    default:
      throw new Error(`Unknown cron trigger: ${cron}`);
  }
}
