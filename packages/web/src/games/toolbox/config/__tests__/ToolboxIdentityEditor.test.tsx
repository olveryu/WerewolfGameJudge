/**
 * ToolboxIdentitySetupDialog: the drop-down picking the identity being edited sits in the panel's
 * fixed tab row, and the presets, which act on the whole set, come after「添加身份」at the end of
 * the body instead of with one identity.
 */
import { DEFAULT_TOOLBOX_IDENTITY_CONFIG } from '@game-judge/game-engine/games/toolbox/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { confirmAction } from '@/features/room/confirm';
import {
  openSelect,
  optionLabels,
  pickSelectOption,
  selectedText,
  selectTrigger,
} from '@/test-utils/select';
import { handleError } from '@/utils/errorPipeline';

import { ToolboxIdentitySetupDialog } from '../ToolboxIdentityEditor';
import {
  createToolboxPreset,
  deleteToolboxPreset,
  type ToolboxPreset,
  updateToolboxPreset,
} from '../toolboxPresetsApi';

const presetList = vi.hoisted(() => ({ items: [] as readonly unknown[] }));

vi.mock('../toolboxPresetsApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../toolboxPresetsApi')>();
  return {
    ...actual,
    toolboxPresetListOptions: {
      ...actual.toolboxPresetListOptions,
      queryFn: () => Promise.resolve(presetList.items),
    },
    createToolboxPreset: vi.fn(),
    updateToolboxPreset: vi.fn(),
    deleteToolboxPreset: vi.fn(),
  };
});
vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));
vi.mock('@/utils/errorPipeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/errorPipeline')>()),
  handleError: vi.fn(),
}));

const SAVABLE_IDENTITY = {
  identities: [
    { name: '狼人', description: '', count: 2 },
    { name: '平民', description: '', count: 4 },
  ],
  cardsPerPlayer: 1,
};

function renderDialog(
  isAnonymous = true,
  initial = DEFAULT_TOOLBOX_IDENTITY_CONFIG,
  client = new QueryClient(),
) {
  return render(
    <QueryClientProvider client={client}>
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
  it('places the identity drop-down in the fixed tab row, outside the scrolling body', () => {
    renderDialog();
    const identities = selectTrigger(screen, '身份');
    expect(identities.closest('.panel-dialog-tabs')).not.toBeNull();
    expect(identities.closest('.bottom-sheet-body')).toBeNull();
  });

  it('edits the identity picked in the drop-down', async () => {
    renderDialog(true, SAVABLE_IDENTITY);
    expect(screen.getByLabelText('身份名称')).toHaveValue('狼人');
    await pickSelectOption(screen, '身份', '平民');
    expect(screen.getByLabelText('身份名称')).toHaveValue('平民');
    fireEvent.change(screen.getByLabelText('身份名称'), { target: { value: '村民' } });
    expect(selectedText(screen, '身份')).toBe('村民');
    expect(optionLabels(await openSelect(screen, '身份'))).toEqual(['狼人', '村民']);
  });

  it('picks a new identity as soon as it is added, so its form is the one shown', async () => {
    renderDialog(true, SAVABLE_IDENTITY);
    fireEvent.click(screen.getByRole('button', { name: '添加身份' }));
    expect(screen.getByLabelText('身份名称')).toHaveValue('');
    expect(selectedText(screen, '身份')).toBe('身份 3');
    const list = await openSelect(screen, '身份');
    expect(within(list).getAllByRole('option')).toHaveLength(3);
    expect(within(list).getByRole('option', { selected: true })).toHaveTextContent('身份 3');
  });

  it('puts the presets after「添加身份」, not under the first identity', () => {
    renderDialog();
    const addIdentity = screen.getByRole('button', { name: '添加身份' });
    const presets = screen.getByText(/^身份方案/);
    expect(presets.closest('.bottom-sheet-body')).not.toBeNull();
    expect(addIdentity.compareDocumentPosition(presets) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('removes an identity only after its confirmation is accepted', async () => {
    vi.mocked(confirmAction).mockClear();
    renderDialog(true, SAVABLE_IDENTITY);
    const identities = async () => {
      const labels = optionLabels(await openSelect(screen, '身份'));
      fireEvent.click(screen.getByRole('button', { name: '关闭选择身份' }));
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      return labels;
    };
    expect(await identities()).toEqual(['狼人', '平民']);

    fireEvent.click(screen.getByRole('button', { name: '删除身份 1' }));
    expect(confirmAction).toHaveBeenCalledTimes(1);
    const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
    if (confirmation === undefined) throw new Error('expected a remove confirmation');
    expect(confirmation).toMatchObject({
      label: '删除「狼人」？',
      tone: 'danger',
      confirmText: '删除',
    });
    // Not confirmed (dismissed): the identity stays.
    expect(await identities()).toEqual(['狼人', '平民']);

    act(() => confirmation.onConfirm());
    expect(await identities()).toEqual(['平民']);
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
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存新方案' })).toHaveAttribute('aria-busy', 'true');

    await act(async () => fail());
    await waitFor(() => expect(name).toBeEnabled());
  });

  describe('the selected preset’s update and delete', () => {
    const SIX_PLAYERS: ToolboxPreset = {
      id: 'preset-1',
      name: '六人局',
      identity: SAVABLE_IDENTITY,
      version: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    beforeEach(() => {
      presetList.items = [SIX_PLAYERS];
      vi.mocked(confirmAction).mockClear();
      vi.mocked(handleError).mockClear();
    });

    afterEach(() => {
      presetList.items = [];
    });

    /** A request that stays in flight until `fail` rejects it. */
    function failingLater(): { readonly request: Promise<never>; readonly fail: () => void } {
      let fail: () => void = () => {
        throw new Error('the request has not been sent');
      };
      const request = new Promise<never>((_resolve, reject) => {
        fail = () => reject(new Error('网络错误'));
      });
      return { request, fail: () => fail() };
    }

    it.each([
      {
        keyName: '更新已选方案',
        other: '删除已选方案',
        stall: () => {
          const later = failingLater();
          vi.mocked(updateToolboxPreset).mockReturnValueOnce(later.request);
          return later.fail;
        },
        sent: () => vi.mocked(updateToolboxPreset).mock.calls.length,
      },
      {
        keyName: '删除已选方案',
        other: '更新已选方案',
        stall: () => {
          const later = failingLater();
          vi.mocked(deleteToolboxPreset).mockReturnValueOnce(later.request);
          return later.fail;
        },
        sent: () => vi.mocked(deleteToolboxPreset).mock.calls.length,
      },
    ])(
      '$keyName runs on its key after the confirmation and frees the group when it fails',
      async ({ keyName, other, stall, sent }) => {
        const fail = stall();
        const before = sent();
        renderDialog(false, SAVABLE_IDENTITY);
        const choice = await screen.findByLabelText('使用已保存的方案');
        await pickSelectOption(screen, '使用已保存的方案', '六人局');
        fireEvent.click(screen.getByRole('button', { name: keyName }));
        expect(sent()).toBe(before);
        const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
        if (confirmation === undefined) throw new Error(`${keyName} asked no confirmation`);
        act(() => confirmation.onConfirm());
        await waitFor(() => expect(sent()).toBe(before + 1));

        const pressed = screen.getByRole('button', { name: keyName });
        expect(pressed).toHaveAttribute('aria-busy', 'true');
        expect(pressed).toBeEnabled();
        expect(screen.getByRole('button', { name: other })).toBeDisabled();
        expect(screen.getByRole('button', { name: '保存新方案' })).toBeDisabled();
        expect(choice).toBeDisabled();

        await act(async () => fail());
        await waitFor(() => expect(handleError).toHaveBeenCalledOnce());
        expect(screen.getByRole('button', { name: keyName })).not.toHaveAttribute('aria-busy');
        expect(screen.getByRole('button', { name: other })).toBeEnabled();
        expect(choice).toBeEnabled();
      },
    );

    it('opens on「选择方案」with nothing picked, and the arrow moves to the first preset', async () => {
      renderDialog(false, SAVABLE_IDENTITY);
      await screen.findByLabelText('使用已保存的方案');
      expect(selectedText(screen, '使用已保存的方案')).toBe('选择方案');
      const list = await openSelect(screen, '使用已保存的方案');
      const none = within(list).getByRole('option', { name: '选择方案' });
      expect(none).toHaveAttribute('aria-selected', 'true');
      await waitFor(() => expect(list).toHaveAttribute('aria-activedescendant', none.id));
      fireEvent.keyDown(list, { key: 'ArrowDown' });
      const first = within(list).getByRole('option', { name: '六人局' });
      await waitFor(() => expect(list).toHaveAttribute('aria-activedescendant', first.id));
    });

    it('puts away the update and delete keys when「选择方案」is picked again, keeping the name', async () => {
      renderDialog(false, SAVABLE_IDENTITY);
      await screen.findByLabelText('使用已保存的方案');
      await pickSelectOption(screen, '使用已保存的方案', '六人局');
      expect(screen.getByRole('button', { name: '更新已选方案' })).toBeInTheDocument();
      await pickSelectOption(screen, '使用已保存的方案', '选择方案');
      expect(screen.queryByRole('button', { name: '更新已选方案' })).toBeNull();
      expect(screen.queryByRole('button', { name: '删除已选方案' })).toBeNull();
      expect(screen.getByLabelText('方案名称', { selector: 'input' })).toHaveValue('六人局');
    });

    it('shows「选择方案」once the picked preset leaves the list', async () => {
      const client = new QueryClient();
      renderDialog(false, SAVABLE_IDENTITY, client);
      await screen.findByLabelText('使用已保存的方案');
      await pickSelectOption(screen, '使用已保存的方案', '六人局');
      presetList.items = [];
      await act(() => client.invalidateQueries());
      await waitFor(() => expect(screen.queryByLabelText('使用已保存的方案')).toBeNull());
      presetList.items = [SIX_PLAYERS, { ...SIX_PLAYERS, id: 'preset-2', name: '八人局' }];
      await act(() => client.invalidateQueries());
      await waitFor(() => expect(selectedText(screen, '使用已保存的方案')).toBe('六人局'));
      presetList.items = [{ ...SIX_PLAYERS, id: 'preset-2', name: '八人局' }];
      await act(() => client.invalidateQueries());
      await waitFor(() => expect(selectedText(screen, '使用已保存的方案')).toBe('选择方案'));
      expect(screen.queryByRole('button', { name: '更新已选方案' })).toBeNull();
    });
  });
});
