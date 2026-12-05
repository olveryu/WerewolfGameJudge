/**
 * WerewolfIdentityReveal with a disguised seer (plan §6): the reveal is handed only the shown
 * identity, so neither its DOM nor any log line it writes (waiting for the art, closing before
 * 「知道了」) carries the real role id.
 */
import { render, waitFor } from '@testing-library/react';

import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { debugLogStore } from '@/utils/debugLogStore';

import { WerewolfIdentityReveal } from '../components/WerewolfIdentityReveal';

function viewing(overrides: Partial<RoleViewing> = {}): RoleViewing {
  return {
    isOpen: true,
    isPending: false,
    entrance: 'first',
    isConfirmationDisabled: false,
    open: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WerewolfIdentityReveal with a disguised seer', () => {
  it.each(['mirrorSeer', 'drunkSeer'] as const)(
    'writes no %s into the DOM or the logs',
    async (roleId) => {
      const lines: string[] = [];
      vi.spyOn(debugLogStore, 'addLog').mockImplementation((message) => {
        lines.push(message);
      });
      // Not decoded yet: the first reveal logs its wait for each image.
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
      const { rerender } = render(
        <WerewolfIdentityReveal
          viewing={viewing()}
          roleId={roleId}
          seat={2}
          seerLabelMap={undefined}
        />,
      );
      await waitFor(() =>
        expect(document.querySelector('.identity-reveal-scene')).toHaveAttribute(
          'data-ready',
          'true',
        ),
      );
      expect(document.body.innerHTML).not.toContain(roleId);

      // Closed before 「知道了」: the seat changed under the first reveal.
      rerender(
        <WerewolfIdentityReveal
          viewing={viewing({ isOpen: false })}
          roleId={roleId}
          seat={2}
          seerLabelMap={undefined}
        />,
      );

      expect(lines.some((line) => line.includes('开牌等待图片解码'))).toBe(true);
      expect(lines.some((line) => line.includes('首次开牌在确认前关闭'))).toBe(true);
      expect(lines.some((line) => line.includes('"assetId":"seer"'))).toBe(true);
      for (const line of lines) expect(line).not.toContain(roleId);
    },
  );
});
