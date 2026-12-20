import { render } from '@testing-library/react';

import { QuotedNameText } from '../QuotedNameText';

describe('QuotedNameText', () => {
  it('keeps each 「quoted」 name in its own non-wrapping span and the prose as text', () => {
    const { container } = render(
      <p>
        <QuotedNameText text="请选择要查验的玩家，如不使用请点击「不用技能」" />
      </p>,
    );
    expect(container.textContent).toBe('请选择要查验的玩家，如不使用请点击「不用技能」');
    const names = container.querySelectorAll('.quoted-name');
    expect([...names].map((name) => name.textContent)).toEqual(['「不用技能」']);
  });

  it('renders prose without quotes unchanged', () => {
    const { container } = render(
      <p>
        <QuotedNameText text="天黑请闭眼" />
      </p>,
    );
    expect(container.innerHTML).toBe('<p>天黑请闭眼</p>');
  });
});
