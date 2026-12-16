import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import { hostMovesTask } from '../hostManagementActions';
import type { RoomActionKind, RoomHostAction, RoomPlayerAction } from '../RoomAction';
import { listRoomZoneKeyIds, type RoomActionZoneInput } from '../RoomActionZone';
import {
  buildGuideAction,
  buildStrategyAction,
  listRoomDirectoryEntries,
  type RoomEntryMoment,
  selectRoomEntryLookups,
} from '../roomDirectoryActions';
import {
  buildRoomMenu,
  isRoomMenuEmpty,
  LABEL_UNITS_FOR_TILES,
  labelUnits,
  layoutRoomMenu,
  MENU_TILES_PER_LINE,
  MENU_TRACKS,
  type RoomMenuEntryAction,
  type RoomMenuInput,
  type RoomMenuRow,
  type RoomMenuSafeSection,
} from '../RoomMenu';
import { buildViewIdentityButton } from '../RoomPlayerActions';
import { buildRoundRecordAction } from '../roundRecordAction';

const press = vi.fn();
const open = { kind: 'open', onPress: press } as const;

type ActionExtra<T> = Partial<Omit<T, keyof RoomActionKind>>;

function player(
  key: string,
  extra: ActionExtra<RoomPlayerAction> = {},
  kind: RoomActionKind = { category: 'player' },
): RoomPlayerAction {
  return {
    key,
    label: key,
    audience: 'participant',
    standing: 'available',
    press: open,
    ...extra,
    ...kind,
  };
}

function host(
  key: string,
  extra: ActionExtra<RoomHostAction> = {},
  kind: RoomActionKind = { category: 'host' },
): RoomHostAction {
  return { key, label: key, icon: 'options-outline', press: open, ...extra, ...kind };
}

/** The viewer's identity card as production builds it: always with its lookup slot. */
function identityCard(standing: 'awaited' | 'available'): RoomPlayerAction {
  return buildViewIdentityButton(
    { label: '查看身份', onPress: press },
    {
      key: '查看身份',
      audience: 'participant',
      standing,
      cellLabel: '查看身份',
      cellDetail: null,
    },
  );
}

function entry(key: string): RoomMenuEntryAction {
  return { key, label: key, category: 'resource', press: open };
}

const GUIDE = buildGuideAction({ testID: 'guide', onPress: press });
const STRATEGY = buildStrategyAction({ onPress: press });

/**
 * Builds the menu the way the shell does: from the zone's own key ids, with the room's own entries
 * of this moment in the zone (`moment` defaults to the dealt round).
 */
function menuOf(
  overrides: Partial<RoomMenuInput> = {},
  zone: Pick<RoomActionZoneInput, 'isHidden' | 'interaction'> & {
    readonly moment?: RoomEntryMoment;
  } = {
    isHidden: false,
    interaction: null,
  },
) {
  const base = {
    playerActions: { message: null, progress: null, actions: [], group: null },
    hostManagement: null,
    directory: { main: [], guide: GUIDE, strategy: null, manual: [], openConfiguration: null },
    share: { isAllowed: false, reason: null },
    ...overrides,
  } satisfies Omit<RoomMenuInput, 'zoneKeyIds'>;
  const zoneInput: RoomActionZoneInput = {
    gameType: 'werewolf',
    phase: 'playing',
    stepId: null,
    isHidden: zone.isHidden,
    playerActions: base.playerActions,
    hostManagement: base.hostManagement,
    interaction: zone.interaction,
    step: null,
    seatHint: null,
    roomLookups: selectRoomEntryLookups(
      listRoomDirectoryEntries(base.directory),
      zone.moment ?? 'round',
    ),
  };
  return buildRoomMenu({ ...base, zoneKeyIds: listRoomZoneKeyIds(zoneInput) });
}

function outline(menu: ReturnType<typeof buildRoomMenu>) {
  return menu.sections.map(
    (section) =>
      `${section.id}: ${section.groups
        .map((group) => `${group.title ?? '-'}[${group.rows.map((row) => row.label).join(',')}]`)
        .join(' ')}`,
  );
}

describe('buildRoomMenu', () => {
  it('is empty when the room offers nothing outside the zone', () => {
    expect(
      isRoomMenuEmpty(menuOf({}, { isHidden: false, interaction: null, moment: 'lobby' })),
    ).toBe(true);
  });

  it('leaves the guide and the strategy to the lookup bar before the round deals, and heads the manual with them after', () => {
    const directory = {
      main: [],
      guide: GUIDE,
      strategy: STRATEGY,
      manual: [entry('笔记')],
      openConfiguration: null,
    };
    const lobby = { isHidden: false, interaction: null, moment: 'lobby' } as const;
    expect(outline(menuOf({ directory }, lobby))).toEqual(['manual: -[笔记]']);
    expect(outline(menuOf({ directory }))).toEqual(['manual: -[玩法,攻略,笔记]']);
    // Narration hides the zone, yet the zone still owns them: the menu never lists them then.
    expect(outline(menuOf({ directory }, { ...lobby, isHidden: true }))).toEqual([
      'manual: -[笔记]',
    ]);
  });

  it('leaves the configuration to the lookup bar once the round has dealt, except on a stage', () => {
    const directory = {
      main: [entry('建议板子')],
      guide: GUIDE,
      strategy: null,
      manual: [],
      openConfiguration: press,
    };
    expect(outline(menuOf({ directory }))).toEqual(['round: -[建议板子]', 'manual: -[玩法]']);
    // Narration hides the zone with the configuration in it: the menu does not list it either.
    expect(outline(menuOf({ directory }, { isHidden: true, interaction: null }))).toEqual([
      'round: -[建议板子]',
      'manual: -[玩法]',
    ]);
    // A stage has no zone: the configuration closes the round section, as the menu's row.
    const stage = menuOf({ directory }, { isHidden: true, interaction: null, moment: 'stage' });
    expect(outline(stage)).toEqual(['round: -[建议板子,本局配置]', 'manual: -[玩法]']);
    const rows = stage.sections.flatMap((section) => section.groups.flatMap((group) => group.rows));
    expect(rows.find((row) => row.label === '本局配置')?.testID).toBe(
      TESTIDS.roomConfigurationButton,
    );
  });

  it('orders the sections and keeps the round’s own queries first among its entries', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查看建议', {}, { category: 'resource' })],
        group: null,
      },
      directory: {
        main: [entry('建议板子')],
        guide: GUIDE,
        strategy: STRATEGY,
        manual: [],
        openConfiguration: press,
      },
      share: { isAllowed: true, execute: press },
      hostManagement: {
        task: null,
        actions: [
          host('音乐设置'),
          host('重新开始', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
        ],
      },
    });
    expect(outline(menu)).toEqual([
      'round: -[查看建议,建议板子]',
      'manual: -[玩法,攻略]',
      'room: -[分享房间]',
      'host: -[音乐设置]',
      'danger: -[重新开始]',
    ]);
  });

  it('leaves out every action the zone holds', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [identityCard('awaited'), player('报名上警')],
        group: null,
      },
      hostManagement: {
        task: hostMovesTask([
          { actionKey: 'review', standing: 'awaited' },
          { actionKey: 'restart', standing: 'available' },
        ]),
        actions: [
          host('review'),
          host('restart', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
          host('音乐设置'),
        ],
      },
    });
    expect(outline(menu)).toEqual(['manual: -[玩法]', 'host: -[音乐设置]']);
  });

  it('lays a host group out under its entry’s label instead of a second level', () => {
    const menu = menuOf({
      hostManagement: {
        task: null,
        actions: [host('昨夜信息'), host('昨夜死讯'), host('完整信息'), host('授权')],
        group: { actionKey: '昨夜信息', actionKeys: ['昨夜死讯', '完整信息'] },
      },
    });
    expect(outline(menu)).toEqual(['manual: -[玩法]', 'host: -[授权] 昨夜信息[昨夜死讯,完整信息]']);
  });

  describe('the round’s record (用户 2026-12-05)', () => {
    const recordActions = {
      message: null,
      progress: null,
      actions: [
        identityCard('available'),
        buildReviewBottomButton({ isEnabled: true, onPress: press }),
        buildRoundRecordAction({
          key: 'sheriff-details',
          label: '警长详情',
          testID: 'sheriff-details-button',
          hasSettledRecord: true,
          onPress: press,
        }),
      ],
      group: null,
    } as const;
    const manual = {
      main: [],
      guide: GUIDE,
      strategy: STRATEGY,
      manual: [entry('笔记')],
      openConfiguration: null,
    };

    it('leaves the identity card, the review and the election’s details to the lookup bar', () => {
      const menu = menuOf({ playerActions: recordActions, directory: manual });
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });

    it.each([
      ['narration hides the zone', { isHidden: true, interaction: null }],
      [
        'an interaction holds the zone',
        {
          isHidden: false,
          interaction: {
            kind: 'selecting',
            portrait: null,
            context: null,
            title: '选择刺杀目标',
            confirmLabel: '确认',
            canConfirm: false,
            onConfirm: press,
            onCancel: null,
          },
        },
      ],
    ] as const)('never carries a lookup while %s (design §4.3)', (_, zone) => {
      const menu = menuOf({ playerActions: recordActions, directory: manual }, zone);
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });

    it('leaves a record not yet settled out of the menu too', () => {
      const unsettled = {
        ...recordActions,
        actions: [
          buildRoundRecordAction({
            key: 'history',
            label: '对局记录',
            testID: 'history-button',
            hasSettledRecord: false,
            onPress: press,
          }),
        ],
      };
      const menu = menuOf({ playerActions: unsettled, directory: manual });
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });
  });
});

describe('the danger section is always last (docs/room-action-zone-design.md §4.2)', () => {
  const danger = { category: 'danger', confirmation: { title: '危险？' } } as const;
  // Every combination of what can sit in the menu: a player danger row, a host danger row, a
  // host group, safe rows of every section. Wherever a danger section exists, it is the last.
  const inputs = [true, false].flatMap((playerDanger) =>
    [true, false].flatMap((hostDanger) =>
      [true, false].flatMap((grouped) =>
        [true, false].map((shareable) => ({ playerDanger, hostDanger, grouped, shareable })),
      ),
    ),
  );
  it.each(inputs)('%o', ({ playerDanger, hostDanger, grouped, shareable }) => {
    const menu = menuOf(
      {
        playerActions: {
          message: null,
          progress: null,
          actions: playerDanger ? [player('退出', {}, danger)] : [],
          group: null,
        },
        directory: {
          main: [entry('建议板子')],
          guide: GUIDE,
          strategy: STRATEGY,
          manual: [entry('笔记')],
          openConfiguration: null,
        },
        share: shareable ? { isAllowed: true, execute: press } : { isAllowed: false, reason: null },
        hostManagement: {
          task: null,
          actions: [
            ...(hostDanger ? [host('清空座位', {}, danger)] : []),
            host('昨夜信息'),
            host('昨夜死讯'),
            host('音乐设置'),
          ],
          ...(grouped ? { group: { actionKey: '昨夜信息', actionKeys: ['昨夜死讯'] } } : {}),
        },
      },
      { isHidden: false, interaction: null, moment: 'lobby' },
    );
    const ids = menu.sections.map((section) => section.id);
    expect(ids.includes('danger')).toBe(playerDanger || hostDanger);
    if (ids.includes('danger')) expect(ids.at(-1)).toBe('danger');
    expect(ids.indexOf('danger')).toBe(ids.lastIndexOf('danger'));
  });
});

describe('layoutRoomMenu', () => {
  // A label short enough for a line of three (`labelUnits` 2), so only the counts shape the lines.
  const tile = (id: string, label = '格子'): RoomMenuRow => ({
    id,
    label,
    icon: 'book-outline',
    press: open,
    opensDialog: true,
    confirmation: null,
    testID: undefined,
  });
  const tiles = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => tile(`${prefix}${index}`));
  const section = (
    id: RoomMenuSafeSection['id'],
    groups: readonly (readonly [string | null, number])[],
  ): RoomMenuSafeSection => ({
    id,
    title: id,
    groups: groups.map(([title, count]) => ({ title, rows: tiles(`${id}-${title}-`, count) })),
  });
  const spans = (sections: readonly RoomMenuSafeSection[]) =>
    layoutRoomMenu(sections).map((layout) => ({
      id: layout.section.id,
      span: layout.span,
      tiles: layout.groups.map((group) => group.tiles.map((placed) => placed.span)),
    }));

  it('shares a line between small sections and widens the tiles of a line with room left', () => {
    // 手册 3 then 主持 1 (a finished werewolf round): 主持 cannot join, so its one tile fills a line.
    expect(spans([section('manual', [[null, 3]]), section('host', [[null, 1]])])).toEqual([
      { id: 'manual', span: 6, tiles: [[2, 2, 2]] },
      { id: 'host', span: 6, tiles: [[6]] },
    ]);
    // 手册 1 and 房间 1 share a line at half width each; 主持 2 starts the next.
    expect(
      spans([
        section('manual', [[null, 1]]),
        section('room', [[null, 1]]),
        section('host', [[null, 2]]),
      ]),
    ).toEqual([
      { id: 'manual', span: 3, tiles: [[3]] },
      { id: 'room', span: 3, tiles: [[3]] },
      { id: 'host', span: 6, tiles: [[3, 3]] },
    ]);
  });

  it('starts its own lines for a titled sub-group, several groups or more tiles than a line', () => {
    expect(
      spans([
        section('round', [[null, 1]]),
        section('host', [
          [null, 1],
          ['昨夜信息', 2],
        ]),
        section('room', [[null, 4]]),
      ]),
    ).toEqual([
      { id: 'round', span: 6, tiles: [[6]] },
      { id: 'host', span: 6, tiles: [[6], [3, 3]] },
      { id: 'room', span: 6, tiles: [[2, 2, 2, 6]] },
    ]);
  });

  it('keeps a lone titled sub-group on its own line under its title, beside small sections', () => {
    // A host with no key of its own: its section holds only the 昨夜信息 sub-group.
    const layouts = layoutRoomMenu([
      section('manual', [[null, 1]]),
      section('host', [['昨夜信息', 2]]),
      section('room', [[null, 1]]),
    ]);
    expect(
      layouts.map((layout) => ({
        id: layout.section.id,
        span: layout.span,
        groups: layout.groups.map((group) => group.title),
      })),
    ).toEqual([
      { id: 'manual', span: 6, groups: [null] },
      { id: 'host', span: 6, groups: ['昨夜信息'] },
      { id: 'room', span: 6, groups: [null] },
    ]);
  });

  it('fills every line with tiles of one size, whatever the sections hold', () => {
    const shapes: readonly (readonly (readonly [string | null, number])[])[] = [
      [],
      [[null, 1]],
      [[null, 2]],
      [[null, 3]],
      [[null, 4]],
      [['子组', 2]],
      [
        [null, 2],
        ['子组', 1],
      ],
    ];
    let checked = 0;
    for (const round of shapes)
      for (const manual of shapes)
        for (const room of shapes)
          for (const host of shapes) {
            const sections = (
              [
                ['round', round],
                ['manual', manual],
                ['room', room],
                ['host', host],
              ] as const
            ).flatMap(([id, groups]) => (groups.length === 0 ? [] : [section(id, groups)]));
            const layouts = layoutRoomMenu(sections);
            expect(layouts.map((layout) => layout.section.id)).toEqual(
              sections.map((each) => each.id),
            );
            // Cut the layout into lines: a full-width section's groups line up three tiles at a
            // time; narrower sections share one line until it is full.
            const lines: number[][] = [];
            let shared: number[] = [];
            for (const layout of layouts) {
              const spansOf = layout.groups.flatMap((group) => group.tiles.map((t) => t.span));
              if (layout.span === MENU_TRACKS) {
                expect(shared).toEqual([]);
                for (const group of layout.groups) {
                  const groupSpans = group.tiles.map((t) => t.span);
                  for (let start = 0; start < groupSpans.length; start += MENU_TILES_PER_LINE) {
                    lines.push(groupSpans.slice(start, start + MENU_TILES_PER_LINE));
                  }
                }
                continue;
              }
              shared = [...shared, ...spansOf];
              const width = shared.reduce((total, span) => total + span, 0);
              expect(width).toBeLessThanOrEqual(MENU_TRACKS);
              if (width === MENU_TRACKS) {
                lines.push(shared);
                shared = [];
              }
            }
            expect(shared).toEqual([]);
            for (const line of lines) {
              expect(line.reduce((total, span) => total + span, 0)).toBe(MENU_TRACKS);
              expect(new Set(line).size).toBe(1);
            }
            checked += 1;
          }
    expect(checked).toBe(shapes.length ** 4);
  });

  it('measures a label in body-size ems: a CJK character is one, any other half', () => {
    expect(labelUnits('音乐设置')).toBe(4);
    expect(labelUnits('查看建议 (2)')).toBe(6);
    expect(labelUnits('查看警长竞选（白天）')).toBe(10);
  });

  it('puts fewer tiles on a line whose labels need the width, so no label breaks mid-word', () => {
    const labelled = (
      id: RoomMenuSafeSection['id'],
      labels: readonly string[],
    ): RoomMenuSafeSection => ({
      id,
      title: id,
      groups: [{ title: null, rows: labels.map((label, index) => tile(`${id}${index}`, label)) }],
    });
    // Six ems fit a third of the line, eight need a half, ten the whole line.
    expect(spans([labelled('host', ['音乐设置', '标记机器人已查看', '房间设置'])])).toEqual([
      { id: 'host', span: 6, tiles: [[3, 3, 6]] },
    ]);
    expect(spans([labelled('manual', ['玩法', '查看建议 (2)', '笔记'])])).toEqual([
      { id: 'manual', span: 6, tiles: [[2, 2, 2]] },
    ]);
    expect(
      spans([labelled('manual', ['玩法']), labelled('room', ['查看警长竞选（白天）'])]),
    ).toEqual([
      { id: 'manual', span: 6, tiles: [[6]] },
      { id: 'room', span: 6, tiles: [[6]] },
    ]);
    expect(spans([labelled('manual', ['玩法']), labelled('room', ['标记机器人已查看'])])).toEqual([
      { id: 'manual', span: 3, tiles: [[3]] },
      { id: 'room', span: 3, tiles: [[3]] },
    ]);
  });

  it('lays a tile alone on its line inline and stacks the tiles of a shared line', () => {
    const shapes = layoutRoomMenu([
      section('manual', [[null, 1]]),
      section('room', [[null, 1]]),
      section('host', [[null, 1]]),
    ]).map((layout) => layout.groups.flatMap((group) => group.tiles.map((t) => t.shape)));
    // 手册 1, 房间 1 and 主持 1 share one line: each stacked. 手册 3 then 主持 1: 主持 lies alone, inline.
    expect(shapes).toEqual([['stacked'], ['stacked'], ['stacked']]);
    expect(
      layoutRoomMenu([section('manual', [[null, 3]]), section('host', [[null, 1]])]).map((layout) =>
        layout.groups.flatMap((group) => group.tiles.map((t) => t.shape)),
      ),
    ).toEqual([['stacked', 'stacked', 'stacked'], ['inline']]);
  });

  it('derives the label widths a line keeps from the tokens and the sheet it is drawn in', () => {
    // The phone width the menu is laid out for (docs/DESIGN.md, 390px primary).
    const sheetWidth = 390;
    const root = join(import.meta.dirname, '../../../..');
    const tokens = readFileSync(join(root, 'theme/tokens.css'), 'utf-8');
    // Type sizes are rem: the menu is laid out at the default root size (16px), where no label
    // breaks; a reader's larger text wraps a label inside its tile.
    const ROOT_FONT_PX = 16;
    const px = (name: string) => {
      const match = new RegExp(`--${name}: (\\d+(?:\\.\\d+)?)(px|rem);`).exec(tokens);
      if (match === null) throw new Error(`no px or rem --${name} in tokens.css`);
      return match[2] === 'rem' ? Number(match[1]) * ROOT_FONT_PX : Number(match[1]);
    };
    const sheetCss = readFileSync(join(root, 'components/BottomSheet.css'), 'utf-8');
    const menuCss = readFileSync(join(root, 'features/room/components/RoomMenuSheet.css'), 'utf-8');
    // The measures the derivation reads, where the sheet and the menu draw them.
    expect(sheetCss).toMatch(/\.bottom-sheet \{[^}]*border: var\(--border-width\) solid/);
    expect(sheetCss).toMatch(/\.bottom-sheet-body \{[^}]*padding: 0 var\(--space-large\) /);
    expect(menuCss).toMatch(/\.room-menu \{[^}]*gap: var\(--space-medium\) var\(--space-small\);/);
    const tileCss = readFileSync(join(root, 'components/IconTile.css'), 'utf-8');
    const faceCss = readFileSync(join(root, 'components/CardFace.css'), 'utf-8');
    expect(tileCss).toMatch(
      /\.icon-tile \{[^}]*padding: var\(--space-small\) var\(--space-tight\);/,
    );
    expect(faceCss).toMatch(/\.card-face \{[^}]*border: var\(--border-width\) solid/);
    const content = sheetWidth - 2 * px('border-width') - 2 * px('space-large');
    for (const [count, units] of LABEL_UNITS_FOR_TILES) {
      const tile = (content - (count - 1) * px('space-small')) / count;
      const label = tile - 2 * px('space-tight') - 2 * px('border-width');
      expect(Math.floor(label / px('font-body'))).toBe(units);
    }
  });
});
