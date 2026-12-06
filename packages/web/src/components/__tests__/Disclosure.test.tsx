/**
 * Disclosure is the one fold: a native details/summary whose label row reads by variant — the
 * ruled gist, the row's ＋/－, the toggle's 展开/收起 with the folded text's tail while closed — and
 * whose open state follows the element.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import { Disclosure } from '../Disclosure';

function details(label: string): HTMLDetailsElement {
  const summary = screen.getByText(label).closest('summary');
  const element = summary?.parentElement;
  if (!(element instanceof HTMLDetailsElement)) throw new Error(`no fold labelled ${label}`);
  return element;
}

/** Opens or closes a fold the way the platform does: flip `open`, then fire `toggle`. */
function toggle(label: string) {
  const element = details(label);
  element.open = !element.open;
  fireEvent(element, new Event('toggle'));
}

describe('Disclosure', () => {
  it('ruled: shows the gist while closed and marks its tone', () => {
    render(
      <Disclosure variant="ruled" label="好人" gist="查验找狼" tone="good">
        <p>正文</p>
      </Disclosure>,
    );
    const fold = details('好人');
    expect(fold.open).toBe(false);
    expect(fold).toHaveAttribute('data-variant', 'ruled');
    expect(fold).toHaveAttribute('data-tone', 'good');
    expect(screen.getByText('查验找狼')).toBeInTheDocument();
  });

  it('row: ends in ＋ while closed and － while open', () => {
    render(
      <Disclosure variant="row" label="各身份胜率">
        <p>表格</p>
      </Disclosure>,
    );
    expect(details('各身份胜率').querySelector('.disclosure-end')).toHaveTextContent('+');
    toggle('各身份胜率');
    expect(details('各身份胜率').open).toBe(true);
    expect(details('各身份胜率').querySelector('.disclosure-end')).toHaveTextContent('−');
  });

  it('toggle: opens as told, reads 收起/展开 and keeps the tail only while closed', () => {
    render(
      <Disclosure variant="toggle" label="上一段" defaultOpen tail="很久很久以前">
        <p>很久很久以前</p>
      </Disclosure>,
    );
    const fold = details('上一段');
    expect(fold.open).toBe(true);
    expect(fold.querySelector('.disclosure-end')).toHaveTextContent('收起');
    expect(fold.querySelector('.disclosure-tail')).toBeNull();

    toggle('上一段');

    expect(fold.open).toBe(false);
    expect(fold.querySelector('.disclosure-end')).toHaveTextContent('展开');
    expect(fold.querySelector('.disclosure-tail')).toHaveTextContent('很久很久以前');
  });

  it('toggle: starts closed without a tail row when told so', () => {
    render(
      <Disclosure variant="toggle" label="参考" defaultOpen={false} tail={null}>
        <p>线索表</p>
      </Disclosure>,
    );
    const fold = details('参考');
    expect(fold.open).toBe(false);
    expect(fold.querySelector('.disclosure-end')).toHaveTextContent('展开');
    expect(fold.querySelector('.disclosure-tail')).toBeNull();
  });

  it('plain: the platform marker only, no row ending', () => {
    render(
      <Disclosure variant="plain" label="查看趋势数据">
        <p>数据</p>
      </Disclosure>,
    );
    const fold = details('查看趋势数据');
    expect(fold.open).toBe(false);
    expect(fold).toHaveAttribute('data-variant', 'plain');
    expect(fold.querySelector('.disclosure-end')).toBeNull();
    expect(fold.querySelector('.disclosure-marker')).toBeNull();
  });
});
