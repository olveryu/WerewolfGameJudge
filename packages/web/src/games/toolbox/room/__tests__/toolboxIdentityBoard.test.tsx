/**
 * A toolbox identity's introduction: the plate says 「身份牌」 (a name runs to 20 characters), while
 * the dialog, its heading and the logs carry the identity's own name.
 */
import { TOOLBOX_IDENTITY_LIMITS } from '@game-judge/game-engine/games/toolbox/public';
import { render, screen, waitFor } from '@testing-library/react';

import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';

import { toToolboxIdentityIntro } from '../toolboxIdentityBoard';

const logs = vi.hoisted(() => ({
  assetWarn: vi.fn<(message: string, fields: Record<string, string>) => void>(),
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  return { ...actual, assetLog: { ...actual.assetLog, warn: logs.assetWarn } };
});

/** A name at the engine's limit: far past the plate's one line. */
const LONG_NAME = '午夜钟楼守夜人'.padEnd(TOOLBOX_IDENTITY_LIMITS.nameMaxLength, '甲');

const IDENTITY = {
  identities: [
    { name: '队长', description: '', count: 1 },
    { name: LONG_NAME, description: '天亮前不能说话', count: 2 },
  ],
  cardsPerPlayer: 1,
};

/** Renders an identity's introduction and waits for its scene's decode to settle. */
async function renderIntro(roleId: string) {
  render(
    <RoleIntroDialog
      open
      onExitComplete={vi.fn()}
      intro={toToolboxIdentityIntro(IDENTITY, roleId)}
      gameType="toolbox"
      actions={NO_INTRO_ACTIONS}
      onClose={vi.fn()}
      testIds={ROLE_INTRO_TEST_IDS}
    />,
  );
  await waitFor(() =>
    expect(document.querySelector('.identity-reveal-scene')).toHaveAttribute('data-ready', 'true'),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  logs.assetWarn.mockReset();
});

describe('toToolboxIdentityIntro', () => {
  it('names the dialog and its heading by the identity while the plate says 身份牌', async () => {
    await renderIntro('1');
    expect(LONG_NAME).toHaveLength(TOOLBOX_IDENTITY_LIMITS.nameMaxLength);
    const plate = screen.getByTestId(ROLE_INTRO_TEST_IDS.name);
    const seen = plate.querySelector('[aria-hidden="true"]');
    expect(seen).toHaveTextContent(/^身份牌$/);
    expect(plate.querySelector('.visually-hidden')).toHaveTextContent(LONG_NAME);
    expect(screen.getByRole('dialog', { name: LONG_NAME })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: LONG_NAME })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '身份牌' })).toBeNull();
  });

  it('writes the name out in the left column, then the count; the name is not repeated as the description', async () => {
    await renderIntro('1');
    const rows = Array.from(document.querySelectorAll('.identity-reveal-info-row')).map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([`身份${LONG_NAME}`, '数量2 张']);
    expect(document.querySelector('.identity-reveal-glyph')).toHaveTextContent('午');
    expect(screen.getByRole('dialog', { name: LONG_NAME })).toHaveAccessibleDescription('');
  });

  it('logs a failed scene with the identity it introduces', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockRejectedValue(new Error('EncodingError'));
    await renderIntro('0');
    expect(logs.assetWarn).toHaveBeenCalledOnce();
    expect(logs.assetWarn).toHaveBeenCalledWith(
      '角色介绍图片加载失败',
      expect.objectContaining({ gameType: 'toolbox', name: '队长', entrance: 'intro' }),
      expect.objectContaining({ message: 'EncodingError' }),
    );
  });

  it('fails fast on a chip outside the public config', () => {
    expect(() => toToolboxIdentityIntro(IDENTITY, '2')).toThrow('FAIL-FAST');
  });
});
