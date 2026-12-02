import { fireEvent, render, screen } from '@testing-library/react';

import { assetLog } from '@/utils/logger';

import { RolePortrait, type RolePortraitImage } from '../RolePortrait';

const SEER: RolePortraitImage = { gameType: 'werewolf', roleId: 'seer', url: '/art/seer.webp' };

afterEach(() => vi.restoreAllMocks());

describe('RolePortrait', () => {
  it('draws a decorative image that reserves its box', () => {
    render(<RolePortrait image={SEER} size="lg" testId="portrait" />);
    const image = screen.getByTestId('portrait');
    expect(image).toHaveAttribute('src', '/art/seer.webp');
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('width', '512');
    expect(image).toHaveAttribute('height', '512');
    expect(image).toHaveAttribute('decoding', 'async');
    expect(image).toHaveAttribute('data-size', 'lg');
    expect(image).toHaveClass('role-portrait');
  });

  it('loads eagerly, never lazily', () => {
    render(<RolePortrait image={SEER} size="md" testId="portrait" />);
    expect(screen.getByTestId('portrait')).not.toHaveAttribute('loading');
  });

  it('logs a failed load with its game, role and url, and leaves the image as it is', () => {
    const warn = vi.spyOn(assetLog, 'warn').mockImplementation(() => undefined);
    render(<RolePortrait image={SEER} size="card" testId="portrait" />);
    const image = screen.getByTestId('portrait');
    expect(() => fireEvent.error(image)).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('角色立绘加载失败', {
      gameType: 'werewolf',
      roleId: 'seer',
      url: '/art/seer.webp',
    });
    expect(screen.getByTestId('portrait')).toHaveAttribute('src', '/art/seer.webp');
  });
});
