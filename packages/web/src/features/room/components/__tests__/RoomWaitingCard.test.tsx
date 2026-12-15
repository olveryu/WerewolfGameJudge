import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ROOM_KEEP_ONLINE_TEXT, RoomWaitingCard } from '../RoomWaitingCard';

describe('RoomWaitingCard', () => {
  it('draws the card in its tone with the title as a heading and no live region', () => {
    render(
      <RoomWaitingCard
        variant="card"
        tone="danger"
        icon={<svg data-testid="icon" />}
        title="内容发送失败"
        keepOnline="icon-inline"
        action={<a href="#retry">重试发送</a>}
        testId="card"
      />,
    );
    const card = screen.getByTestId('card');
    expect(card).toHaveAttribute('data-tone', 'danger');
    expect(screen.getByRole('heading', { level: 2, name: '内容发送失败' })).toBeInTheDocument();
    expect(screen.getByTestId('icon').parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText(ROOM_KEEP_ONLINE_TEXT)).toHaveAttribute('data-look', 'icon-inline');
    expect(screen.getByRole('link', { name: '重试发送' })).toBeInTheDocument();
    expect(card.querySelector('[role="status"], [aria-live]')).toBeNull();
  });

  it('leaves out the reminder, detail, own status and action unless given', () => {
    render(
      <RoomWaitingCard
        variant="card"
        tone="neutral"
        icon={<svg />}
        title="下一棒：画画"
        keepOnline={false}
        testId="card"
      />,
    );
    const card = screen.getByTestId('card');
    expect(screen.queryByText(ROOM_KEEP_ONLINE_TEXT)).not.toBeInTheDocument();
    expect(card.querySelectorAll('p')).toHaveLength(0);
  });

  it('shows the detail and the viewer’s own entry state', () => {
    render(
      <RoomWaitingCard
        variant="card"
        tone="neutral"
        icon={<svg />}
        title="本棒已结束"
        detail="马上交换任务，请不要透露刚才看到的内容。"
        selfStatus="已收稿"
        keepOnline={false}
        testId="card"
      />,
    );
    expect(screen.getByText('马上交换任务，请不要透露刚才看到的内容。')).toBeInTheDocument();
    expect(screen.getByText('已收稿')).toBeInTheDocument();
  });

  it('puts the reminder icon on its own line when asked', () => {
    render(
      <RoomWaitingCard
        variant="card"
        tone="neutral"
        icon={<svg />}
        title="正在自动收稿"
        keepOnline="icon-above"
        testId="card"
      />,
    );
    expect(screen.getByText(ROOM_KEEP_ONLINE_TEXT)).toHaveAttribute('data-look', 'icon-above');
  });

  it('draws the inline form as one success line', () => {
    render(<RoomWaitingCard variant="inline" title="已提交，等待其他玩家" testId="inline" />);
    const inline = screen.getByTestId('inline');
    expect(inline).toHaveAttribute('data-tone', 'success');
    expect(inline).toHaveTextContent('已提交，等待其他玩家');
    expect(inline.querySelector('svg[aria-hidden]')).not.toBeNull();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});
