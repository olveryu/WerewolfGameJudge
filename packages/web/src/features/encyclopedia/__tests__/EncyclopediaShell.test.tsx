/**
 * EncyclopediaShell as a room's PanelDialog content (`parentPath` null): its segment tabs sit in the
 * panel's tab row and it renders no page title, so it takes no page focus (docs/DESIGN.md「Page
 * changes」).
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { PanelDialog } from '@/components/PanelDialog';
import { EncyclopediaShell } from '@/features/encyclopedia/EncyclopediaShell';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';

it('keeps live segment actions in the room heading without claiming page focus', async () => {
  requestHostPageFocus();
  render(
    <MemoryRouter>
      <PanelDialog
        open
        title="狼人杀玩法"
        height="full"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <EncyclopediaShell
          title="狼人杀玩法"
          parentPath={null}
          segments={[
            { key: 'roles', label: '角色' },
            { key: 'boards', label: '板子' },
          ]}
          initialTab="roles"
          segmentHeaderActions={{ roles: <button type="button">搜索角色</button> }}
          renderSegment={(key) => <p>{key === 'roles' ? '角色内容' : '板子内容'}</p>}
        />
      </PanelDialog>
    </MemoryRouter>,
  );
  await expectNoPageTitleIn(() => screen.findByText('角色内容'));
  const header = screen.getByRole('heading', { name: '狼人杀玩法' }).closest('header');
  if (!header) throw new Error('missing room heading');
  expect(within(header).getByRole('button', { name: '搜索角色' })).toBeVisible();
  await userEvent.click(screen.getByRole('tab', { name: '板子' }));
  expect(screen.getByText('板子内容')).toBeVisible();
  expect(screen.queryByRole('button', { name: '搜索角色' })).toBeNull();
  expect(within(header).getByRole('button', { name: '关闭详情' })).toBeVisible();
});
