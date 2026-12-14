/**
 * Every dialog and sheet title is the surface's h1 and names it; the surface's groups open at h2
 * under it (docs/DESIGN.md「Structure for screen readers」, Modern Web Guidance dialog). Only a
 * surface with no visible title is named by its `aria-label`.
 */
import { render, screen, within } from '@testing-library/react';

import { BottomSheet, SheetTitle } from '../BottomSheet';
import { DecisionDialog } from '../DecisionDialog';
import { InfoSheet } from '../InfoSheet';
import { PickerSheet } from '../PickerSheet';
import { SectionHeading } from '../SectionHeading';

const GROUP = <SectionHeading tier="group">分组</SectionHeading>;

function expectTitledSurface(testId: string, title: string) {
  const surface = screen.getByTestId(testId);
  const heading = within(surface).getByRole('heading', { level: 1, name: title });
  expect(surface).not.toHaveAttribute('aria-label');
  expect(surface).toHaveAttribute('aria-labelledby', heading.id);
  expect(surface).toHaveAccessibleName(title);
  expect(within(surface).getByRole('heading', { level: 2, name: '分组' })).toBeInTheDocument();
}

describe('surface titles', () => {
  it('draws a decision card’s title as its h1, its groups at h2', () => {
    render(
      <DecisionDialog
        open
        onClose={null}
        title="结果"
        testId="decision"
        actions={{ kind: 'auto', reason: 'Advances on its countdown.' }}
      >
        {GROUP}
      </DecisionDialog>,
    );
    expectTitledSurface('decision', '结果');
  });

  it('draws a sheet header’s title as its h1, its groups at h2', () => {
    render(
      <InfoSheet
        open
        title="概率公示"
        header={{ description: null, closeLabel: '关闭' }}
        onClose={vi.fn()}
        testId="sheet"
      >
        {GROUP}
      </InfoSheet>,
    );
    expectTitledSurface('sheet', '概率公示');
  });

  it('names a sheet by the title its own heading row draws', () => {
    render(
      <PickerSheet open title="选择玩家" ownTitle onClose={vi.fn()} testId="sheet">
        <header>
          <SheetTitle className="pick-title">选择玩家</SheetTitle>
        </header>
        {GROUP}
      </PickerSheet>,
    );
    expectTitledSurface('sheet', '选择玩家');
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('pick-title');
  });

  it('names a sheet with no visible title by its aria-label, its groups still at h2', () => {
    render(
      <InfoSheet open title="菜单" onClose={vi.fn()} testId="sheet">
        {GROUP}
      </InfoSheet>,
    );
    const sheet = screen.getByTestId('sheet');
    expect(sheet).toHaveAttribute('aria-label', '菜单');
    expect(within(sheet).queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { level: 2, name: '分组' })).toBeInTheDocument();
  });

  it('refuses a sheet that draws both a header title and its own', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <BottomSheet
          open
          title="重复"
          height="fit"
          header={{ description: null, closeLabel: null }}
          ownTitle
          onClose={vi.fn()}
        >
          {GROUP}
        </BottomSheet>,
      ),
    ).toThrow('draws its header title and an own title');
  });
});
