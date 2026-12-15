/** DrawingAnswerBanner: the round's answer, who drew it, who got it, and the drawing to open. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TESTIDS } from '@/testids';

import { DrawingAnswerBanner, type DrawingAnswerBannerGuessed } from '../DrawingAnswerBanner';

const ARTIST = { seat: 1, displayName: '小雨', avatar: { seed: 'u1', url: null } };
const PICTURE = 'data:image/png;base64,AAAA';

function renderBanner(
  guessed: DrawingAnswerBannerGuessed,
  fullscreen: { src: string; alt: string } | null = { src: PICTURE, alt: '小雨的画' },
  layout?: 'stamp',
) {
  return render(
    <DrawingAnswerBanner
      label="本轮答案"
      answer="大熊猫"
      artist={ARTIST}
      guessed={guessed}
      thumbnail={<img src={PICTURE} alt="小雨的画" />}
      fullscreen={fullscreen}
      reactions={{ sceneKey: 0, reactionsBySeat: {}, seats: [] }}
      layout={layout}
    />,
  );
}

describe('DrawingAnswerBanner', () => {
  it('tally: names the answer and the artist with the count of guessers who got it', () => {
    renderBanner({ kind: 'tally', guessed: 2, guessers: 3 });
    const banner = screen.getByRole('group', { name: '本轮答案：大熊猫' });
    expect(banner).toHaveTextContent('本轮答案大熊猫小雨 画的 ·2/3人猜中');
  });

  it('named: lists each guesser who got it, and no 猜中 line when nobody did', () => {
    const { unmount } = renderBanner({
      kind: 'named',
      people: [
        { seat: 2, displayName: '阿杰', avatar: { seed: 'u2', url: null } },
        { seat: 3, displayName: '小美', avatar: { seed: 'u3', url: null } },
      ],
    });
    expect(screen.getByTestId(TESTIDS.drawingAnswerBanner)).toHaveTextContent(
      '小雨 画的猜中阿杰小美',
    );
    unmount();
    renderBanner({ kind: 'named', people: [] });
    expect(screen.getByTestId(TESTIDS.drawingAnswerBanner)).not.toHaveTextContent('猜中');
  });

  it('stamp: the same content, the artist and guesser names truncating apart from 画的, the drawing still opening', async () => {
    renderBanner(
      {
        kind: 'named',
        people: [{ seat: 2, displayName: '阿杰', avatar: { seed: 'u2', url: null } }],
      },
      undefined,
      'stamp',
    );
    const banner = screen.getByRole('group', { name: '本轮答案：大熊猫' });
    expect(banner).toHaveAttribute('data-layout', 'stamp');
    expect(banner).toHaveTextContent('本轮答案大熊猫小雨画的猜中阿杰');
    // Only the name truncates; 「画的」 is its own element.
    expect(screen.getByText('小雨')).toHaveClass('drawing-answer-banner-by-name');
    expect(screen.getByText('阿杰')).toHaveClass('drawing-answer-banner-person-name');
    await userEvent.setup().click(screen.getByRole('button', { name: '小雨的画，全屏查看' }));
    expect(await screen.findByTestId(TESTIDS.drawingAnswerBannerFullscreenPreview)).toHaveAttribute(
      'src',
      PICTURE,
    );
  });

  it('opens the drawing fullscreen when there is an image, and shows the bare thumbnail otherwise', async () => {
    const user = userEvent.setup();
    const { unmount } = renderBanner({ kind: 'tally', guessed: 0, guessers: 3 });
    await user.click(screen.getByRole('button', { name: '小雨的画，全屏查看' }));
    expect(await screen.findByTestId(TESTIDS.drawingAnswerBannerFullscreenPreview)).toHaveAttribute(
      'src',
      PICTURE,
    );
    unmount();
    renderBanner({ kind: 'tally', guessed: 0, guessers: 3 }, null);
    expect(screen.queryByTestId(TESTIDS.drawingAnswerBannerPictureButton)).toBeNull();
    expect(screen.getByRole('img', { name: '小雨的画' })).toBeInTheDocument();
  });

  it('fails fast on a count beyond the guessers', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderBanner({ kind: 'tally', guessed: 4, guessers: 3 })).toThrow(
      '[FAIL-FAST] DrawingAnswerBanner: tally 4/3',
    );
  });
});
