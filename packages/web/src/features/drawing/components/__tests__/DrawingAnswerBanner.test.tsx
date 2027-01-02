import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TESTIDS } from '@/testids';

import { DrawingAnswerBanner } from '../DrawingAnswerBanner';
import { DrawingResult } from '../DrawingResult';

const person = (seat: number) => ({
  seat,
  displayName: `玩家${seat}`,
  avatar: { seed: `u${seat}`, url: null },
});
const picture = 'data:image/png;base64,AAAA';
const order = {
  kind: 'order' as const,
  word: '大熊猫',
  artistPoints: 0,
  zeroed: '画手本轮 0 分',
  correct: [3, 1, 4, 2, 5].map((seat) => ({ ...person(seat), points: 100 })),
};
const ballot = {
  kind: 'ballot' as const,
  word: '小猫钓鱼',
  artistPoints: 1000,
  base: 1000,
  perVote: 500,
  correct: [{ ...person(1), bonus: 250, direct: 0 }],
  unpicked: [4, 5].map((seat) => ({
    id: `f${seat}`,
    text: `无人选${seat}`,
    authors: [person(seat)],
  })),
  picked: [1, 2, 3].map((seat) => ({
    id: `f${seat}`,
    text: `假答案${seat}`,
    authors: [person(seat)],
    fooled: [person(seat + 3)],
    points: 500,
  })),
};
describe('drawing results', () => {
  it('opens the original fullscreen only when available', async () => {
    const banner = (fullscreen: { src: string; alt: string } | null) => (
      <DrawingAnswerBanner
        result={order}
        gifts={null}
        ranking={[]}
        picture={<img src={picture} alt="小雨的画" />}
        fullscreen={fullscreen}
        reactions={{ sceneKey: 0, reactionsBySeat: {}, seats: [] }}
      />
    );
    const { rerender } = render(banner(null));
    expect(screen.queryByTestId(TESTIDS.drawingAnswerBannerPictureButton)).toBeNull();
    expect(screen.getByRole('img', { name: '小雨的画' })).toBeInTheDocument();
    rerender(banner({ src: picture, alt: '小雨的画' }));
    await userEvent.setup().click(screen.getByRole('button', { name: '小雨的画，全屏查看' }));
    expect(await screen.findByTestId(TESTIDS.drawingAnswerBannerFullscreenPreview)).toHaveAttribute(
      'src',
      picture,
    );
  });
  it('folds only guesses after the third in live play and prints all guesses in order', async () => {
    const { rerender } = render(<DrawingResult result={order} live />);
    expect(screen.getByRole('list', { name: '猜中顺序' })).toHaveTextContent(/玩家3.*玩家1.*玩家4/);
    await userEvent.setup().click(screen.getByText('查看其余 2 人的猜中顺序'));
    expect(screen.getByRole('list', { name: /第 4 至/ })).toHaveTextContent('4玩家2+1005玩家5+100');
    rerender(<DrawingResult result={order} />);
    expect(screen.queryByText(/查看其余/)).toBeNull();
    expect(screen.getByText('玩家5')).toBeVisible();
  });
  it('uses the same complete entries inline, in the sheet and in the read-only report', async () => {
    const { rerender } = render(<DrawingResult result={ballot} live />);
    const inline = screen.getByRole('list', { name: '假答案' });
    expect(within(inline).getAllByRole('listitem')).toHaveLength(2);
    const user = userEvent.setup();
    await user.click(screen.getByText(/查看全部 3 条/));
    const sheet = within(await screen.findByRole('dialog'));
    const rows = sheet.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe(inline.firstChild?.textContent);
    expect(rows[2]).toMatch(/假答案3.*1 人上当.*\+500.*玩家3.*玩家6/);
    await user.click(sheet.getByRole('button', { name: '关闭全部假答案' }));
    rerender(<DrawingResult result={ballot} />);
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(rows);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/连猜/)).toHaveTextContent('玩家1 猜中 +1,000 · 连猜 +250');
  });
});
