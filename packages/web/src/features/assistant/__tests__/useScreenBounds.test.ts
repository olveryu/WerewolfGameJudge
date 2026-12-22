import { act, renderHook } from '@testing-library/react';

import { useScreenBounds } from '../hooks/useScreenBounds';

function resizeTo(width: number, height: number) {
  act(() => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    window.dispatchEvent(new Event('resize'));
  });
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 806);
  vi.stubGlobal('innerHeight', 580);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('takes a shorter window of the same width when no text field is focused', () => {
  const { result } = renderHook(() => useScreenBounds());
  expect(result.current.height).toBe(580);

  resizeTo(806, 540);
  expect(result.current.height).toBe(540);
});

it.each(['text', 'search', 'email', 'tel', 'url', 'number', 'password'])(
  'keeps the height while a focused %s field raises the keyboard',
  (type) => {
    const field = document.createElement('input');
    field.type = type;
    document.body.append(field);
    const { result } = renderHook(() => useScreenBounds());
    act(() => field.focus());

    resizeTo(806, 300);
    expect(result.current.height).toBe(580);
  },
);

it('keeps the height while a focused input without a type, a text field, raises the keyboard', () => {
  const field = document.createElement('input');
  document.body.append(field);
  const { result } = renderHook(() => useScreenBounds());
  act(() => field.focus());

  resizeTo(806, 300);
  expect(result.current.height).toBe(580);
});

it('keeps the height while a focused text area raises the keyboard', () => {
  const area = document.createElement('textarea');
  document.body.append(area);
  const { result } = renderHook(() => useScreenBounds());
  act(() => area.focus());

  resizeTo(806, 300);
  expect(result.current.height).toBe(580);
});

it.each(['checkbox', 'radio', 'range', 'button', 'color', 'file'])(
  'takes a shorter window while a %s input, which raises no keyboard, is focused',
  (type) => {
    const control = document.createElement('input');
    control.type = type;
    document.body.append(control);
    const { result } = renderHook(() => useScreenBounds());
    act(() => control.focus());

    resizeTo(806, 540);
    expect(result.current.height).toBe(540);
  },
);
