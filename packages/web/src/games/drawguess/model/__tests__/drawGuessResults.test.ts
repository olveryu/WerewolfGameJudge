import { formatRankingScore } from '@/features/room/model/rankByScore';

/** The DrawGuess result presentation shared by the in-room boards and the review. */
import { DRAWGUESS_DRAWER_ZEROED_NOTE } from '../../room/components/DrawGuessDrawerZeroedNote';
import { DRAWGUESS_DRAWER_ZEROED_DETAIL, DRAWGUESS_DRAWER_ZEROED_TITLE } from '../drawGuessResults';

describe('DrawGuess result copy', () => {
  it('formats a score and composes the all-guessed note from its parts', () => {
    expect(formatRankingScore(1040)).toBe('1,040 分');
    expect(DRAWGUESS_DRAWER_ZEROED_NOTE).toBe(
      `${DRAWGUESS_DRAWER_ZEROED_TITLE}：${DRAWGUESS_DRAWER_ZEROED_DETAIL}`,
    );
    expect(DRAWGUESS_DRAWER_ZEROED_NOTE).toBe('全员猜中：画得太简单了，画手本轮 0 分');
  });
});
