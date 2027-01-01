import { render } from '@testing-library/react';

import { WholeTermsText } from '../WholeTermsText';

function termsOf(text: string): string[] {
  const { container } = render(
    <p>
      <WholeTermsText text={text} />
    </p>,
  );
  expect(container.textContent).toBe(text);
  return [...container.querySelectorAll('.whole-term')].map((term) => term.textContent ?? '');
}

describe('WholeTermsText', () => {
  it('keeps each 「quoted」 name in its own span and the prose as text', () => {
    expect(termsOf('请选择要查验的玩家，如不使用请点击「不用技能」')).toEqual(['「不用技能」']);
  });

  it('keeps each seat number whole, with or without the space before 号', () => {
    expect(termsOf('未投票：1号 10号 11号 12号')).toEqual(['1号', '10号', '11号', '12号']);
    expect(termsOf('等待组队者组队（2 号座位）')).toEqual(['2 号']);
  });

  it('renders prose without terms unchanged', () => {
    const { container } = render(
      <p>
        <WholeTermsText text="天黑请闭眼" />
      </p>,
    );
    expect(container.innerHTML).toBe('<p>天黑请闭眼</p>');
  });

  it('respects supplied groups without inferring name boundaries in plain prose', () => {
    const parts = ['9 号 · 小雨 晚安', ' ', '查验', ' ', '10 号 · 旅人，', '等待确认'];
    expect(termsOf(parts.join(''))).toEqual(['9 号', '10 号']);
    const { container } = render(<WholeTermsText text={parts} />);
    expect(container.textContent).toBe(parts.join(''));
    expect([...container.querySelectorAll('.whole-term')].map((term) => term.textContent)).toEqual(
      parts.filter((part) => part !== ' '),
    );
  });
});
