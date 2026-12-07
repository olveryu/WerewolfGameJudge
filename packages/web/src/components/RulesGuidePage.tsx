/**
 * The rules page of a game (`/game/:gameType/guide/:roomCode?`): the screen header over the shared
 * rules layout. A page opened from a room (`/game/:gameType/guide/:roomCode`) goes back up to that
 * room. Every game whose guide is its rules binds `createRulesGuideScreen(<game>_RULES)` as its
 * `GuideScreen`.
 */
import './RulesGuidePage.css';

import { parseRoomCode } from '@game-judge/game-engine/platform/protocol/roomCode';
import { useParams } from 'react-router';

import { GameRules, type GameRulesDoc } from '@/components/GameRules';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TESTIDS } from '@/testids';

function RulesGuidePage({ doc }: { readonly doc: GameRulesDoc }) {
  const { roomCode } = useParams();
  return (
    <div className="rules-guide-page">
      <ScreenHeader
        title={doc.title}
        parentPath={roomCode === undefined ? '/' : `/room/${parseRoomCode(roomCode)}`}
        backTestId={TESTIDS.gameGuideBackButton}
      />
      <main>
        <GameRules doc={doc} placement="page" room={null} />
      </main>
    </div>
  );
}

/** The `GuideScreen` of a game whose guide is its rules page. */
export function createRulesGuideScreen(doc: GameRulesDoc) {
  function RulesGuideScreen() {
    return <RulesGuidePage doc={doc} />;
  }
  RulesGuideScreen.displayName = `RulesGuideScreen(${doc.gameType})`;
  return RulesGuideScreen;
}
