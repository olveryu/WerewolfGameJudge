/**
 * The role filter sheet's faction sections keep their open state while the sheet is closed: the
 * screen keeps it, and the sheet unmounts its content when it closes.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { PanelDialog, PanelHeaderActions, PanelSubpage } from '@/components/PanelDialog';
import { BoardPickerScreen } from '@/games/werewolf/screens/BoardPickerScreen/BoardPickerScreen';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';
import { TESTIDS } from '@/testids';

function renderPicker() {
  const element = <BoardPickerScreen exitPath="/games" onSelect={vi.fn()} onCustom={null} />;
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element }])} />);
}

/** The faction sections of the open filter sheet, as their folds. */
async function factionFolds(): Promise<HTMLDetailsElement[]> {
  const sheet = await screen.findByRole('dialog', { name: '筛选角色' });
  return within(sheet)
    .getAllByTestId(TESTIDS.disclosureSummary)
    .map((summary) => {
      const fold = summary.parentElement;
      if (!(fold instanceof HTMLDetailsElement)) throw new Error('a section head outside its fold');
      return fold;
    });
}

it('shows villagers before the special faction in the expanded piper roster', async () => {
  renderPicker();
  fireEvent.click(screen.getByTestId(TESTIDS.boardPickerCategoryTab('thirdParty')));
  const header = screen.getByTestId(TESTIDS.boardCardHeader('吹笛者'));
  fireEvent.click(header);
  const card = header.closest('article');
  if (!card) throw new Error('missing piper board');
  const roster = within(card);
  const villagers = await roster.findByRole('button', { name: '平民×3' });
  const piper = roster.getByRole('button', { name: '吹笛者' });
  expect(villagers.compareDocumentPosition(piper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

describe('BoardPickerScreen role filter', () => {
  it('keeps an opened faction section open after the sheet closes and opens again', async () => {
    renderPicker();
    fireEvent.click(screen.getByRole('button', { name: '筛选角色' }));
    const [first, ...others] = await factionFolds();
    if (first === undefined) throw new Error('the filter sheet has no faction section');
    expect([first, ...others].map((fold) => fold.open)).toEqual(
      [first, ...others].map(() => false),
    );

    first.open = true;
    fireEvent(first, new Event('toggle'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '筛选角色' })).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '筛选角色' }));
    const [reopened, ...rest] = await factionFolds();
    expect(reopened?.open).toBe(true);
    expect(rest.map((fold) => fold.open)).toEqual(rest.map(() => false));
  });
});

describe('BoardPickerScreen in a dialog', () => {
  it('places controls next to Back, not in the covered panel or a new page header', async () => {
    requestHostPageFocus();
    const element = (
      <PanelDialog
        open
        title="房间设置"
        height="full"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <PanelHeaderActions>清空角色</PanelHeaderActions>
        <PanelSubpage title="选择板子" unsavedChanges={null} onBack={vi.fn()} footer={null}>
          <BoardPickerScreen exitPath={null} onSelect={vi.fn()} onCustom={null} />
        </PanelSubpage>
      </PanelDialog>
    );
    render(<RouterProvider router={createMemoryRouter([{ path: '/', element }])} />);
    await expectNoPageTitleIn(() => screen.findByTestId(TESTIDS.boardPickerScreenRoot));
    const header = screen.getByTestId(TESTIDS.panelSubpageBack).closest('header');
    expect(header).toContainElement(screen.getByRole('button', { name: '筛选角色' }));
    expect(header).not.toHaveTextContent('清空角色');
    expect(screen.getByText('清空角色').closest('header')).not.toBe(header);
  });
});
