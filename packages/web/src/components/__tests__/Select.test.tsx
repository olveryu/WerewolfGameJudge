/**
 * The shared drop-down (docs/DESIGN.md「Choosing among values」): a trigger over a pick sheet whose
 * listbox picks one value and closes. Layout (centring, widths) is asserted by the screenshot gate.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { createRef, type ReactNode } from 'react';

import { OptionList } from '../OptionList';
import { OptionRow } from '../OptionRow';
import { Select, type SelectOption } from '../Select';
import { sheetScrollerOf } from '../sheetScroll';

const { selectError, assetWarn } = vi.hoisted(() => ({
  selectError: vi.fn(),
  assetWarn: vi.fn(),
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  const scoped = (overrides: object) => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    ...overrides,
  });
  return {
    ...actual,
    log: { ...actual.log, extend: () => scoped({ error: selectError }) },
    assetLog: { ...actual.assetLog, warn: assetWarn, extend: () => scoped({ warn: assetWarn }) },
  };
});

const OPTIONS: readonly SelectOption<string>[] = [
  { value: 'all', label: '全部' },
  { value: 'mythic', label: '神话' },
  { value: 'legend', label: '传说' },
  { value: 'epic', label: '史诗' },
];

function Icon() {
  return <svg data-testid="media-icon" />;
}

function setup() {
  // A modal sheet sets `pointer-events: none` on the page behind it.
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

type SelectProps = Parameters<typeof Select<string>>[0];

/** Overrides of the test field's props; a placeholder comes with the value it may leave empty. */
type SelectOverrides = Partial<Omit<SelectProps, 'value' | 'placeholder'>> &
  (
    | { readonly value?: string; readonly placeholder?: never }
    | { readonly value: string | null; readonly placeholder: string }
  );

function renderSelect(
  props: SelectOverrides = {},
  wrap: (field: ReactNode) => ReactNode = (field) => field,
) {
  const onChange = vi.fn();
  const field = (
    <Select
      id="rarity"
      labelId="rarity-label"
      name="rarity"
      title="选择稀有度"
      options={OPTIONS}
      value="mythic"
      onChange={onChange}
      {...props}
    />
  );
  render(
    <>
      <span id="rarity-label">稀有度</span>
      {wrap(field)}
    </>,
  );
  return { onChange, trigger: screen.getByRole('button', { name: /^稀有度/ }) };
}

async function openList(trigger: HTMLElement) {
  fireEvent.click(trigger);
  const list = await screen.findByRole('listbox', { name: '选择稀有度' });
  await waitFor(() => expect(list).toHaveFocus());
  return list;
}

async function expectClosed(trigger: HTMLElement) {
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
}

/** Errors a render, an event or the work after it raises: React reports them to `window`. */
async function collectErrors(run: () => unknown): Promise<unknown[]> {
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener('error', onError);
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    run();
    await waitFor(() => expect(errors).not.toEqual([]));
  } catch (error) {
    errors.push(error);
  } finally {
    window.removeEventListener('error', onError);
    quiet.mockRestore();
  }
  return errors;
}

beforeEach(() => {
  // jsdom lays nothing out; zag only moves focus to an element with a box.
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
});

afterEach(() => {
  vi.restoreAllMocks();
  selectError.mockClear();
  assetWarn.mockClear();
});

describe('Select', () => {
  it('opens on the picked row: focus in the listbox, the row selected and announced', async () => {
    const { trigger } = renderSelect();
    expect(trigger).toHaveAccessibleName('稀有度 神话');
    const list = await openList(trigger);
    const picked = screen.getByRole('option', { name: '神话' });
    expect(picked).toHaveAttribute('aria-selected', 'true');
    expect(list).toHaveAttribute('aria-activedescendant', picked.id);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('picks another row: closes, reports it and returns focus to the trigger', async () => {
    const { trigger, onChange } = renderSelect();
    await openList(trigger);
    fireEvent.click(screen.getByRole('option', { name: '传说' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('legend'));
    expect(onChange).toHaveBeenCalledOnce();
    await expectClosed(trigger);
  });

  it('keeps the value when the picked row is pressed: closes without a change', async () => {
    const { trigger, onChange } = renderSelect();
    await openList(trigger);
    fireEvent.click(screen.getByRole('option', { name: '神话' }));
    await expectClosed(trigger);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['with a value', 'mythic'],
    ['on its placeholder', null],
  ] as const)('closes on Escape %s without a change', async (_state, value) => {
    const user = setup();
    const { trigger, onChange } = renderSelect({ value, placeholder: '请选择' });
    await openList(trigger);
    await user.keyboard('{Escape}');
    await expectClosed(trigger);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows its placeholder with no row selected, the first row highlighted on opening', async () => {
    const { trigger } = renderSelect({ value: null, placeholder: '请选择' });
    expect(trigger).toHaveTextContent('请选择');
    const list = await openList(trigger);
    expect(screen.queryByRole('option', { selected: true })).toBeNull();
    const first = screen.getByRole('option', { name: '全部' });
    await waitFor(() => expect(list).toHaveAttribute('aria-activedescendant', first.id));
  });

  it('moves the highlight with the arrow keys and picks with Enter', async () => {
    const user = setup();
    const { trigger, onChange } = renderSelect();
    await openList(trigger);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('option', { name: '史诗' })).toHaveAttribute('data-highlighted');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('epic'));
    await expectClosed(trigger);
  });

  it('fails fast on render with no option', async () => {
    expect(
      await collectErrors(() => renderSelect({ options: [], value: null, placeholder: '请选择' })),
    ).toContainEqual(new Error('[FAIL-FAST] Select「rarity」offers no option'));
  });

  it('fails fast on opening with an empty value', async () => {
    // The list mounts with the sheet, on opening.
    const { trigger } = renderSelect({
      options: [{ value: '', label: '空' }],
      value: null,
      placeholder: '请选择',
    });
    expect(await collectErrors(() => fireEvent.click(trigger))).toContainEqual(
      new Error('[FAIL-FAST] Select「rarity」option value must not be empty'),
    );
  });

  it('fails fast on a value it does not offer', async () => {
    expect(await collectErrors(() => renderSelect({ value: 'zzz' }))).toContainEqual(
      new Error('[FAIL-FAST] Select「rarity」offers no option zzz'),
    );
  });

  it('fails fast and logs when its list opens without the picked row', async () => {
    // zag would also highlight the missing value and look for its row a frame later.
    vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(0);
    const errors = await collectErrors(() =>
      render(
        <OptionList
          look="grouped"
          listRef={createRef<HTMLDivElement>()}
          label="选择稀有度"
          name="rarity"
          options={OPTIONS}
          value="zzz"
          onPick={vi.fn()}
          onKeep={vi.fn()}
        />,
      ),
    );
    expect(errors).toContainEqual(
      new Error('[FAIL-FAST] Select「rarity」opened without its selected row zzz'),
    );
    expect(selectError).toHaveBeenCalledWith('Selected row missing on open', {
      field: 'rarity',
      value: 'zzz',
    });
  });

  it.each([
    ['disabled', (field: ReactNode) => field, { disabled: true }],
    [
      'frozen by its fieldset',
      (field: ReactNode) => (
        <fieldset disabled>
          <legend>稀有度</legend>
          {field}
        </fieldset>
      ),
      {},
    ],
  ] as const)('does not open when %s', async (_case, wrap, props) => {
    const user = setup();
    const { trigger } = renderSelect(props, wrap);
    expect(trigger).toBeDisabled();
    await user.click(trigger);
    // The press settled: the trigger still says it is closed and no list mounted.
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('scrolls the sheet body on opening, and only a row inside a sheet has one', async () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollTop', 'set');
    const { trigger } = renderSelect();
    await openList(trigger);
    const scroller = screen.getByRole('option', { name: '神话' }).closest('[data-sheet-scroller]');
    expect(scrolled.mock.contexts).toContain(scroller);
    scrolled.mockRestore();
    expect(() => sheetScrollerOf(trigger)).toThrow(
      '[FAIL-FAST] sheetScrollerOf: element is not inside a sheet body',
    );
  });

  it('draws a cover, its icon when the image fails or is missing, and nothing without media', async () => {
    const { trigger } = renderSelect({
      options: [
        { value: 'art', label: '有图', media: { src: '/cover.webp', Icon, fill: 'red' } },
        { value: 'icon', label: '无图', media: { Icon, fill: 'blue' } },
        { value: 'plain', label: '纯文字' },
      ],
      value: 'art',
    });
    await openList(trigger);
    const art = screen.getByRole('option', { name: '有图' });
    const image = art.querySelector('img');
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('src', '/cover.webp');
    if (image === null) throw new Error('Expected the cover image');
    fireEvent.error(image);
    expect(assetWarn).toHaveBeenCalledWith('Game cover failed to load; showing its icon', {
      url: '/cover.webp',
    });
    expect(art.querySelector('img')).toBeNull();
    expect(art.querySelector('[data-testid="media-icon"]')).not.toBeNull();
    const icon = screen.getByRole('option', { name: '无图' });
    expect(icon.querySelector('img')).toBeNull();
    expect(icon.querySelector('[data-testid="media-icon"]')).not.toBeNull();
    // A row without media has the plain choice row's content: label, then check.
    const plain = screen.getByRole('option', { name: '纯文字' });
    render(<OptionRow label="纯文字" selected={false} onPress={vi.fn()} />);
    const choice = screen.getByRole('button', { name: '纯文字' });
    expect(plain.innerHTML).toBe(choice.innerHTML);
  });
});
