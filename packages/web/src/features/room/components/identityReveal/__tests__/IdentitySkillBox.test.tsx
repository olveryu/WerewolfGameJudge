/**
 * IdentitySkillBox: the fixed box's sections (the first is always the main one), the tone marks,
 * the items split on 「；」, the heading structure and the named scroll region.
 */
import { render, screen, within } from '@testing-library/react';

import type { DescriptionField } from '../../../model/DescriptionField';
import { IdentitySkillBox, splitSkillItems } from '../IdentitySkillBox';

const FIELDS: readonly DescriptionField[] = [
  { label: '被动特性', content: '被投票出局时可翻牌免死；翻牌后失去投票权', tone: 'default' },
  { label: '限制条件', content: '不能自爆', tone: 'warning' },
  { label: '胜利条件', content: '好人阵营获胜', tone: 'success' },
];

function sections(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.identity-skill-section'));
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Missing item ${index}`);
  return item;
}

describe('IdentitySkillBox', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('splits a section into items on 「；」', () => {
    expect(splitSkillItems('甲；乙；丙')).toEqual(['甲', '乙', '丙']);
    expect(splitSkillItems('只有一项')).toEqual(['只有一项']);
  });

  it('fails fast on two sections with the same heading', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <IdentitySkillBox
          fields={[
            { label: '角色说明', content: '甲' },
            { label: '角色说明', content: '乙' },
          ]}
          playsEntrance={false}
        />,
      ),
    ).toThrow('section headings must be distinct (got 角色说明, 角色说明)');
  });

  it('renders repeated items of one section as separate rows without a key clash', () => {
    const consoleError = vi.spyOn(console, 'error');
    render(
      <IdentitySkillBox
        fields={[{ label: '玩法', content: '描述；描述' }]}
        playsEntrance={false}
      />,
    );
    expect(
      within(at(sections(), 0))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['描述', '描述']);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("carries a section's test handles onto the section and its items", () => {
    render(
      <IdentitySkillBox
        fields={[
          { label: '本轮词语', content: '饕餮', testID: 'section-id', contentTestID: 'word-id' },
        ]}
        playsEntrance={false}
      />,
    );
    expect(screen.getByTestId('section-id')).toBe(at(sections(), 0));
    expect(screen.getByTestId('word-id').textContent).toBe('饕餮');
  });

  it('draws the first section as the main one even when it is not the active skill', () => {
    render(<IdentitySkillBox fields={FIELDS} playsEntrance={false} />);
    expect(sections().map((section) => section.dataset.rank)).toEqual(['main', 'detail', 'detail']);
    expect(
      within(at(sections(), 0))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['被投票出局时可翻牌免死', '翻牌后失去投票权']);
  });

  it('gives every section an h2 and marks the restriction by a tag and the win condition by a trophy', () => {
    render(<IdentitySkillBox fields={FIELDS} playsEntrance={false} />);
    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      '被动特性',
      '限制条件',
      '胜利条件',
    ]);
    // Only a plain section leads with the bar; the tag and the trophy take its place.
    expect(
      headings.map((heading) => heading.querySelector('.identity-skill-bar') !== null),
    ).toEqual([true, false, false]);
    expect(at(headings, 1).querySelector('.identity-skill-badge')).toHaveTextContent('限制条件');
    expect(at(headings, 2).querySelector('.identity-skill-trophy')).not.toBeNull();
    expect(at(headings, 2).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('scrolls in a named, focusable region and keeps the hint out of the accessibility tree', () => {
    render(<IdentitySkillBox fields={FIELDS} playsEntrance={false} />);
    const region = screen.getByRole('region', { name: '角色说明' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(within(region).getAllByRole('heading', { level: 2 })).toHaveLength(3);
    expect(screen.queryByText('下滑看全部')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('fails fast on an identity without sections', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<IdentitySkillBox fields={[]} playsEntrance={false} />)).toThrow(
      '[FAIL-FAST]',
    );
  });
});
