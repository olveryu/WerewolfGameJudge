/**
 * KeyRoleRow reads its chip count from the measure layer: the chips' ends and the 「+N」 after them,
 * against the row's own width. jsdom has no layout, so each test lays the layer out the way the
 * row's CSS would (chips and 「+N」 at their own widths, a 4px gap) and notifies the observer.
 */
import { Faction } from '@game-judge/game-engine/games/werewolf/public';
import { act, render } from '@testing-library/react';

import type { TemplateRoleItem } from '@/games/werewolf/screens/ConfigScreen/configHelpers';

import { KeyRoleRow } from '../KeyRoleRow';

const GAP = 4;
/** A chip's width: 12px a character, 8px side paddings, 1px borders. A 「+N」: 8px a character. */
function widthOf(element: HTMLElement): number {
  const text = element.textContent;
  return element.classList.contains('board-card-key-role')
    ? text.length * 12 + 18
    : text.length * 8;
}

const ROLES: readonly [TemplateRoleItem, ...TemplateRoleItem[]] = [
  { roleId: 'gargoyle', displayName: '觉醒石像鬼', count: 1, faction: Faction.Wolf },
  { roleId: 'seer', displayName: '预言家', count: 1, faction: Faction.God },
  { roleId: 'witch', displayName: '女巫', count: 1, faction: Faction.God },
  { roleId: 'hunter', displayName: '猎人', count: 1, faction: Faction.God },
  { roleId: 'guard', displayName: '守卫', count: 1, faction: Faction.God },
  { roleId: 'idiot', displayName: '白痴', count: 1, faction: Faction.God },
];

let rowWidth = 0;
let notify: () => void = () => {
  throw new Error('no ResizeObserver was created');
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return widthOf(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    let left = 0;
    for (let sibling = this.previousElementSibling; sibling !== null;) {
      if (!(sibling instanceof HTMLElement)) throw new Error('a non-HTML sibling in the layer');
      left += widthOf(sibling) + GAP;
      sibling = sibling.previousElementSibling;
    }
    return left;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => rowWidth);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The chips and the 「+N」 the row shows, without the measure layer. */
function shownText(container: HTMLElement): string[] {
  const row = container.querySelector('.board-card-key-roles');
  if (row === null) throw new Error('no key role row');
  return [...row.children]
    .filter((child) => !child.classList.contains('board-card-key-roles-layer'))
    .map((child) => child.textContent);
}

describe('KeyRoleRow', () => {
  it('shows the chips that fit with the 「+N」 they leave, from the first measure', () => {
    // Chips end at 78, 136, 182, 228, 274, 320; 「+2」 after four adds 4 + 16.
    rowWidth = 260;
    const { container } = render(<KeyRoleRow keyRoles={ROLES} specialCount={6} />);
    expect(shownText(container)).toEqual(['觉醒石像鬼', '预言家', '女巫', '猎人', '+2']);
  });

  it('shows every chip and no 「+N」 when they all fit', () => {
    rowWidth = 320;
    const { container } = render(<KeyRoleRow keyRoles={ROLES} specialCount={6} />);
    expect(shownText(container)).toEqual(['觉醒石像鬼', '预言家', '女巫', '猎人', '守卫', '白痴']);
  });

  it('counts a role held twice in 「+N」 and measures again when the row resizes', () => {
    rowWidth = 320;
    const { container } = render(<KeyRoleRow keyRoles={ROLES} specialCount={7} />);
    // Six chips end at 320 but leave 「+1」: five and 「+2」 (274 + 20) fit.
    expect(shownText(container)).toEqual(['觉醒石像鬼', '预言家', '女巫', '猎人', '守卫', '+2']);

    // Narrower: three chips end at 182, and 「+4」 adds 20.
    rowWidth = 210;
    act(() => notify());
    expect(shownText(container)).toEqual(['觉醒石像鬼', '预言家', '女巫', '+4']);
  });
});
