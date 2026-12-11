/**
 * The shared key family the admin console and the app both draw with: Button's quiet and
 * destructive-entry variants, ButtonLink, Pressable, OptionRow (choice and page) and the status
 * Badge. Each test pins the semantic contract (role, state attribute, label), not the look.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { Badge } from '../Badge';
import { Button, ButtonLink } from '../Button';
import { KeyLook } from '../keyPress';
import { OptionRow } from '../OptionRow';
import { Pressable } from '../Pressable';

function renderAt(path: string, element: ReactNode) {
  const router = createMemoryRouter(
    [
      { path: '/admin', element },
      { path: '/admin/users', element },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('Button', () => {
  it.each(['text', 'danger-outline'] as const)(
    'renders the %s variant as a native button',
    (variant) => {
      const onClick = vi.fn();
      render(
        <Button variant={variant} size="sm" onClick={onClick}>
          拒绝
        </Button>,
      );
      const key = screen.getByRole('button', { name: '拒绝' });
      expect(key).toHaveAttribute('data-variant', variant);
      expect(key).toHaveAttribute('type', 'button');
      key.click();
      expect(onClick).toHaveBeenCalledOnce();
    },
  );

  it('is busy and unavailable while loading, without the native disabled state', () => {
    render(<Button look={KeyLook.busy}>确认发放</Button>);
    const key = screen.getByRole('button', { name: '确认发放' });
    expect(key).toHaveAttribute('aria-busy', 'true');
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).toBeEnabled();
  });
});

describe('ButtonLink', () => {
  it('navigates as a link drawn with the button sheet and can replace the entry', async () => {
    const user = userEvent.setup();
    const router = renderAt(
      '/admin',
      <ButtonLink to="/admin/users" variant="secondary" replace>
        用户
      </ButtonLink>,
    );
    const link = screen.getByRole('link', { name: '用户' });
    expect(link).toHaveClass('button');
    expect(link).toHaveAttribute('data-variant', 'secondary');
    await user.click(link);
    expect(router.state.location.pathname).toBe('/admin/users');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});

describe('Pressable', () => {
  it('keeps button semantics around its content and forwards attributes', () => {
    const onClick = vi.fn();
    render(
      <Pressable aria-label="总数：12,345，查看完整数值" onClick={onClick}>
        <strong>1.2万</strong>
      </Pressable>,
    );
    const target = screen.getByRole('button', { name: '总数：12,345，查看完整数值' });
    expect(target).toHaveAttribute('type', 'button');
    target.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('marks a press that fills its container in both axes only when asked', () => {
    render(
      <>
        <Pressable aria-label="铺满" fill>
          <span>1</span>
        </Pressable>
        <Pressable aria-label="默认">
          <span>2</span>
        </Pressable>
      </>,
    );
    expect(screen.getByRole('button', { name: '铺满' })).toHaveAttribute('data-fill');
    expect(screen.getByRole('button', { name: '默认' })).not.toHaveAttribute('data-fill');
  });
});

describe('OptionRow', () => {
  it('marks the chosen value with aria-pressed and a check', async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(
      <>
        <OptionRow label="全部状态" count="6" selected onPress={vi.fn()} />
        <OptionRow label="审核中" count="0" selected={false} onPress={onPress} />
      </>,
    );
    const chosen = screen.getByRole('button', { name: '全部状态（6）' });
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(chosen.querySelector('svg')).not.toBeNull();
    const other = screen.getByRole('button', { name: '审核中（0）' });
    expect(other).toHaveAttribute('aria-pressed', 'false');
    expect(other.querySelector('svg')).toBeNull();
    await user.click(other);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('marks the current page with aria-current and navigates by replacing the entry', async () => {
    const user = userEvent.setup();
    const router = renderAt(
      '/admin',
      <>
        <OptionRow to="/admin" end label="总览" showCheck={false} />
        <OptionRow to="/admin/users" label="用户" showCheck={false} />
      </>,
    );
    expect(screen.getByRole('link', { name: '总览' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '用户' })).not.toHaveAttribute('aria-current');
    await user.click(screen.getByRole('link', { name: '用户' }));
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.getByRole('link', { name: '用户' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '用户' }).querySelector('svg')).toBeNull();
  });
});

describe('Badge', () => {
  it.each(['success', 'warning', 'danger'] as const)(
    'leads a %s status with a dot and keeps its text',
    (tone) => {
      const { container } = render(<Badge tone={tone}>注意 63%</Badge>);
      expect(screen.getByText('注意 63%')).toBeVisible();
      expect(container.querySelector('.badge-dot')).not.toBeNull();
    },
  );

  it('draws no dot for a faction tone', () => {
    const { container } = render(<Badge tone="wolf">狼人</Badge>);
    expect(container.querySelector('.badge-dot')).toBeNull();
  });
});
