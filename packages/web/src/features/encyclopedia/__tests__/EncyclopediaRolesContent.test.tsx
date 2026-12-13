/** The shared roles segment: faction and ability filters, search, and the role introduction. */
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { EncyclopediaRolesContent } from '@/features/encyclopedia/EncyclopediaRolesContent';
import { EncyclopediaRolesHeaderActions } from '@/features/encyclopedia/EncyclopediaRolesHeaderActions';
import type {
  EncyclopediaRoleEntry,
  EncyclopediaRoleSource,
} from '@/features/encyclopedia/encyclopediaSource';
import { useEncyclopediaRolesState } from '@/features/encyclopedia/useEncyclopediaRolesState';
import { NO_INTRO_ACTIONS } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { TESTIDS } from '@/testids';

const SCOUT_TAG = { key: 'scout', label: '侦查', colorKey: 'info' } as const;
const STRIKE_TAG = { key: 'strike', label: '击杀', colorKey: 'error' } as const;

function portrait(name: string) {
  return { gameType: 'werewolf', roleId: name, url: `/avatars/${name}.webp` } as const;
}

function entry(
  id: string,
  displayName: string,
  factionKey: 'light' | 'dark',
  tags: EncyclopediaRoleEntry['tags'],
): EncyclopediaRoleEntry {
  return {
    id,
    displayName,
    factionKey,
    factionLabel: factionKey === 'light' ? '光明阵营' : '黑暗阵营',
    factionColorKey: factionKey === 'light' ? 'god' : 'wolf',
    searchText: `${displayName}${id}`,
    structuredFields: [{ label: '主动技能', content: `${displayName}的介绍` }],
    tags,
    listPortrait: portrait(`${id}-badge`),
    detailPortrait: portrait(id),
    revealBackground: { gameType: 'werewolf', assetId: 'god', url: '/bg/god.webp' },
  };
}

const SOURCE: EncyclopediaRoleSource = {
  roles: [
    entry('watcher', '守望者', 'light', [SCOUT_TAG]),
    entry('knight', '骑士', 'light', [STRIKE_TAG]),
    entry('shade', '暗影', 'dark', [STRIKE_TAG]),
  ],
  factionGroups: [
    { key: 'light', label: '光明' },
    { key: 'dark', label: '黑暗' },
  ],
  tagCatalog: [SCOUT_TAG, STRIKE_TAG],
};

function RolesSegment({ initialRoleId }: { readonly initialRoleId?: string }) {
  const state = useEncyclopediaRolesState(SOURCE, initialRoleId);
  return (
    <>
      <EncyclopediaRolesHeaderActions source={SOURCE} state={state} />
      <EncyclopediaRolesContent
        source={SOURCE}
        state={state}
        roleIntroActions={() => NO_INTRO_ACTIONS}
      />
    </>
  );
}

function visibleRoleIds() {
  return SOURCE.roles
    .map((role) => role.id)
    .filter((id) => screen.queryByTestId(TESTIDS.encyclopediaRoleItem(id)) !== null);
}

describe('EncyclopediaRolesContent', () => {
  it('groups every role by faction and narrows to one faction', () => {
    render(<RolesSegment />);

    expect(screen.getByRole('heading', { name: '光明 · 2' })).toBeVisible();
    expect(screen.getByRole('heading', { name: '黑暗 · 1' })).toBeVisible();
    const card = screen.getByTestId(TESTIDS.encyclopediaRoleItem('shade'));
    expect(card.querySelector('img.role-portrait')).toHaveAttribute(
      'src',
      '/avatars/shade-badge.webp',
    );

    const factions = screen.getByRole('combobox', { name: '阵营' });
    expect(
      within(factions)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['全部 · 3', '光明 · 2', '黑暗 · 1']);
    fireEvent.change(factions, { target: { value: 'dark' } });
    expect(visibleRoleIds()).toEqual(['shade']);
    fireEvent.change(factions, { target: { value: 'all' } });
    expect(visibleRoleIds()).toEqual(['watcher', 'knight', 'shade']);
  });

  it('filters by ability tag and clears the filter', async () => {
    render(<RolesSegment />);

    fireEvent.click(screen.getByRole('button', { name: '能力筛选' }));
    const dialog = await screen.findByRole('dialog', { name: '能力筛选' });
    fireEvent.click(within(dialog).getByTestId(TESTIDS.encyclopediaTagFilter('strike')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(visibleRoleIds()).toEqual(['knight', 'shade']);

    fireEvent.click(screen.getByRole('button', { name: '能力筛选' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: '能力筛选' })).getByRole('button', {
        name: '清除筛选',
      }),
    );
    expect(visibleRoleIds()).toEqual(['watcher', 'knight', 'shade']);
  });

  it('clears the ability tag filter when the faction changes', async () => {
    render(<RolesSegment />);

    fireEvent.click(screen.getByRole('button', { name: '能力筛选' }));
    const dialog = await screen.findByRole('dialog', { name: '能力筛选' });
    fireEvent.click(within(dialog).getByTestId(TESTIDS.encyclopediaTagFilter('scout')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(visibleRoleIds()).toEqual(['watcher']);

    fireEvent.change(screen.getByRole('combobox', { name: '阵营' }), {
      target: { value: 'dark' },
    });
    expect(visibleRoleIds()).toEqual(['shade']);
  });

  it('searches across factions and shows the empty state', () => {
    render(<RolesSegment />);

    fireEvent.change(screen.getByTestId(TESTIDS.encyclopediaFactionSelect), {
      target: { value: 'dark' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    fireEvent.change(screen.getByPlaceholderText('搜索角色名/技能'), { target: { value: '骑' } });
    expect(visibleRoleIds()).toEqual(['knight']);

    fireEvent.change(screen.getByPlaceholderText('搜索角色名/技能'), { target: { value: '无' } });
    expect(screen.getByText('没有找到匹配的角色')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(screen.queryByPlaceholderText('搜索角色名/技能')).toBeNull();
    expect(visibleRoleIds()).toEqual(['shade']);
  });

  it('opens a role introduction from the list and closes it', async () => {
    render(<RolesSegment />);

    fireEvent.click(screen.getByTestId(TESTIDS.encyclopediaRoleItem('knight')));
    const card = screen.getByRole('dialog', { name: '骑士' });
    // The left column: the faction, then the ability tags as plain text.
    const rows = Array.from(card.querySelectorAll('.identity-reveal-info-row')).map(
      (row) => row.textContent,
    );
    expect(rows).toEqual(['阵营光明阵营', '能力击杀']);
    expect(within(card).getByText('骑士的介绍')).toBeInTheDocument();
    expect(card.querySelector('img.role-portrait')).toHaveAttribute('src', '/avatars/knight.webp');

    fireEvent.click(within(card).getByTestId(TESTIDS.roleIntroCloseButton));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '骑士' })).toBeNull());
  });

  it('opens the deep-linked role and follows a new deep link', () => {
    const { result, rerender } = renderHook(
      ({ roleId }: { roleId?: string }) => useEncyclopediaRolesState(SOURCE, roleId),
      { initialProps: { roleId: 'shade' } },
    );
    expect(result.current.selectedRoleId).toBe('shade');

    act(() => result.current.handleCloseDetail());
    expect(result.current.selectedRoleId).toBeNull();

    rerender({ roleId: 'watcher' });
    expect(result.current.selectedRoleId).toBe('watcher');
  });
});
