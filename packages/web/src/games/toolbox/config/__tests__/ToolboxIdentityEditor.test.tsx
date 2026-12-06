/**
 * ToolboxIdentitySetupDialog: the identity tabs sit in the panel's fixed tab row, and the presets,
 * which act on the whole set, come after「添加身份」at the end of the body instead of under one
 * identity's tab.
 */
import { DEFAULT_TOOLBOX_IDENTITY_CONFIG } from '@game-judge/game-engine/games/toolbox/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { ToolboxIdentitySetupDialog } from '../ToolboxIdentityEditor';

function renderDialog() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ToolboxIdentitySetupDialog
        open
        initial={DEFAULT_TOOLBOX_IDENTITY_CONFIG}
        requirement={null}
        isAnonymous
        onDone={vi.fn()}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe('ToolboxIdentitySetupDialog', () => {
  it('places the identity tabs in the fixed tab row, outside the scrolling body', () => {
    renderDialog();
    const tabList = screen.getByRole('tablist', { name: '身份' });
    expect(tabList.closest('.panel-dialog-tabs')).not.toBeNull();
    expect(tabList.closest('.bottom-sheet-body')).toBeNull();
  });

  it('puts the presets after「添加身份」, not under the first identity tab', () => {
    renderDialog();
    const addIdentity = screen.getByRole('button', { name: '添加身份' });
    const presets = screen.getByText(/^身份方案/);
    expect(presets.closest('.bottom-sheet-body')).not.toBeNull();
    expect(addIdentity.compareDocumentPosition(presets) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
});
