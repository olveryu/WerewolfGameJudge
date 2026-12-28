import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { countSetting, toggleSetting } from '../../model/RoomGameSetting';
import { BoardInfoContent } from '../BoardInfoContent';
import { RoomGameSettings, RoomGameSummary } from '../RoomGameSummary';

describe('RoomGameSummary', () => {
  it('keeps a one-role faction label and a neutral identity label', () => {
    render(
      <BoardInfoContent
        sections={[
          {
            title: '狼人',
            tone: 'wolf',
            items: [{ roleId: 'wolf', displayName: '狼人', count: 2 }],
          },
          {
            title: '身份',
            tone: 'muted',
            items: [{ roleId: 'civilian', displayName: '平民', count: 4, tone: 'villager' }],
          },
        ]}
        onRolePress={vi.fn()}
        footer={null}
      />,
    );
    expect(screen.getByText('狼人')).toBeVisible();
    expect(screen.getByText('身份')).toBeVisible();
    expect(screen.getByRole('button', { name: '狼人×2' })).toBeVisible();
    expect(screen.queryByText('平民')).toBeNull();
    expect(screen.getByRole('button', { name: '平民×4' })).toBeVisible();
  });

  it.each([false, true])(
    'keeps one named role action and count with portrait=%s',
    async (illustrated) => {
      const onRolePress = vi.fn();
      render(
        <BoardInfoContent
          sections={[
            {
              title: '角色',
              tone: 'god',
              items: [{ roleId: 'seer', displayName: '长名字的预言家', count: 2 }],
            },
          ]}
          getPortrait={
            illustrated
              ? (roleId) => ({ gameType: 'werewolf', roleId, url: '/seer.webp' })
              : undefined
          }
          onRolePress={onRolePress}
          footer={null}
        />,
      );
      const role = screen.getByRole('button', { name: '长名字的预言家×2' });
      expect(role.querySelectorAll('img')).toHaveLength(illustrated ? 1 : 0);
      await userEvent.click(role);
      expect(onRolePress).toHaveBeenCalledWith('seer');
    },
  );

  it('places public settings after the role composition', () => {
    const { container } = render(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[
          { icon: 'ballot', label: '投票方式', value: '公投' },
          countSetting('flag', '否决上限', 5, '次'),
        ]}
        lineup={{
          sections: [
            {
              title: '角色',
              tone: 'god',
              items: [{ roleId: 'seer', displayName: '预言家', count: 1 }],
            },
          ],
          onRolePress: vi.fn(),
        }}
      />,
    );

    const content = container.querySelector('.room-game-summary-content');
    const roles = screen.getByRole('button', { name: '预言家' });
    const settings = screen.getByText('投票方式').closest('dl');
    expect(content?.firstElementChild).toContainElement(roles);
    expect(content?.lastElementChild).toBe(settings);
    expect(screen.getByText('否决上限')).toBeInTheDocument();
  });

  it('keeps the same read-only art, seals and complete values in both surfaces without interpreting text', () => {
    const settings = [
      toggleSetting('star', '规则甲', true),
      toggleSetting('potion', '规则乙', false),
      countSetting('cards', '牌数', 120, '张', '共 '),
      { icon: 'scroll', label: '记录', value: '开' },
      { icon: 'dice', label: '工具', value: '身份牌、骰子、计时器、投票、随机分组' },
    ] as const;
    const { rerender } = render(
      <RoomGameSummary title="测试" playerCount={6} settings={settings} />,
    );
    function readSettings() {
      const values = screen.getAllByRole('definition');
      expect(values.map((value) => value.textContent)).toEqual([
        '开',
        '关',
        '共 120 张',
        '开',
        settings[4].value,
      ]);
      expect(values.map((value) => value.dataset.enabled)).toEqual([
        'true',
        'false',
        undefined,
        undefined,
        undefined,
      ]);
      expect(values[2]?.querySelector('strong')).toHaveTextContent('120');
      expect(screen.queryByRole('switch')).toBeNull();
      return screen.getAllByRole('term').map((term) => {
        const art = term.querySelector('img');
        expect(art).toHaveAttribute('alt', '');
        return art?.src;
      });
    }
    const lobbyArt = readSettings();
    expect(new Set(lobbyArt).size).toBe(settings.length);
    rerender(<RoomGameSettings settings={settings} />);
    expect(readSettings()).toEqual(lobbyArt);
  });

  it('places the collapse control after the title and toggles from either control', async () => {
    const user = userEvent.setup();
    const onRolePress = vi.fn();
    const { container } = render(
      <RoomGameSummary
        title="测试游戏"
        playerCount={9}
        collapsed={false}
        lineup={{
          sections: [
            {
              title: '神职',
              tone: 'god',
              items: [{ roleId: 'seer', displayName: '预言家', count: 1 }],
            },
          ],
          onRolePress,
        }}
      />,
    );

    const header = container.querySelector<HTMLElement>('.room-game-summary-title');
    expect(header).not.toBeNull();
    if (!header) throw new Error('Missing board header');
    expect(
      within(header)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['板子']);
    expect(screen.getByRole('group', { name: '测试游戏（9人）' })).toContainElement(header);

    await user.click(screen.getByRole('button', { name: '预言家' }));
    expect(onRolePress).toHaveBeenCalledWith('seer');
    expect(container.querySelector('.board-info-footer')).toBeNull();

    expect(screen.getByRole('button', { name: '预言家' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '收起板子' }));
    expect(screen.getByRole('button', { name: '展开板子' })).toHaveTextContent('板子');
    expect(screen.queryByRole('button', { name: '预言家' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '展开板子' }));
    expect(screen.getByRole('button', { name: '收起板子' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: '预言家' })).toBeInTheDocument();
  });

  it('gives games without roles the same card and resets manual collapse at the viewing checkpoint', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[countSetting('sand', '每轮时限', 60, '秒')]}
      />,
    );
    expect(screen.getByRole('term')).toHaveTextContent('每轮时限');
    expect(screen.getByRole('definition')).toHaveTextContent('60 秒');
    const title = screen.getByRole('button', { name: '收起配置' });
    const panelId = title.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '收起配置' }));
    expect(screen.queryByRole('term')).not.toBeInTheDocument();
    await user.click(title);
    expect(title).toHaveAttribute('aria-expanded', 'true');
    rerender(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[countSetting('sand', '每轮时限', 60, '秒')]}
        collapsed
      />,
    );
    expect(screen.getByRole('button', { name: '展开配置' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    const nextTitle = screen.getByRole('button', { name: '展开配置' });
    await user.click(nextTitle);
    expect(screen.getByRole('definition')).toHaveTextContent('60 秒');
    expect(screen.getByRole('button', { name: '收起配置' })).toHaveAttribute(
      'aria-controls',
      nextTitle.getAttribute('aria-controls'),
    );
  });

  it('does not offer an empty disclosure when a game has no public settings or roles', () => {
    render(<RoomGameSummary title="测试游戏" playerCount={6} />);
    expect(screen.getByRole('heading', { name: '测试游戏（6人）' })).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('term')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /配置/ })).not.toBeInTheDocument();
  });
});
