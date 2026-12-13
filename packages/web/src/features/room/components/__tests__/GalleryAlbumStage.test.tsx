/**
 * The shared gallery album shell renders the heading, the entries through the caller's
 * renderEntry and the controls dock, and tail-follows in bottom mode.
 */

import { fireEvent, render, screen } from '@testing-library/react';

import { GalleryAlbumStage } from '../GalleryAlbumStage';

const entries = [
  { id: 'a', label: 'first entry' },
  { id: 'b', label: 'second entry' },
  { id: 'c', label: 'third entry' },
  { id: 'd', label: 'fourth entry' },
];

const shell = (follow: 'top' | 'bottom' | 'none', list = entries) => (
  <GalleryAlbumStage
    entries={list}
    renderEntry={(entry) => <p>{entry.label}</p>}
    heading={<p>album heading</p>}
    follow={follow}
    controls={<p>album controls</p>}
    testId="gallery-shell"
    listTestId="gallery-shell-list"
  />
);

describe('GalleryAlbumStage', () => {
  it.each(['bottom', 'none'] as const)(
    'renders the heading, entries and controls in %s mode',
    (follow) => {
      render(shell(follow));
      expect(screen.getByTestId('gallery-shell')).toBeInTheDocument();
      expect(screen.getByTestId('gallery-shell-list')).toBeInTheDocument();
      expect(screen.getByText('album heading')).toBeInTheDocument();
      expect(screen.getByText('first entry')).toBeInTheDocument();
      expect(screen.getByText('second entry')).toBeInTheDocument();
      expect(screen.getByText('album controls')).toBeInTheDocument();
    },
  );
});

describe('GalleryAlbumStage follow behaviour', () => {
  afterEach(() => vi.restoreAllMocks());
  const setGeometry = (list: HTMLElement, scrollHeight: number, clientHeight: number) => {
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: clientHeight });
  };

  it('bottom: scrolls to the end for new entries, stops when the player scrolls up', () => {
    const view = render(shell('bottom', [entries[0]!]));
    const list = screen.getByTestId('gallery-shell-list');
    setGeometry(list, 1000, 600);
    view.rerender(shell('bottom', [entries[0]!, entries[1]!]));
    expect(list.scrollTop).toBe(1000);

    // Scroll up: 1000 - (0 + 600) = 400 from the bottom, follow stops.
    list.scrollTop = 0;
    fireEvent.scroll(list);
    view.rerender(shell('bottom', [entries[0]!, entries[1]!, entries[2]!]));
    expect(list.scrollTop).toBe(0);

    // Back at the bottom: 1000 - (400 + 600) = 0, follow resumes.
    list.scrollTop = 400;
    fireEvent.scroll(list);
    setGeometry(list, 1200, 600);
    view.rerender(shell('bottom', entries));
    expect(list.scrollTop).toBe(1200);
  });

  it('top: sizes the spacer from the content end even when the content is shorter than the list', () => {
    const view = render(shell('top', [entries[0]!]));
    const list = screen.getByTestId('gallery-shell-list');
    // Short content: scrollHeight reads the list's own height, not the content's end.
    setGeometry(list, 600, 600);
    list.style.paddingBottom = '16px';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this === list) return new DOMRect(0, 0, 100, 600);
      if (this.classList.contains('gallery-album-spacer')) return new DOMRect(0, 350, 100, 0);
      return new DOMRect(0, this.textContent === 'second entry' ? 150 : 0, 100, 100);
    });
    view.rerender(shell('top', [entries[0]!, entries[1]!]));
    const spacer = list.querySelector<HTMLElement>('.gallery-album-spacer');
    // 150 (latest offset) + 600 (list height) - (350 + 16) (content end) = 384.
    expect(spacer?.style.height).toBe('384px');
    expect(list.scrollTop).toBe(150);
  });

  it('none: never auto-scrolls', () => {
    const view = render(shell('none', [entries[0]!]));
    const list = screen.getByTestId('gallery-shell-list');
    setGeometry(list, 1000, 600);
    view.rerender(shell('none', entries));
    expect(list.scrollTop).toBe(0);
  });

  it('bottom: shows the start of a tall reserved paragraph rather than its unrevealed tail', () => {
    const view = render(shell('bottom', [entries[0]!]));
    const list = screen.getByTestId('gallery-shell-list');
    setGeometry(list, 1000, 600);
    let latestOffset = 200;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, this === list ? 0 : latestOffset - list.scrollTop, 100, 800);
    });
    view.rerender(shell('bottom', [entries[0]!, entries[1]!]));
    expect(list.scrollTop).toBe(200);
    fireEvent.scroll(list);
    latestOffset = 400;
    view.rerender(shell('bottom', [entries[0]!, entries[1]!, entries[2]!]));
    expect(list.scrollTop).toBe(400);
    list.scrollTop = 0;
    fireEvent.scroll(list);
    view.rerender(shell('bottom', entries));
    expect(list.scrollTop).toBe(0);
  });
});
