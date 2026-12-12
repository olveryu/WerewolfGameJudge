/**
 * Disclosure is the one fold: a native details/summary whose label row reads by variant — the
 * ruled gist, the panel's 展开/收起 with the folded text's tail while closed, the link's turning chevron, the header's composed
 * head given the open state, a native exclusive group — and whose open state follows the element,
 * or the call site when it keeps the state.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import { Disclosure, type DisclosureProps } from '../Disclosure';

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

  it('panel: opens as told, reads 收起/展开 and keeps the tail only while closed', () => {
    render(
      <Disclosure variant="panel" label="上一段" defaultOpen tail="很久很久以前" tone="neutral">
        <p>很久很久以前</p>
      </Disclosure>,
    );
    const fold = details('上一段');
    expect(fold.open).toBe(true);
    expect(fold.querySelector('.disclosure-state')).toHaveTextContent('收起');
    expect(fold.querySelector('.disclosure-tail')).toBeNull();

    toggle('上一段');

    expect(fold.open).toBe(false);
    expect(fold.querySelector('.disclosure-state')).toHaveTextContent('展开');
    expect(fold.querySelector('.disclosure-tail')).toHaveTextContent('很久很久以前');
  });

  it('panel: starts closed without a tail row when told so', () => {
    render(
      <Disclosure variant="panel" label="参考" defaultOpen={false} tail={null} tone="neutral">
        <p>线索表</p>
      </Disclosure>,
    );
    const fold = details('参考');
    expect(fold.open).toBe(false);
    expect(fold.querySelector('.disclosure-state')).toHaveTextContent('展开');
    expect(fold.querySelector('.disclosure-tail')).toBeNull();
  });

  it('panel: carries its tone, so a team card names its fold in the team ink', () => {
    render(
      <Disclosure variant="panel" label="上一段" defaultOpen={false} tail={null} tone="teamB">
        <p>第 1 段</p>
      </Disclosure>,
    );
    expect(details('上一段')).toHaveAttribute('data-tone', 'teamB');
  });

  it('link: label then a turning chevron, no state word, in its tone', () => {
    render(
      <Disclosure variant="link" label="看每条线索对错" defaultOpen={false} tone="teamB">
        <p>第 1 条</p>
      </Disclosure>,
    );
    const fold = details('看每条线索对错');
    expect(fold.open).toBe(false);
    expect(fold).toHaveAttribute('data-variant', 'link');
    expect(fold).toHaveAttribute('data-tone', 'teamB');
    expect(fold.querySelector('.disclosure-state')).toBeNull();
    const marker = fold.querySelector('.disclosure-marker');
    expect(marker).not.toBeNull();
    // The chevron follows the label.
    expect(fold.querySelector('.disclosure-label')?.nextElementSibling).toBe(marker);

    toggle('看每条线索对错');

    expect(fold.open).toBe(true);
    expect(fold.querySelector('.disclosure-state')).toBeNull();
  });

  it('header: renders the head for the open state, names its group and its test id', () => {
    render(
      <Disclosure
        variant="header"
        header={(isOpen) => (isOpen ? '预女猎白' : '预女猎白 · 12人')}
        defaultOpen={false}
        name="boards"
        testId="board-head"
      >
        <p>角色表</p>
      </Disclosure>,
    );
    const fold = details('预女猎白 · 12人');
    expect(fold.open).toBe(false);
    expect(fold).toHaveAttribute('name', 'boards');
    expect(screen.getByTestId('board-head').parentElement).toBe(fold);
    expect(fold.querySelector('.disclosure-marker')).not.toBeNull();

    toggle('预女猎白 · 12人');

    expect(fold.open).toBe(true);
    expect(screen.getByText('预女猎白')).toBeInTheDocument();
  });

  it('header: an independent fold has no group and the shared summary test id', () => {
    render(
      <Disclosure variant="header" header={() => '好人'} defaultOpen name={null} testId={null}>
        <p>筛选</p>
      </Disclosure>,
    );
    const fold = details('好人');
    expect(fold.open).toBe(true);
    expect(fold).not.toHaveAttribute('name');
    expect(fold.querySelector('summary')).toHaveAttribute('data-testid', 'disclosure-summary');
  });

  it('header: a kept open state follows the call site and reports only the reader', () => {
    const onOpenChange = vi.fn();
    const fold = (open: boolean) => (
      <Disclosure
        variant="header"
        header={(isOpen) => (isOpen ? '狼人 · 开' : '狼人')}
        open={open}
        onOpenChange={onOpenChange}
        name={null}
        testId={null}
      >
        <p>筛选</p>
      </Disclosure>
    );
    const { rerender } = render(fold(true));
    expect(details('狼人 · 开').open).toBe(true);

    // The call site closes it: the toggle that follows is not reported back.
    rerender(fold(false));
    const closed = details('狼人');
    expect(closed.open).toBe(false);
    fireEvent(closed, new Event('toggle'));
    expect(onOpenChange).not.toHaveBeenCalled();

    // The reader opens it: reported, and the head waits for the call site's state.
    toggle('狼人');
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('header: the fold or the call site keeps the open state, never both', () => {
    const accepts = (props: DisclosureProps) => props;
    const head = { variant: 'header', header: () => '狼人', name: null, testId: null } as const;
    const both = {
      ...head,
      defaultOpen: false,
      open: false,
      onOpenChange: vi.fn(),
      children: null,
    };
    const openOnly = { ...head, open: false, children: null };
    // @ts-expect-error -- defaultOpen with open/onOpenChange: the two ways exclude each other.
    expect(accepts(both)).toBe(both);
    // @ts-expect-error -- open without onOpenChange: a kept state the reader could not change.
    expect(accepts(openOnly)).toBe(openOnly);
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
    expect(fold.querySelector('.disclosure-state')).toBeNull();
    expect(fold.querySelector('.disclosure-marker')).toBeNull();
  });
});
