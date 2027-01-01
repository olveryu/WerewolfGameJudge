import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { z } from 'zod';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { TextField } from '@/components/TextField';
import type { ShareImage } from '@/features/room/services/shareImage';
import { TESTIDS } from '@/testids';

import { galleryView, type Scene } from './galleryScenes';
import { getPreviewGame, previewGames } from './previewGames';
import { PreviewKey } from './Workbench';

// A CSS-only rebuild can change the linked styles without changing the entry script.
const buildVersion = encodeURIComponent(
  [import.meta.url, ...Array.from(document.styleSheets, (sheet) => sheet.href)].join(','),
);

/** Display a full-resolution PNG without routing it through the JPEG thumbnail queue. */
export function GalleryPng({
  src,
  alt,
  onError,
}: {
  src: string;
  alt: string;
  onError?: () => void;
}) {
  return <img src={src} alt={alt} crossOrigin="anonymous" onError={onError} />;
}

/** Full-resolution local PNGs in the same order as the platform hand-off. */
export function GalleryExports({ output }: { output: string | readonly ShareImage[] }) {
  if (typeof output === 'string') return <p role="status">{output}</p>;
  return output.map(({ base64, filename }, index) => {
    const src = `data:image/png;base64,${base64}`;
    return (
      <a key={filename} href={src} download={filename}>
        <GalleryPng src={src} alt={`整局分享 ${index + 1}/${output.length}`} />
        {index + 1} / {output.length} · 下载原图
      </a>
    );
  });
}

function Thumbnail({ scene, eager }: { scene: Scene; eager: boolean }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const image = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const node = image.current;
    if (!node) return;
    node.src = `${scene.thumbnail}?v=${buildVersion}`;
    // Detached images otherwise keep scarce HTTP connections while the editor loads.
    return () => node.removeAttribute('src');
  }, [scene.thumbnail]);
  return (
    <span
      className="gallery-thumbnail"
      data-testid={TESTIDS.playgroundShot(scene.group, scene.scene)}
      data-state={state}
    >
      {state === 'loading' && <span>正在加载预览…</span>}
      {state === 'failed' ? (
        <span role="alert">截图失败，请使用交互调试</span>
      ) : (
        <img
          ref={image}
          alt=""
          crossOrigin="anonymous"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          width="390"
          height="844"
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
        />
      )}
    </span>
  );
}

export interface GalleryPosition {
  group: string;
  search: string;
  scroll: number;
  selected?: string;
  tab?: string;
  size?: number;
}

const collections = z.object({ saved: z.array(z.string()), recent: z.array(z.string()) });
const shortcuts = [
  ['compare', '按场景对比'],
  ['recent', '最近浏览'],
  ['saved', '我的收藏'],
] as const;

function GalleryNav({ active, select }: { active: string; select: (id: string) => void }) {
  const sidebar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    sidebar.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  const item = (id: string, label: string) => (
    <PreviewKey
      key={id}
      fullWidth
      aria-current={active === id || undefined}
      onClick={() => select(id)}
    >
      {label}
    </PreviewKey>
  );
  return (
    <nav className="preview-scenes gallery-nav" aria-label="界面分组" ref={sidebar}>
      {shortcuts.map(([id, label]) => item(id, label))}
      <small>游戏</small>
      {previewGames.filter((game) => !game.product).map((game) => item(game.id, game.label))}
      <small>设计资源</small>
      {previewGames.filter((game) => game.product).map((game) => item(game.id, game.label))}
    </nav>
  );
}

function Lightbox({
  items,
  index,
  move,
  back,
  debug,
  saved,
  toggle,
}: {
  items: Scene[];
  index: number;
  move: (index: number) => void;
  back: () => void;
  debug: (scene: Scene) => void;
  saved: boolean;
  toggle: () => void;
}) {
  const current = items[index];
  const keys = useKeyGroup('场景链接');
  const [message, setMessage] = useState('');
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => close.current?.focus(), []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === 'Escape') back();
      if (event.key === 'ArrowLeft' && index > 0) move(index - 1);
      if (event.key === 'ArrowRight' && index < items.length - 1) move(index + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index, items.length, move, back]);
  if (!current) throw new Error('预览场景不存在');
  async function copy(scene: Scene) {
    const url = new URL(scene.link, location.href);
    url.searchParams.delete('embedded');
    try {
      await navigator.clipboard.writeText(url.href);
      setMessage('已复制场景链接');
    } catch (error) {
      setMessage(`复制失败：${String(error)}`);
    }
  }
  return (
    <>
      <header className="preview-controls">
        <PreviewKey ref={close} onClick={back}>
          ‹ 返回
        </PreviewKey>
        <strong>
          {getPreviewGame(current.group).label} · {current.label}
        </strong>
        <span className="gallery-spacer" role="status">
          {message}
        </span>
        <PreviewKey aria-pressed={saved} onClick={toggle}>
          {saved ? '★ 已收藏' : '☆ 收藏'}
        </PreviewKey>
        <KeyGroupProvider group={keys}>
          <PreviewKey submit={{ key: 'copy', label: '复制链接', action: () => copy(current) }}>
            复制链接
          </PreviewKey>
        </KeyGroupProvider>
        <PreviewKey data-testid={TESTIDS.playgroundDebug} onClick={() => debug(current)}>
          <strong>▶ 交互调试</strong>
        </PreviewKey>
      </header>
      <main className="gallery-focus" data-testid={TESTIDS.playgroundFocus}>
        <Thumbnail key={current.link} scene={current} eager />
      </main>
      <footer className="gallery-pager">
        <PreviewKey disabled={!index} onClick={() => move(index - 1)}>
          ← 上一张
        </PreviewKey>
        {index + 1} / {items.length}
        <PreviewKey disabled={index === items.length - 1} onClick={() => move(index + 1)}>
          下一张 →
        </PreviewKey>
      </footer>
    </>
  );
}

/** Browse the registered fixtures without joining the interactive workbench session. */
export function Gallery({
  scenes,
  position,
  open,
}: {
  scenes: readonly Scene[];
  position: GalleryPosition;
  open: (scene: Scene, position: GalleryPosition) => void;
}) {
  const [view, setView] = useState(position);
  const { group, search, tab = '' } = view;
  const [library, setLibrary] = useState(() => {
    const state = z.object({ playground: collections.optional() }).parse(history.state ?? {});
    return state.playground ?? { saved: [], recent: [] };
  });
  const [focus, setFocus] = useState<{ items: Scene[]; index: number } | null>(null);
  const grid = useRef<HTMLElement>(null);
  const result = galleryView(scenes, group, tab, search, library.saved, library.recent);
  const current = focus?.items[focus.index];
  function store(next: z.infer<typeof collections>) {
    history.replaceState({ ...history.state, playground: next }, '');
    setLibrary(next);
  }
  function visit(scene: Scene) {
    const next = {
      ...view,
      scroll: grid.current?.scrollTop ?? view.scroll,
      selected: scene.link,
    };
    store({
      ...library,
      recent: [scene.thumbnail, ...library.recent.filter((key) => key !== scene.thumbnail)].slice(
        0,
        30,
      ),
    });
    if (focus) open(scene, next);
    else {
      const items = [...result.rows.values()].flat();
      setView(next);
      setFocus({ items, index: items.indexOf(scene) });
    }
  }
  if (focus && current) {
    const saved = library.saved.includes(current.thumbnail);
    return (
      <Lightbox
        key={current.link}
        {...focus}
        saved={saved}
        toggle={() =>
          store({
            ...library,
            saved: saved
              ? library.saved.filter((key) => key !== current.thumbnail)
              : [current.thumbnail, ...library.saved],
          })
        }
        move={(index) => setFocus({ ...focus, index })}
        back={() => setFocus(null)}
        debug={visit}
      />
    );
  }
  return (
    <GalleryResults
      view={view}
      grid={grid}
      result={result}
      visit={visit}
      navigate={(next) => setView({ ...view, scroll: 0, selected: undefined, ...next })}
    />
  );
}

function GalleryResults({
  view,
  grid,
  result,
  visit,
  navigate,
}: {
  view: GalleryPosition;
  grid: React.RefObject<HTMLElement | null>;
  result: ReturnType<typeof galleryView>;
  visit: (scene: Scene) => void;
  navigate: (next: Partial<GalleryPosition>) => void;
}) {
  const { group, search, tab = '', size = 1 } = view;
  const { title, tabs, rows } = result;
  const items = [...rows.values()].flat();
  const mixed = Boolean(search.trim()) || shortcuts.some(([id]) => id === group);
  const input = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    grid.current?.scrollTo(0, view.scroll);
    selected.current?.focus({ preventScroll: true });
  }, [view, grid]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (input.current && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current.focus();
        input.current.select();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <header className="preview-controls gallery-header">
        <strong>Playground</strong>
        {import.meta.env.LOCAL_REVIEW && (
          <PreviewKey onClick={() => location.assign('?review')}>CI 视觉审核</PreviewKey>
        )}
        <PreviewKey onClick={() => location.assign('?compare')}>同局对照</PreviewKey>
        <div className="gallery-search">
          <TextField
            ref={input}
            type="search"
            aria-label="搜索场景"
            placeholder="搜索游戏、角色或场景"
            value={search}
            onChange={(event) => navigate({ search: event.currentTarget.value })}
          />
        </div>
        <div className="gallery-size">
          <PreviewKey
            aria-label="缩小缩略图"
            disabled={!size}
            onClick={() => navigate({ size: size - 1, scroll: grid.current?.scrollTop ?? 0 })}
          >
            −
          </PreviewKey>
          <span>缩略图</span>
          <PreviewKey
            aria-label="放大缩略图"
            disabled={size === 2}
            onClick={() => navigate({ size: size + 1, scroll: grid.current?.scrollTop ?? 0 })}
          >
            ＋
          </PreviewKey>
        </div>
      </header>
      <div className="preview-workspace">
        <GalleryNav
          active={search.trim() ? '' : group}
          select={(id) => navigate({ group: id, tab: '', search: '' })}
        />
        <main ref={grid} className="gallery-scroll" data-size={size}>
          <h1>
            {title} <small>{items.length} 个场景</small>
          </h1>
          {tabs.length > 0 && (
            <div className="gallery-tabs">
              {tabs.map((name) => (
                <PreviewKey
                  key={name}
                  aria-current={name === (tab || tabs[0]) || undefined}
                  onClick={() => navigate({ tab: name })}
                >
                  {name}
                </PreviewKey>
              ))}
            </div>
          )}
          {[...rows].map(([heading, entries]) => (
            <section key={heading}>
              {heading && <PlacedHeading>{heading}</PlacedHeading>}
              <div className="gallery-grid">
                {entries.map((scene, index) => {
                  const gameName = getPreviewGame(scene.group).label;
                  const label =
                    group === 'compare' && !search.trim()
                      ? gameName
                      : mixed
                        ? `${gameName} · ${scene.label}`
                        : scene.label;
                  return (
                    <Pressable
                      key={scene.link}
                      fullWidth
                      ref={view.selected === scene.link ? selected : undefined}
                      data-testid={TESTIDS.playgroundTile(scene.group, scene.scene)}
                      aria-label={`放大 ${label}`}
                      onClick={() => visit(scene)}
                    >
                      <span className="gallery-card">
                        <Thumbnail scene={scene} eager={index < 6 && entries[0] === items[0]} />
                        <span>{label}</span>
                      </span>
                    </Pressable>
                  );
                })}
              </div>
            </section>
          ))}
          {!items.length && (
            <p>
              {search.trim()
                ? '没有匹配的场景，请换个关键词。'
                : group === 'saved'
                  ? '放大任意场景，点击「收藏」即可加入这里。'
                  : '浏览过的场景会显示在这里。'}
            </p>
          )}
        </main>
      </div>
    </>
  );
}
