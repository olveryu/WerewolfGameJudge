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
  variant?: 'track' | 'stamp';
}) {
  const input = (
    <input {...rest} type="checkbox" role="switch" className="switch" data-tone={tone} />
  );
  if (variant === 'track') return input;
  return (
    <span className="switch-stamp">
      {input}
      <span aria-hidden>已开</span>
      <span aria-hidden>已关</span>
    </span>
  );
}
