import './Switch.css';

import type { InputHTMLAttributes } from 'react';

/**
 * Native checkbox styled as a switch (`role="switch"`). `tone="warning"` paints the on state in
 * the warning color for risky options.
 */
export function Switch({
  tone = 'primary',
  variant = 'track',
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'className' | 'style'> & {
  tone?: 'primary' | 'warning';
  variant?: 'track' | 'stamp' | 'seal';
}) {
  const input = (
    <input {...rest} type="checkbox" role="switch" className="switch" data-tone={tone} />
  );
  if (variant === 'track') return input;
  return (
    <span className="switch-stamp" data-variant={variant}>
      {input}
      <span aria-hidden>{variant === 'seal' ? '开 ✓' : '已开'}</span>
      <span aria-hidden>{variant === 'seal' ? '关' : '已关'}</span>
    </span>
  );
}
