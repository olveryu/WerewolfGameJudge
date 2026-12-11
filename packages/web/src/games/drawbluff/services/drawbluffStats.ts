import { parseDrawbluffPublicStats } from '@game-judge/game-engine/games/drawbluff/public';

import { publicGameStatsOptions } from '@/games/model/publicGameStats';

export const drawbluffPublicStatsOptions = (userId: string) =>
  publicGameStatsOptions('drawbluff', userId, parseDrawbluffPublicStats);
