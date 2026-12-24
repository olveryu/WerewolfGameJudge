/**
 * GameRules renders a game's rules doc: tabs for a game with rounds (and a room's own rules as the
 * first tab), one flat page for a game without, the cover only on the page, and a failed cover
 * logged with its game and url. `defineGameRules` stops a doc with an empty text at declaration.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { waitForTabsStarted } from '@/test-utils/arkTabs';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

import { defineGameRules, GameRules, type GameRulesDoc, type RuleSection } from '../GameRules';
import { HeadingsUnderTitle } from '../SectionHeading';

const ROUND_GAME: GameRulesDoc = {
  gameType: 'pictionary',
  title: '测试玩法',
  heading: '一句话标题',
  intro: '一句话讲清怎么玩。',
  facts: [{ label: '人数', value: '3–8 人' }],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'people-outline', title: '开局', note: ['坐满开始'] },
        { icon: 'brush-outline', title: '作画', note: ['画手画'] },
        { icon: 'chatbubble-outline', title: '猜词', note: ['其他人猜'] },
        { icon: 'trophy-outline', title: '终局', note: ['比分数'] },
      ],
      loopFrom: 1,
      loop: ['每人轮流当画手'],
    },
    perspectives: [
      {
        title: '画手',
        art: 'brush-outline',
        rows: [['action', '要做', { before: '把词', focus: '画出来' }]],
      },
      { title: '猜词者', art: 'people-outline', rows: [['goal', '目标', '猜出词']] },
    ],
  },
  sections: [
    {
      title: '一局怎么玩',
      items: [
        {
          icon: 'brush-outline',
          title: '作画',
          description: { before: '画手把', focus: '词', after: '画出来。' },
        },
      ],
    },
  ],
  notices: ['线下讨论不在应用里。'],
};

const TOOL: GameRulesDoc = {
  ...ROUND_GAME,
  gameType: 'toolbox',
  quickStart: null,
};

const ROOM: RuleSection = {
  title: '本局规则',
  items: [{ icon: 'people-outline', title: '本局板子', description: '预言家、女巫' }],
};

afterEach(() => vi.restoreAllMocks());

function tab(name: string) {
  return screen.getByRole('tab', { name });
}

describe('GameRules', () => {
  it('opens a game with rounds on 快速上手 and switches to 完整规则', async () => {
    render(<GameRules doc={ROUND_GAME} placement="page" room={null} />);
    await waitForTabsStarted();
    expect(screen.getAllByRole('tab').map((trigger) => trigger.textContent)).toEqual([
      '快速上手',
      '完整规则',
    ]);
    expect(tab('快速上手')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: ROUND_GAME.intro })).toBeVisible();
    expect(screen.getByText('每人轮流当画手')).toBeVisible();
    expect(screen.getByTestId(TESTIDS.gameRulesFlow)).toHaveTextContent('回到作画');
    expect(screen.getByRole('heading', { name: '画手' })).toBeVisible();
    expect(screen.getByText('画出来', { selector: 'strong' }).closest('dd')).toHaveTextContent(
      '把词画出来',
    );
    expect(screen.getByText('目标', { selector: 'dt' })).toBeVisible();
    expect(screen.getByRole('heading', { name: '一局怎么玩', hidden: true })).not.toBeVisible();

    await userEvent.setup().click(tab('完整规则'));

    expect(tab('完整规则')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: '一局怎么玩' })).toBeVisible();
    expect(screen.getByText('词', { selector: 'strong' }).closest('p')).toHaveTextContent(
      '画手把词画出来。',
    );
    // A closed tab panel is hidden by zag's presence machine one animation frame later, not by
    // the click itself, so wait for it.
    await waitFor(() => expect(screen.getByText('每人轮流当画手')).not.toBeVisible());
  });

  it("puts a room's own rules first as 本局 and opens on it", async () => {
    render(<GameRules doc={ROUND_GAME} placement="room" room={ROOM} />);
    await waitForTabsStarted();
    expect(screen.getAllByRole('tab').map((trigger) => trigger.textContent)).toEqual([
      '本局',
      '快速上手',
      '完整规则',
    ]);
    expect(screen.getByTestId(TESTIDS.gameRulesTab('room'))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('预言家、女巫')).toBeVisible();
  });

  it('draws a game without rounds as one page: no tabs, intro, rules and notices in a column', () => {
    render(<GameRules doc={TOOL} placement="page" room={null} />);
    expect(screen.queryByRole('tablist')).toBeNull();
    const root = screen.getByTestId(TESTIDS.gameGuideScreenRoot('toolbox'));
    expect(within(root).getByText(TOOL.intro)).toBeVisible();
    expect(within(root).getByRole('heading', { name: '一局怎么玩' })).toBeVisible();
    expect(within(root).getByText('线下讨论不在应用里。')).toBeVisible();
  });

  it('shows the cover on the page only, never in a room', async () => {
    const { container, unmount } = render(
      <GameRules doc={ROUND_GAME} placement="page" room={null} />,
    );
    await waitForTabsStarted();
    expect(container.querySelector('img.game-rules-cover')).toHaveAttribute(
      'src',
      expect.stringContaining('game-art/pictionary.webp'),
    );
    unmount();
    const room = render(<GameRules doc={ROUND_GAME} placement="room" room={ROOM} />);
    await waitForTabsStarted();
    expect(room.container.querySelector('img.game-rules-cover')).toBeNull();
  });

  it('logs a cover that fails to load with its game and url', async () => {
    const warn = vi.spyOn(assetLog, 'warn').mockImplementation(() => undefined);
    const { container } = render(<GameRules doc={ROUND_GAME} placement="page" room={null} />);
    await waitForTabsStarted();
    const cover = container.querySelector('img.game-rules-cover');
    if (cover === null) throw new Error('cover not rendered');
    fireEvent.error(cover);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('规则页封面加载失败', {
      gameType: 'pictionary',
      url: cover.getAttribute('src'),
    });
  });
});

describe('defineGameRules', () => {
  const quickStart = ROUND_GAME.quickStart;
  if (quickStart === null) throw new Error('fixture has a quick start');
  const [first, ...rest] = quickStart.flow.nodes;
  const [seat, ...seats] = quickStart.perspectives;
  const [section, ...sections] = ROUND_GAME.sections;
  const item = section.items[0];
  if (item === undefined) throw new Error('fixture section has a rule');

  it.each<[string, GameRulesDoc]>([
    ['value of fact 「人数」', { ...ROUND_GAME, facts: [{ label: '人数', value: ' ' }] }],
    [
      'note phrase of flow stage 「开局」',
      {
        ...ROUND_GAME,
        quickStart: {
          ...quickStart,
          flow: {
            ...quickStart.flow,
            nodes: [{ ...first, note: [''] }, rest[0], rest[1], rest[2]],
          },
        },
      },
    ],
    [
      'flow loop phrase',
      {
        ...ROUND_GAME,
        quickStart: { ...quickStart, flow: { ...quickStart.flow, loop: ['再来一轮，', ' '] } },
      },
    ],
    [
      'row 「要做」 of 「画手」',
      {
        ...ROUND_GAME,
        quickStart: {
          ...quickStart,
          perspectives: [{ ...seat, rows: [['action', '要做', '']] }, ...seats],
        },
      },
    ],
    [
      'focus in row 「要做」 of 「画手」',
      {
        ...ROUND_GAME,
        quickStart: {
          ...quickStart,
          perspectives: [
            { ...seat, rows: [['action', '要做', { before: '把词', focus: ' ' }]] },
            ...seats,
          ],
        },
      },
    ],
    [
      'rule title in 「一局怎么玩」',
      { ...ROUND_GAME, sections: [{ ...section, items: [{ ...item, title: '' }] }, ...sections] },
    ],
    ['notice', { ...ROUND_GAME, notices: [''] }],
  ])('fails fast on an empty %s', (what, doc) => {
    expect(() => defineGameRules(doc)).toThrow(
      `[FAIL-FAST] game rules of pictionary: empty ${what}`,
    );
  });

  it('fails fast on a repeated flow loop phrase', () => {
    const repeated: GameRulesDoc = {
      ...ROUND_GAME,
      quickStart: {
        ...quickStart,
        flow: { ...quickStart.flow, loop: ['再来一轮，', '再来一轮，'] },
      },
    };
    expect(() => defineGameRules(repeated)).toThrow(
      '[FAIL-FAST] game rules of pictionary: duplicate flow loop phrase 「再来一轮，」',
    );
  });

  it('fails fast on a flow note phrase wider than a stage cell', () => {
    const wide: GameRulesDoc = {
      ...ROUND_GAME,
      quickStart: {
        ...quickStart,
        flow: {
          ...quickStart.flow,
          nodes: [{ ...first, note: ['法西斯政策'] }, rest[0], rest[1], rest[2]],
        },
      },
    };
    expect(() => defineGameRules(wide)).toThrow(
      '[FAIL-FAST] game rules of pictionary: note phrase 「法西斯政策」 of flow stage 「开局」 is 5em, wider than a stage cell (4em); split it into phrases',
    );
  });

  it('counts a digit or a space as narrower than a CJK character', () => {
    const mixed: GameRulesDoc = {
      ...ROUND_GAME,
      quickStart: {
        ...quickStart,
        flow: {
          ...quickStart.flow,
          nodes: [{ ...first, note: ['写 3 条'] }, rest[0], rest[1], rest[2]],
        },
      },
    };
    expect(defineGameRules(mixed)).toBe(mixed);
  });

  it('counts a Latin letter as a full em', () => {
    const latin: GameRulesDoc = {
      ...ROUND_GAME,
      quickStart: {
        ...quickStart,
        flow: {
          ...quickStart.flow,
          nodes: [{ ...first, note: ['MVP 得分'] }, rest[0], rest[1], rest[2]],
        },
      },
    };
    expect(() => defineGameRules(latin)).toThrow(
      '[FAIL-FAST] game rules of pictionary: note phrase 「MVP 得分」 of flow stage 「开局」 is 5.6em, wider than a stage cell (4em); split it into phrases',
    );
  });

  it('fails fast on a flow stage title wider than three characters', () => {
    const long: GameRulesDoc = {
      ...ROUND_GAME,
      quickStart: {
        ...quickStart,
        flow: {
          ...quickStart.flow,
          nodes: [{ ...first, title: '私下看身份' }, rest[0], rest[1], rest[2]],
        },
      },
    };
    expect(() => defineGameRules(long)).toThrow(
      '[FAIL-FAST] game rules of pictionary: flow stage title 「私下看身份」 is 5em, wider than a stage cell (3em); shorten it',
    );
  });

  it('accepts a complete doc as it is', () => {
    expect(defineGameRules(ROUND_GAME)).toBe(ROUND_GAME);
  });
});

describe('GameRules heading levels', () => {
  it('heads a page at h2 and its parts one level down', () => {
    render(<GameRules doc={TOOL} placement="page" room={null} />);
    expect(screen.getByTestId(TESTIDS.gameGuideHeading).tagName).toBe('H2');
    for (const title of screen.getAllByTestId(TESTIDS.gameGuideSectionTitle)) {
      expect(title.tagName).toBe('H3');
    }
  });

  it('heads a panel at h3 under the panel’s own title and its parts at h4', () => {
    render(
      <HeadingsUnderTitle>
        <GameRules doc={TOOL} placement="room" room={null} />
      </HeadingsUnderTitle>,
    );
    expect(screen.getByTestId(TESTIDS.gameGuideHeading).tagName).toBe('H3');
    for (const title of screen.getAllByTestId(TESTIDS.gameGuideSectionTitle)) {
      expect(title.tagName).toBe('H4');
    }
  });
});
