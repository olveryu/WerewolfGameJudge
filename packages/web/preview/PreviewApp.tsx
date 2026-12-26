import './preview.css';

import { Suspense, useEffect, useState } from 'react';

import { Button } from '@/components/Button';
import { Select } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { TESTIDS } from '@/testids';

import {
  defaultPreviewPopulation,
  getPreviewGame,
  type PreviewGame,
  previewGames,
  type PreviewPage,
  type PreviewPopulation,
} from './previewGames';
import { DisplayControls, readDisplay, SceneList, Workbench } from './Workbench';

function firstOption(options: readonly { readonly id: string }[], label: string): string {
  const first = options[0];
  if (first === undefined) throw new Error(`Preview has no ${label}`);
  return first.id;
}

/** Keeps controls outside the frame so production modal dialogs cannot block them. */
export function PreviewApp() {
  const [initial] = useState(() => {
    const params = new URLSearchParams(location.search);
    return {
      ...readDisplay(params),
      ...(params.has('game') ? readPreviewScreenParameters(location.search) : null),
    };
  });
  const initialGame = initial.game ?? previewGames[0];
  if (initialGame === undefined) throw new Error('No preview games registered');
  const [gameId, setGameId] = useState(initialGame.id);
  const [phase, setPhase] = useState(
    () => initial.phase ?? firstOption(initialGame.phases, 'phases'),
  );
  const [viewer, setViewer] = useState(
    () => initial.viewer ?? firstOption(initialGame.viewers(phase), 'viewers'),
  );
  const [page, setPage] = useState<PreviewPage>(initial.page ?? 'room');
  const [population, setPopulation] = useState(initial.population ?? defaultPreviewPopulation);
  const [otherPlayers, setOtherPlayers] = useState(String(population.otherPlayers));
  const [seatedOthers, setSeatedOthers] = useState(String(population.seatedOthers));
  const [device, setDevice] = useState(initial.device);
  const [scale, setScale] = useState(initial.scale);
  const [hidden, setHidden] = useState(false);
  const [reset, setReset] = useState(0);
  const [populationError, setPopulationError] = useState('');
  const game = getPreviewGame(gameId);
  const parameters = new URLSearchParams({ embedded: '1', game: gameId, phase, viewer, page });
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
    history.replaceState(null, '', `?${link}`);
  }, [link]);
  parameters.delete('viewer');
  parameters.delete('device');
  parameters.delete('scale');
  const applyPopulation = () => {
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
      setPopulationError('请输入有效人数，其他入座人数不能超过其他在场人数。');
      return;
    }
    setPopulationError('');
    setPopulation({ otherPlayers: others, seatedOthers: seated });
  };
  const changeGame = (id: string, scene?: string) => {
    const next = getPreviewGame(id);
    const nextPhase = scene ?? firstOption(next.phases, 'phases');
    setPage('room');
    setGameId(id);
    setPhase(nextPhase);
    setViewer(firstOption(next.viewers(nextPhase), 'viewers'));
  };
  const changePhase = (nextPhase: string) => {
    const viewers = game.viewers(nextPhase);
    setPhase(nextPhase);
    if (nextPhase.startsWith('night-') || !viewers.some((option) => option.id === viewer))
      setViewer(firstOption(viewers, 'viewers'));
  };
  return (
    <>
      <nav className="preview-controls" aria-label="游戏预览控制">
        <Button variant="secondary" onClick={() => setHidden(!hidden)}>
          {hidden ? '显示工具栏' : '隐藏工具栏'}
        </Button>
        {!hidden && (
          <>
            <strong>UI Playground · 离线</strong>
            <label htmlFor="preview-game">
              <span id="preview-game-label">分组</span>
              <Select
                id="preview-game"
                labelId="preview-game-label"
                name="preview-game"
                title="选择界面分组"
                value={gameId}
                options={previewGames.map((option) => ({ value: option.id, label: option.label }))}
                onChange={changeGame}
              />
            </label>
            {!game.product && (
              <>
                <Button variant="secondary" onClick={() => setPage('home')}>
                  首页
                </Button>
                <Button variant="secondary" onClick={() => setPage('config')}>
                  配置
                </Button>
                <Button variant="secondary" onClick={() => setPage('room')}>
                  房间
                </Button>
              </>
            )}
            <label htmlFor="preview-phase">
              <span id="preview-phase-label">阶段</span>
              <Select
                id="preview-phase"
                labelId="preview-phase-label"
                name="preview-phase"
                title="选择阶段"
                value={phase}
                options={game.phases.map((option) => ({ value: option.id, label: option.label }))}
                onChange={changePhase}
              />
            </label>
            {!game.product && (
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
                  onChange={setViewer}
                />
              </label>
            )}
            {game.supportsPopulation && (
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
                <Button variant="secondary" onClick={applyPopulation}>
                  应用模拟人数
                </Button>
                <span>应用后重置预览</span>
                {populationError !== '' && <span role="alert">{populationError}</span>}
              </>
            )}
            <DisplayControls
              device={device}
              scale={scale}
              setDevice={setDevice}
              setScale={setScale}
            />
            <Button
              data-testid={TESTIDS.playgroundReset}
              variant="secondary"
              onClick={() => setReset((value) => value + 1)}
            >
              {game.product ? '重置界面' : '重置本局'}
            </Button>
          </>
        )}
      </nav>
      <div className="preview-workspace">
        {!hidden && <SceneList choose={changeGame} current={`${game.id}/${phase}`} />}
        <Workbench
          key={`${parameters}:${reset}`}
          source={source}
          viewer={viewer}
          viewers={game.viewers(phase)}
          switchTo={setViewer}
          device={device}
          scale={scale}
          hidden={hidden}
        />
      </div>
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
    !game.phases.some((option) => option.id === phase) ||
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
  return { game, phase, viewer, page, population };
}

/** Delegates the frame to the selected game's actual screens and scenario data. */
export function PreviewScreen({
  game,
  phase,
  viewer,
  page,
  population = defaultPreviewPopulation,
}: {
  readonly game: PreviewGame;
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
  readonly population?: PreviewPopulation;
}) {
  return (
    <Suspense fallback={<p>正在加载界面…</p>}>
      <game.Screen phase={phase} viewer={viewer} page={page} population={population} />
    </Suspense>
  );
}
