import './preview.css';

import { Suspense, useEffect, useState } from 'react';

import { Select } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { TESTIDS } from '@/testids';

import { Gallery, type GalleryPosition } from './Gallery';
import { galleryScenes, type Scene } from './galleryScenes';
import {
  defaultPreviewPopulation,
  getPreviewGame,
  type PreviewGame,
  previewGames,
  type PreviewPage,
  type PreviewPopulation,
} from './previewGames';
import { DisplayControls, PreviewKey, readDisplay, SceneList, Workbench } from './Workbench';

function firstOption(options: readonly { readonly id: string }[], label: string): string {
  const first = options[0];
  if (first === undefined) throw new Error(`Preview has no ${label}`);
  return first.id;
}

/** Keeps controls outside the frame so production modal dialogs cannot block them. */
export function PreviewApp() {
  const [scenes] = useState(galleryScenes);
  const [screen, setScreen] = useState(() =>
    new URLSearchParams(location.search).has('game')
      ? readPreviewScreenParameters(location.search)
      : null,
  );
  const [position, setPosition] = useState<GalleryPosition>({
    group: screen?.game.id ?? firstOption(previewGames, 'games'),
    search: '',
    scroll: 0,
  });
  return (
    <div className="preview-shell">
      {screen ? (
        <Editor
          scenes={scenes.filter((scene) => scene.group === screen.game.id)}
          initial={screen}
          back={() => {
            history.replaceState(history.state, '', location.pathname);
            setScreen(null);
          }}
        />
      ) : (
        <Gallery
          scenes={scenes}
          position={position}
          open={(scene, next) => {
            setPosition(next);
            setScreen(readPreviewScreenParameters(new URL(scene.link, location.href).search));
          }}
        />
      )}
    </div>
  );
}

function Editor({
  initial,
  scenes,
  back,
}: {
  initial: ReturnType<typeof readPreviewScreenParameters>;
  scenes: readonly Scene[];
  back: () => void;
}) {
  const game = initial.game;
  const [surface, setSurface] = useState(initial.surface);
  const [phase, setPhase] = useState(initial.phase);
  const [viewer, setViewer] = useState(initial.viewer);
  const [page, setPage] = useState<PreviewPage>(initial.page);
  const [population, setPopulation] = useState(initial.population);
  const [display] = useState(() => readDisplay(new URLSearchParams(location.search)));
  const [device, setDevice] = useState(display.device);
  const [scale, setScale] = useState(display.scale);
  const [fit, setFit] = useState(true);
  const [settings, setSettings] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reset, setReset] = useState(0);
  const parameters = new URLSearchParams({ embedded: '1', game: game.id, phase, viewer, page });
  if (surface) parameters.set('surface', surface);
  if (game.supportsPopulation) {
    parameters.set('otherPlayers', String(population.otherPlayers));
    parameters.set('seatedOthers', String(population.seatedOthers));
  }
  const source = parameters.toString();
  parameters.delete('embedded');
  parameters.set('seed', 'fixture');
  parameters.set('device', device);
  parameters.set('scale', scale);
  const link = parameters.toString();
  useEffect(() => {
    history.replaceState(history.state, '', `?${link}`);
  }, [link]);
  parameters.delete('viewer');
  parameters.delete('device');
  parameters.delete('scale');
  const changePage = (next: PreviewPage) => {
    setSurface(null);
    setPage(next);
  };
  const changeViewer = (id: string) => {
    setSurface(null);
    setViewer(id);
  };
  const changeScene = (id: string) => {
    const entry = scenes.find((scene) => scene.scene === id);
    if (!entry) throw new Error(`未注册场景：${id}`);
    const next = readPreviewScreenParameters(new URL(entry.link, location.href).search);
    setSurface(next.surface);
    setPage(next.page);
    setPhase(next.phase);
    if (
      next.surface ||
      next.phase.startsWith('night-') ||
      !game.viewers(next.phase).some((option) => option.id === viewer)
    )
      setViewer(next.viewer);
  };
  const current = surface
    ? scenes.find((scene) => scene.surface === surface && scene.phase === phase)?.scene
    : page === 'config'
      ? 'config'
      : phase;
  if (!current) throw new Error(`未注册的预览界面：${game.id}/${phase}/${surface}`);
  return (
    <>
      <nav className="preview-controls" aria-label="游戏预览控制">
        <PreviewKey onClick={back}>← 画廊</PreviewKey>
        {(settings || hidden) && (
          <PreviewKey onClick={() => setHidden(!hidden)}>
            {hidden ? '显示工具栏' : '隐藏工具栏'}
          </PreviewKey>
        )}
        {!hidden && (
          <>
            <strong>{game.label}</strong>
            {!game.product && (
              <>
                <PreviewKey aria-pressed={page === 'home'} onClick={() => changePage('home')}>
                  首页
                </PreviewKey>
                <PreviewKey aria-pressed={page === 'config'} onClick={() => changePage('config')}>
                  配置
                </PreviewKey>
                <PreviewKey
                  aria-pressed={page === 'room' && !surface}
                  onClick={() => changePage('room')}
                >
                  房间
                </PreviewKey>
              </>
            )}
            {!game.product && page === 'room' && surface !== 'guide' && (
              <label htmlFor="preview-viewer">
                <span id="preview-viewer-label">视角</span>
                <Select
                  id="preview-viewer"
                  data-testid={TESTIDS.playgroundViewer}
                  labelId="preview-viewer-label"
                  name="preview-viewer"
                  title="选择视角"
                  value={viewer}
                  options={game
                    .viewers(phase)
                    .map((option) => ({ value: option.id, label: option.label }))}
                  onChange={changeViewer}
                />
              </label>
            )}
            <DisplayControls
              device={device}
              scale={scale}
              setDevice={setDevice}
              setScale={setScale}
              settings={settings}
            />
            {device !== 'full' && (
              <PreviewKey aria-pressed={fit} onClick={() => setFit(!fit)}>
                {fit ? '适合窗口' : '原始大小'}
              </PreviewKey>
            )}
            <PreviewKey
              data-testid={TESTIDS.playgroundSettings}
              aria-pressed={settings}
              onClick={() => setSettings(!settings)}
            >
              设置
            </PreviewKey>
            {settings && game.supportsPopulation && (
              <PopulationControls population={population} apply={setPopulation} />
            )}
            {settings && (
              <PreviewKey
                data-testid={TESTIDS.playgroundReset}
                onClick={() => setReset((value) => value + 1)}
              >
                {game.product ? '重置界面' : '重置本局'}
              </PreviewKey>
            )}
          </>
        )}
      </nav>
      <div className="preview-workspace">
        <SceneList
          scenes={scenes}
          choose={changeScene}
          current={current}
          hidden={hidden}
          back={back}
        />
        <Workbench
          key={`${parameters}:${reset}`}
          source={source}
          viewer={viewer}
          viewers={game.viewers(phase)}
          switchTo={changeViewer}
          device={device}
          scale={scale}
          hidden={hidden || !settings}
          fit={fit}
        />
      </div>
    </>
  );
}

function PopulationControls({
  population,
  apply,
}: {
  population: PreviewPopulation;
  apply: (next: PreviewPopulation) => void;
}) {
  const [otherPlayers, setOtherPlayers] = useState(String(population.otherPlayers));
  const [seatedOthers, setSeatedOthers] = useState(String(population.seatedOthers));
  const [error, setError] = useState('');
  const submit = () => {
    const others = Number(otherPlayers);
    const seated = Number(seatedOthers);
    if (
      !/^\d+$/.test(otherPlayers) ||
      !/^\d+$/.test(seatedOthers) ||
      !Number.isSafeInteger(others) ||
      !Number.isSafeInteger(seated) ||
      others >= Number.MAX_SAFE_INTEGER ||
      seated > others
    ) {
      setError('请输入有效人数，其他入座人数不能超过其他在场人数。');
      return;
    }
    setError('');
    apply({ otherPlayers: others, seatedOthers: seated });
  };
  return (
    <>
      <label htmlFor="preview-others">
        其他在场人数
        <span className="preview-number">
          <TextField
            id="preview-others"
            type="number"
            min="0"
            value={otherPlayers}
            onChange={(event) => setOtherPlayers(event.currentTarget.value)}
          />
        </span>
      </label>
      <label htmlFor="preview-seated">
        其他入座人数
        <span className="preview-number">
          <TextField
            id="preview-seated"
            type="number"
            min="0"
            value={seatedOthers}
            onChange={(event) => setSeatedOthers(event.currentTarget.value)}
          />
        </span>
      </label>
      <PreviewKey onClick={submit}>应用模拟人数</PreviewKey>
      <span>应用后重置预览</span>
      {error && <span role="alert">{error}</span>}
    </>
  );
}

/** Validates the frame's game, scenario and viewer before rendering. */
export function readPreviewScreenParameters(search: string): {
  readonly game: PreviewGame;
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
  readonly population: PreviewPopulation;
  readonly surface: string | null;
} {
  const parameters = new URLSearchParams(search);
  const gameId = parameters.get('game');
  const phase = parameters.get('phase');
  const viewer = parameters.get('viewer');
  const page = parameters.get('page');
  const otherPlayers = parameters.get('otherPlayers');
  const seatedOthers = parameters.get('seatedOthers');
  if (
    gameId === null ||
    phase === null ||
    viewer === null ||
    (page !== 'home' && page !== 'config' && page !== 'room')
  ) {
    throw new Error('无效的预览页面参数');
  }
  const game = getPreviewGame(gameId);
  if (
    ![...game.phases, ...(game.references ?? [])].some((option) => option.id === phase) ||
    !game.viewers(phase).some((option) => option.id === viewer)
  ) {
    throw new Error('无效的预览阶段或视角');
  }
  let population = defaultPreviewPopulation;
  if (otherPlayers !== null || seatedOthers !== null) {
    if (
      otherPlayers === null ||
      seatedOthers === null ||
      !/^\d+$/.test(otherPlayers) ||
      !/^\d+$/.test(seatedOthers) ||
      !Number.isSafeInteger(Number(otherPlayers)) ||
      !Number.isSafeInteger(Number(seatedOthers)) ||
      Number(otherPlayers) >= Number.MAX_SAFE_INTEGER ||
      Number(seatedOthers) > Number(otherPlayers)
    )
      throw new Error('无效的预览人数');
    population = { otherPlayers: Number(otherPlayers), seatedOthers: Number(seatedOthers) };
  }
  return { game, phase, viewer, page, population, surface: parameters.get('surface') };
}

/** Delegates the frame to the selected game's actual screens and scenario data. */
export function PreviewScreen({
  game,
  phase,
  viewer,
  page,
  population = defaultPreviewPopulation,
  surface,
}: {
  readonly game: PreviewGame;
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
  readonly population?: PreviewPopulation;
  readonly surface?: string | null;
}) {
  const screen = surface === 'guide' ? getPreviewGame('ui-home') : game;
  return (
    <Suspense fallback={<p>正在加载界面…</p>}>
      <screen.Screen
        phase={surface === 'guide' ? `guide-${game.id}` : phase}
        viewer={viewer}
        page={page}
        population={population}
      />
    </Suspense>
  );
}
