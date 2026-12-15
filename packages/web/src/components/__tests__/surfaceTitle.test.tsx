/**
 * Every dialog and sheet title is the surface's h1 and names it; the surface's groups open at h2
 * under it (docs/DESIGN.md「Structure for screen readers」, Modern Web Guidance dialog). Only a
 * surface with no visible title is named by its `aria-label`; a sheet knows it has one because its
 * `SheetTitle` registers with it.
 */
import { render, screen, within } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';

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
        logName="SurfaceTitleDialog"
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
      <PickerSheet open title="选择玩家" onClose={vi.fn()} testId="sheet">
        <header>
          <SheetTitle className="pick-title">选择玩家</SheetTitle>
        </header>
        {GROUP}
      </PickerSheet>,
    );
    expectTitledSurface('sheet', '选择玩家');
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('pick-title');
  });

  it('is named by its visible title from the first commit, before the title registers', async () => {
    const atFirstCommit: { label: string | null; labelledBy: string | null }[] = [];
    // Laid out before SheetTitle, so its layout effect runs before the title registers.
    function FirstCommitProbe() {
      const ref = useRef<HTMLSpanElement>(null);
      useLayoutEffect(() => {
        const sheet = ref.current?.closest('[data-testid="sheet"]');
        if (!(sheet instanceof HTMLElement)) throw new Error('probe outside the sheet');
        const labelledBy = sheet.getAttribute('aria-labelledby');
        atFirstCommit.push({
          label: sheet.getAttribute('aria-label'),
          labelledBy:
            labelledBy === null ? null : (document.getElementById(labelledBy)?.textContent ?? ''),
        });
      }, []);
      return <span ref={ref} />;
    }
    const { rerender } = render(
      <InfoSheet open={false} title="名单" onClose={vi.fn()} testId="sheet">
        <FirstCommitProbe />
        <SheetTitle className="roster-title">名单</SheetTitle>
      </InfoSheet>,
    );
    rerender(
      <InfoSheet open title="名单" onClose={vi.fn()} testId="sheet">
        <FirstCommitProbe />
        <SheetTitle className="roster-title">名单</SheetTitle>
      </InfoSheet>,
    );
    const sheet = await screen.findByTestId('sheet');
    // aria-labelledby, which wins over aria-label, already points at the drawn title.
    expect(atFirstCommit).toEqual([{ label: '名单', labelledBy: '名单' }]);
    expect(sheet).not.toHaveAttribute('aria-label');
    expect(sheet).toHaveAccessibleName('名单');
  });

  it('takes its aria-label back when its drawn title goes away', () => {
    function Sheet({ withTitle }: { readonly withTitle: boolean }) {
      return (
        <InfoSheet open title="名单" onClose={vi.fn()} testId="sheet">
          {withTitle && <SheetTitle className="roster-title">名单</SheetTitle>}
          {GROUP}
        </InfoSheet>
      );
    }
    const { rerender } = render(<Sheet withTitle />);
    expect(screen.getByTestId('sheet')).not.toHaveAttribute('aria-label');
    rerender(<Sheet withTitle={false} />);
    expect(screen.getByTestId('sheet')).toHaveAttribute('aria-label', '名单');
    expect(screen.getByTestId('sheet')).toHaveAccessibleName('名单');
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

  it('refuses a sheet that draws a title beside its header’s', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <BottomSheet
          open
          title="重复"
          height="fit"
          header={{ description: null, closeLabel: null }}
          onClose={vi.fn()}
        >
          <SheetTitle className="own-title">重复</SheetTitle>
        </BottomSheet>,
      ),
    ).toThrow('BottomSheet「重复」draws two titles');
  });

  it('refuses a sheet whose children draw two titles', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <InfoSheet open title="重复" onClose={vi.fn()}>
          <SheetTitle className="own-title">重复</SheetTitle>
          <SheetTitle className="own-title">重复</SheetTitle>
        </InfoSheet>,
      ),
    ).toThrow('BottomSheet「重复」draws two titles');
  });

  it('refuses a SheetTitle outside a sheet', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<SheetTitle className="own-title">孤立</SheetTitle>)).toThrow(
      'SheetTitle renders only inside a BottomSheet',
    );
  });
});
