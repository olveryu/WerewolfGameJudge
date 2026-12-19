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

it('keeps the height while a focused text field raises the keyboard', () => {
  const field = document.createElement('input');
  document.body.append(field);
  const { result } = renderHook(() => useScreenBounds());
  act(() => field.focus());

  resizeTo(806, 300);
  expect(result.current.height).toBe(580);
});

it('takes a shorter window while a checkbox, which raises no keyboard, is focused', () => {
  const box = document.createElement('input');
  box.type = 'checkbox';
  document.body.append(box);
  const { result } = renderHook(() => useScreenBounds());
  act(() => box.focus());

  resizeTo(806, 540);
  expect(result.current.height).toBe(540);
});
