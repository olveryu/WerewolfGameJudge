/** The packs a room plays with, each with its sample picture; choosing them happens elsewhere. */
import './ForeheadThemes.css';

import type { ForeheadTheme } from '@game-judge/game-engine/games/forehead/public';

import { presentForeheadTheme } from '@/games/forehead/model/themes';
import { TESTIDS } from '@/testids';

import { ForeheadCardArt } from './ForeheadCardArt';

export function ForeheadThemes({ themes }: { readonly themes: readonly ForeheadTheme[] }) {
  return (
    // role="list": Safari drops the list role of a list styled without markers.
    <ul className="forehead-themes" role="list" data-testid={TESTIDS.foreheadThemes}>
      {themes.map((theme) => {
        const { label, cardCount, sampleCardId } = presentForeheadTheme(theme);
        return (
          <li key={theme} className="forehead-theme">
            <span className="forehead-theme-art">
              <ForeheadCardArt cardId={sampleCardId} />
            </span>
            <strong className="forehead-theme-name">{label}</strong>
            <span className="forehead-theme-count">{`${cardCount} 张`}</span>
          </li>
        );
      })}
    </ul>
  );
}
