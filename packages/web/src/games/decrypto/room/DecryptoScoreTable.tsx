import {
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoKeywords,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';

import { TeamScores } from '@/features/room/components/TeamResults';

import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES } from '../model/decryptoTask';
import { decryptoTeamCountsLabel } from './DecryptoHudTeams';

/** The judge's marks are authoritative, even when guesses and words differ. */
export function scoreItems(game: DecryptoGame) {
  return DECRYPTO_TEAMS.map((team) => {
    const judgement = game.tiebreakJudgements[team];
    return {
      flag: DECRYPTO_TEAM_TONES[team],
      label: DECRYPTO_TEAM_NAMES[team],
      description: decryptoTeamCountsLabel(game, team, null),
      value: `拦截 ${game.interceptions[team]} · 误解 ${game.miscommunications[team]}`,
      extra:
        judgement === null
          ? null
          : `加赛猜对 ${judgement.filter(Boolean).length}/${judgement.length}`,
    };
  });
}

/** Public keyword order is fixed at the deal. */
export function keywordItems(team: DecryptoTeam, words: DecryptoKeywords) {
  return words.map((value, index) => ({
    label: `${DECRYPTO_TEAM_NAMES[team]}关键词 ${index + 1}`,
    number: index + 1,
    tone: DECRYPTO_TEAM_TONES[team],
    value,
  }));
}

/** Public team scores in the ended room. */
export function DecryptoScoreTable({ game }: { readonly game: DecryptoGame }) {
  return <TeamScores items={scoreItems(game)} />;
}
