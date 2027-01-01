/** D1-independent site maintenance configuration with a single authoritative R2 object. */
import { z } from 'zod';

import type { Env } from '../../env';

const MAINTENANCE_KEY = 'system/maintenance.json';

type MaintenanceStorage = Pick<Env, 'ENVIRONMENT' | 'GAME_MEDIA' | 'PUBLIC_MAINTENANCE'>;

/** Local dev uses the production config with a development environment override. */
function maintenanceBucket(env: MaintenanceStorage): R2Bucket {
  if (env.ENVIRONMENT !== 'production') return env.GAME_MEDIA;
  if (!env.PUBLIC_MAINTENANCE) throw new Error('Missing PUBLIC_MAINTENANCE binding');
  return env.PUBLIC_MAINTENANCE;
}

const maintenanceSchema = z
  .strictObject({
    enabled: z.boolean(),
    message: z.string().trim().min(1).max(500),
    endsAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .refine((value) => !value.enabled || value.endsAt !== null, {
    message: 'Maintenance requires an end time',
    path: ['endsAt'],
  });

export const maintenanceUpdateSchema = maintenanceSchema.refine(
  (value) => !value.enabled || (value.endsAt !== null && Date.parse(value.endsAt) > Date.now()),
  { message: 'Maintenance end time must be in the future', path: ['endsAt'] },
);

export type MaintenanceConfig = z.infer<typeof maintenanceSchema>;

const DEFAULT_MAINTENANCE: MaintenanceConfig = {
  enabled: false,
  message: '我们正在进行系统维护，暂时无法开始游戏。感谢你的耐心等待。',
  endsAt: null,
};

/** Resolve expiry on the server without a cron job or a read-time write racing newer settings. */
export async function readMaintenance(env: MaintenanceStorage): Promise<MaintenanceConfig> {
  const object = await maintenanceBucket(env).get(MAINTENANCE_KEY);
  if (object === null) {
    if (env.ENVIRONMENT === 'production')
      throw new Error('Public maintenance object not provisioned');
    return { ...DEFAULT_MAINTENANCE };
  }
  const configuration = maintenanceSchema.parse(await object.json());
  return {
    ...configuration,
    enabled:
      configuration.enabled &&
      configuration.endsAt !== null &&
      Date.parse(configuration.endsAt) > Date.now(),
  };
}

/** Persist a validated configuration without accessing the player database. */
export async function writeMaintenance(
  env: MaintenanceStorage,
  configuration: MaintenanceConfig,
): Promise<void> {
  await maintenanceBucket(env).put(MAINTENANCE_KEY, JSON.stringify(configuration), {
    httpMetadata: { contentType: 'application/json', cacheControl: 'no-store' },
  });
}
