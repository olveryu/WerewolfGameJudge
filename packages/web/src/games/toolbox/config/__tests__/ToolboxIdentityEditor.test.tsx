/**
 * ToolboxIdentitySetupDialog: the identity tabs sit in the panel's fixed tab row, and the presets,
 * which act on the whole set, come after「添加身份」at the end of the body instead of under one
 * identity's tab.
 */
import { DEFAULT_TOOLBOX_IDENTITY_CONFIG } from '@game-judge/game-engine/games/toolbox/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ToolboxIdentitySetupDialog } from '../ToolboxIdentityEditor';
import { createToolboxPreset } from '../toolboxPresetsApi';

vi.mock('../toolboxPresetsApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../toolboxPresetsApi')>();
  return {
    ...actual,
    toolboxPresetListOptions: {
      ...actual.toolboxPresetListOptions,
      queryFn: () => Promise.resolve([]),
    },
    createToolboxPreset: vi.fn(),
  };
});

const SAVABLE_IDENTITY = {
  identities: [
    { name: '狼人', description: '', count: 2 },
    { name: '平民', description: '', count: 4 },
  ],
  cardsPerPlayer: 1,
};

function renderDialog(isAnonymous = true, initial = DEFAULT_TOOLBOX_IDENTITY_CONFIG) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ToolboxIdentitySetupDialog
        open
        initial={initial}
        requirement={null}
        isAnonymous={isAnonymous}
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
    expect(tabList.closest('.panel-dialog-body')).toBeNull();
  });

  it('puts the presets after「添加身份」, not under the first identity tab', () => {
    renderDialog();
    const addIdentity = screen.getByRole('button', { name: '添加身份' });
    const presets = screen.getByText(/^身份方案/);
    expect(presets.closest('.panel-dialog-body')).not.toBeNull();
    expect(addIdentity.compareDocumentPosition(presets) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('freezes the preset name while a new preset is saved and frees it when the save fails', async () => {
    let fail: () => void = () => {
      throw new Error('the preset has not been sent');
    };
    vi.mocked(createToolboxPreset).mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('网络错误'));
      }),
    );
    renderDialog(false, SAVABLE_IDENTITY);
    const name = await screen.findByLabelText('方案名称', { selector: 'input' });
    fireEvent.change(name, { target: { value: '六人局' } });

    fireEvent.click(screen.getByRole('button', { name: '保存新方案' }));

    await waitFor(() => expect(createToolboxPreset).toHaveBeenCalledOnce());
    expect(screen.getByRole('group', { name: '方案名称' })).toBeDisabled();
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存新方案' })).toHaveAttribute('aria-busy', 'true');

    await act(async () => fail());
    await waitFor(() => expect(name).toBeEnabled());
  });
});
