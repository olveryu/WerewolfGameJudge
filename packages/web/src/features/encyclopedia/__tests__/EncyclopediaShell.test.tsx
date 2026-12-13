/**
 * EncyclopediaShell as a room's PanelDialog content (`parentPath` null): its segment tabs sit in the
 * panel's tab row and it renders no page title, so it takes no page focus (docs/DESIGN.md「Page
 * changes」).
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { PanelDialog } from '@/components/PanelDialog';
import { EncyclopediaShell } from '@/features/encyclopedia/EncyclopediaShell';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';

it('renders no page title in a room dialog and takes no page focus', async () => {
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
          renderSegment={(key) => <p>{key === 'roles' ? '角色内容' : '板子内容'}</p>}
        />
      </PanelDialog>
    </MemoryRouter>,
  );
  await expectNoPageTitleIn(() => screen.findByText('角色内容'));
  expect(screen.getByRole('tab', { name: '角色' })).toBeInTheDocument();
});
