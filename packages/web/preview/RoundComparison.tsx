import { useLayoutEffect, useRef, useState } from 'react';

import { Select } from '@/components/Select';
import type { ShareImage } from '@/features/room/services/shareImage';

import { GalleryExports } from './Gallery';
import { getPreviewGame, roomScenes } from './previewGames';
import { PreviewKey, usePreviewRoom } from './Workbench';

type Output = string | readonly ShareImage[];
declare global {
  interface Window {
    showReviewOutput?: (source: Window, output: Output) => void;
  }
}

/** Only the current reading frame may supply its viewer's export. */
export function publishReviewOutput(output: Output) {
  window.parent.showReviewOutput?.(window, output);
}

function RoundPanels({ query }: { query: URLSearchParams }) {
  const reading = useRef<HTMLIFrameElement>(null);
  const [output, setOutput] = useState<Output>('正在打开复盘…');
  useLayoutEffect(() => {
    window.showReviewOutput = (source, value) => {
      if (reading.current?.contentWindow === source) setOutput(value);
    };
    return () => {
      delete window.showReviewOutput;
    };
  }, []);
  const room = new URLSearchParams(query);
  room.delete('surface');
  return (
    <main className="round-comparison">
      <section>
        <strong>局内</strong>
        <iframe title="局内" src={`?${room}`} />
      </section>
      <section>
        <strong>复盘</strong>
        <iframe title="复盘" ref={reading} src={`?${query}&mirror=1`} />
      </section>
      <section>
        <strong>整局分享 · PNG{typeof output !== 'string' && ` · ${output.length} 张`}</strong>
        <div className="round-exports">
          <GalleryExports output={output} />
        </div>
      </section>
    </main>
  );
}

/** Two production clients share one authority; switching viewer discards both documents. */
export function RoundComparison({ parameters }: { parameters: URLSearchParams }) {
  const [reviews] = useState(() => roomScenes().filter((scene) => scene.scene === 'review'));
  const group = parameters.get('compare') || reviews[0]?.group;
  const scene = reviews.find((item) => item.group === group);
  if (!scene) throw new Error(`没有复盘场景：${group}`);
  const query = new URL(scene.link, location.href).searchParams;
  const game = getPreviewGame(scene.group);
  const phase = query.get('phase');
  const initial = query.get('viewer');
  if (!phase || !initial) throw new Error(`复盘场景缺少阶段或视角：${group}`);
  const viewers = game.viewers(phase);
  const [selected, setViewer] = useState(parameters.get('viewer'));
  const viewer = selected ?? initial;
  if (!viewers.some((item) => item.id === viewer)) throw new Error(`视角不可用：${viewer}`);
  const { revision } = usePreviewRoom();
  query.set('viewer', viewer);
  // Night setup is a real host action. Never repeat it when inspecting another seat.
  if (query.get('surface') === 'night-review' && selected !== null) query.delete('surface');
  return (
    <div className="preview-shell">
      <header className="preview-controls">
        <PreviewKey onClick={() => location.assign(location.pathname)}>返回画廊</PreviewKey>
        <strong>同局对照</strong>
        <label htmlFor="compare-game">
          <span id="compare-game-label">游戏</span>
          <Select
            id="compare-game"
            name="compare-game"
            labelId="compare-game-label"
            title="选择游戏"
            options={reviews.map((item) => ({
              value: item.group,
              label: getPreviewGame(item.group).label,
            }))}
            value={game.id}
            onChange={(value) => location.assign(`?compare=${encodeURIComponent(value)}`)}
          />
        </label>
        <label htmlFor="compare-viewer">
          <span id="compare-viewer-label">视角</span>
          <Select
            id="compare-viewer"
            name="compare-viewer"
            labelId="compare-viewer-label"
            title="选择视角"
            options={viewers.map((item) => ({ value: item.id, label: item.label }))}
            value={viewer}
            onChange={setViewer}
          />
        </label>
        <span>390 × 844 · 版本 {revision}</span>
        <PreviewKey onClick={() => location.reload()}>重置</PreviewKey>
      </header>
      <RoundPanels key={viewer} query={query} />
    </div>
  );
}
