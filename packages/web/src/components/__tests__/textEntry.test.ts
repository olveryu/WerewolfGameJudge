import { isTextEntry } from '@/components/textEntry';

function element(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  const first = host.firstElementChild;
  if (first === null) throw new Error('[FAIL-FAST] no element');
  return first;
}

describe('isTextEntry', () => {
  it.each([
    '<textarea></textarea>',
    '<input>',
    '<input type="text">',
    '<input type="search">',
    '<input type="email">',
    '<input type="tel">',
    '<input type="url">',
    '<input type="number">',
    '<input type="password">',
  ])('%s raises the keyboard', (html) => {
    expect(isTextEntry(element(html))).toBe(true);
  });

  it.each([
    '<input type="checkbox">',
    '<input type="radio">',
    '<input type="range">',
    '<input type="color">',
    '<input type="file">',
    '<button></button>',
    '<div></div>',
  ])('%s raises none', (html) => {
    expect(isTextEntry(element(html))).toBe(false);
  });
});
