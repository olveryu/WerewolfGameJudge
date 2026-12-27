/**
 * Board role previews use the real cards and keep the expanded board; the guide only browses
 * boards (no select button) and filters them by category and strategy tag.
 */
import {
  getRoleCard,
  PRESET_TEMPLATES,
  TEMPLATE_CATEGORY_LABELS,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { BoardStrategyContent } from '@/games/werewolf/components/BoardStrategy/BoardStrategyContent';
import { BOARD_STRATEGY } from '@/games/werewolf/components/BoardStrategy/boardStrategyData';
import { BoardPickerScreen } from '@/games/werewolf/screens/BoardPickerScreen/BoardPickerScreen';
import { BoardsGuideContent } from '@/games/werewolf/screens/EncyclopediaScreen/BoardsGuideContent';
import { openSelect, pickSelectValue } from '@/test-utils/select';
import { TESTIDS } from '@/testids';

function renderInRouter(element: ReactElement) {
  return render(<RouterProvider router={createMemoryRouter([{ path: '/', element }])} />);
}

/**
 * Open the first classic board's card and return queries scoped to it: every card's fold keeps its
 * content in the DOM while closed (native details), so role keys repeat across cards.
 */
function openFirstClassicCard() {
  const head = screen.getByTestId(TESTIDS.boardCardHeader(firstClassicTemplate().name));
  fireEvent.click(head);
  const card = head.closest('article');
  if (card === null) throw new Error('board card head outside its article');
  return within(card);
}

/** The guide lifts the search and tag filter into its header; this host plays that part. */
function BoardsGuideHost() {
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [tagFilterVisible, setTagFilterVisible] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setTagFilterVisible(true)}>
        标签筛选
      </button>
      <BoardsGuideContent
        searchVisible={false}
        searchQuery=""
        setSearchQuery={vi.fn()}
        tagFilter={tagFilter}
        setTagFilter={setTagFilter}
        tagFilterDropdownVisible={tagFilterVisible}
        setTagFilterDropdownVisible={setTagFilterVisible}
      />
    </>
  );
}

function firstClassicTemplate() {
  const template = PRESET_TEMPLATES.find(
    (candidate) => candidate.category === TemplateCategory.Classic,
  );
  if (template === undefined) throw new Error('No classic preset');
  return template;
}

describe.each([
  {
    name: 'board picker',
    renderScreen: () =>
      renderInRouter(<BoardPickerScreen exitPath="/games" onSelect={vi.fn()} onCustom={vi.fn()} />),
  },
  { name: 'boards guide', renderScreen: () => renderInRouter(<BoardsGuideHost />) },
])('$name role preview', ({ renderScreen }) => {
  it('opens the selected role and preserves the expanded board after closing', async () => {
    renderScreen();

    const card = openFirstClassicCard();
    expect(await card.findByText('收起')).toBeVisible();
    fireEvent.click(card.getByRole('button', { name: '预言家' }));

    expect(within(screen.getByTestId(TESTIDS.roleCardModal)).getByText('预言家')).toBeVisible();
    fireEvent.click(screen.getByTestId(TESTIDS.roleIntroCloseButton));

    await waitFor(() => expect(screen.queryByTestId(TESTIDS.roleCardModal)).toBeNull());
    expect(card.getByRole('button', { name: '女巫' })).toBeVisible();
    fireEvent.click(card.getByRole('button', { name: '女巫' }));
    expect(within(screen.getByTestId(TESTIDS.roleCardModal)).getByText('女巫')).toBeVisible();
  });
});

it('emphasizes only the first role mention and keeps the complete advice and role rules', () => {
  renderInRouter(<BoardStrategyContent boardName="狼美守卫" />);
  const lead = screen.getByText(
    (_, element) =>
      element?.tagName === 'P' && element.textContent === BOARD_STRATEGY.狼美守卫.oneLine.text,
  );
  const queen = getRoleCard('wolfQueen');
  expect(lead.querySelectorAll('strong')).toHaveLength(1);
  expect(lead.querySelector('strong')).toHaveTextContent(queen.displayName);
  fireEvent.click(screen.getByText('更多'));
  expect(
    screen.getByText(queen.displayName, { selector: 'dt' }).nextElementSibling,
  ).toHaveTextContent(queen.description);
});

it('keeps the picker and guide in the same category, difficulty and editorial tie order', async () => {
  const categories = [
    [
      TemplateCategory.Classic,
      '经典',
      ['预女猎白', '狼王守卫', '狼美守卫', '白狼王守卫', '狼王摄梦人', '狼王魔术师'],
    ],
    [
      TemplateCategory.Advanced,
      '进阶',
      ['血月猎魔', '隐狼乌鸦', '噩梦之影守卫', '石像鬼守墓人', '恶灵骑士', '机械狼人通灵师'],
    ],
    [
      TemplateCategory.Special,
      '特色',
      [
        '狼女孩',
        '猩红蜂舞',
        '灯影预言家',
        '唯邻是从',
        '孤注一掷',
        '永序之轮',
        '种狼骑士',
        '纯白夜影',
        '假面舞会',
      ],
    ],
    [
      TemplateCategory.ThirdParty,
      '多方',
      ['预女猎白混', '预女猎白野', '吹笛者', '咒狐乌鸦', '盗宝大师', '影子复仇者', '盗贼丘比特'],
    ],
  ] as const;
  const expectCards = (names: readonly string[]) => {
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(names.length);
    names.forEach((name, index) => {
      expect(cards[index]).toContainElement(screen.getByTestId(TESTIDS.boardCardHeader(name)));
    });
  };
  const picker = renderInRouter(
    <BoardPickerScreen exitPath="/games" onSelect={vi.fn()} onCustom={null} />,
  );
  for (const [category, title, names] of categories) {
    const tab = screen.getByTestId(TESTIDS.boardPickerCategoryTab(category));
    expect(tab).toHaveTextContent(`${title} ${names.length}`);
    if (category !== TemplateCategory.Classic) fireEvent.click(tab);
    expectCards(names);
  }
  picker.unmount();
  renderInRouter(<BoardsGuideHost />);
  expectCards(categories.flatMap(([, , names]) => [...names]));
  await pickSelectValue(screen, '分类', TemplateCategory.ThirdParty);
  expectCards(categories[3][2]);
});

describe('BoardsGuideContent', () => {
  it('browses boards without a select button', () => {
    renderInRouter(<BoardsGuideHost />);

    const card = openFirstClassicCard();

    expect(card.getByRole('button', { name: '预言家' })).toBeVisible();
    expect(card.getByRole('button', { name: '查看攻略' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '以此为基础' })).toBeNull();
  });

  it('filters by category and by strategy tag', async () => {
    renderInRouter(<BoardsGuideHost />);
    const classicCount = PRESET_TEMPLATES.filter(
      (template) => template.category === TemplateCategory.Classic,
    ).length;

    const categories = await openSelect(screen, '分类');
    expect(within(categories).getAllByRole('option')[0]).toHaveTextContent(
      `全部 · ${PRESET_TEMPLATES.length}`,
    );
    fireEvent.click(
      within(categories).getByRole('option', {
        name: `${TEMPLATE_CATEGORY_LABELS[TemplateCategory.Classic]} · ${classicCount}`,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getAllByRole('article')).toHaveLength(classicCount);

    const tag = '经典';
    const taggedClassics = PRESET_TEMPLATES.filter(
      (template) =>
        template.category === TemplateCategory.Classic &&
        BOARD_STRATEGY[template.name].tags.includes(tag),
    ).length;
    fireEvent.click(screen.getByRole('button', { name: '标签筛选' }));
    const dialog = await screen.findByRole('dialog', { name: '特色标签筛选' });
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${tag}（\\d+）$`) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(screen.getAllByRole('article')).toHaveLength(taggedClassics);
    fireEvent.click(screen.getByRole('button', { name: `清除标签筛选：${tag}` }));
    expect(screen.getAllByRole('article')).toHaveLength(classicCount);

    await pickSelectValue(screen, '分类', 'all');
    expect(screen.getAllByRole('article')).toHaveLength(PRESET_TEMPLATES.length);
  });

  // Regression: a tag filter over every category used to throw on the board without a strategy.
  it('filters every board by a strategy tag', async () => {
    renderInRouter(<BoardsGuideHost />);
    const tag = '强控制';
    const tagged = PRESET_TEMPLATES.filter((template) =>
      BOARD_STRATEGY[template.name].tags.includes(tag),
    ).length;
    fireEvent.click(screen.getByRole('button', { name: '标签筛选' }));
    const dialog = await screen.findByRole('dialog', { name: '特色标签筛选' });
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${tag}（\\d+）$`) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(screen.getAllByRole('article')).toHaveLength(tagged);
  });
});
