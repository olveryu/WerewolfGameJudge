import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Button } from '@/components/Button';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { Select } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { TESTIDS } from '@/testids';

import { previewGames } from './previewGames';
import type { Session } from './session';

const devices = [
  { value: 'phone', label: '390 × 844', width: 390, height: 844 },
  { value: 'narrow', label: '320 × 568', width: 320, height: 568 },
  { value: 'landscape', label: '844 × 390', width: 844, height: 390 },
  { value: 'tablet', label: '768 × 1024', width: 768, height: 1024 },
  { value: 'full', label: '自适应', width: 0, height: 0 },
];
const scales = ['100', '125', '150', '200'];
export function readDisplay(params: URLSearchParams) {
  const device = params.get('device') ?? 'phone';
  const scale = params.get('scale') ?? '100';
  if (
    !devices.some((item) => item.value === device) ||
    !scales.includes(scale) ||
    (params.get('seed') ?? 'fixture') !== 'fixture'
  )
    throw new Error('未知设备、字号或场景种子');
  return { device, scale };
}
export function DisplayControls({
  device,
  scale,
  setDevice,
  setScale,
}: {
  device: string;
  scale: string;
  setDevice: (value: string) => void;
  setScale: (value: string) => void;
}) {
  const [message, setMessage] = useState('');
  const keys = useKeyGroup('场景链接');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setMessage('已复制场景起点');
    } catch (error) {
      setMessage(`复制失败，请复制地址栏：${String(error)}`);
    }
  };
  return (
    <>
      <label>
        <span id="device-label">设备</span>
        <Select
          id="device"
          name="device"
          title="预览设备"
          labelId="device-label"
          value={device}
          options={devices}
          onChange={setDevice}
        />
      </label>
      <label>
        <span id="scale-label">字号</span>
        <Select
          id="scale"
          name="scale"
          title="预览字号"
          labelId="scale-label"
          value={scale}
          options={scales.map((value) => ({ value, label: `${value}%` }))}
          onChange={setScale}
        />
      </label>
      <KeyGroupProvider group={keys}>
        <Button variant="secondary" submit={{ key: 'copy', label: '复制链接', action: copy }}>
          复制链接
        </Button>
      </KeyGroupProvider>
      <span role="status">{message}</span>
    </>
  );
}

export function SceneList({
  choose,
  current,
}: {
  choose: (game: string, phase: string) => void;
  current: string;
}) {
  const [search, setSearch] = useState('');
  const terms = search.toLowerCase().trim().split(/\s+/);
  const groups = previewGames
    .map((game) => ({
      game,
      phases: game.phases.filter((phase) => {
        const text = `${game.label} ${game.id} ${phase.label} ${phase.id}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((group) => group.phases.length);
  return (
    <aside className="preview-scenes">
      <label>
        搜索场景
        <TextField
          type="search"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      </label>
      {!groups.length && <p>没有匹配的场景</p>}
      {groups.map(({ game, phases }) => (
        <section key={game.id}>
          <strong>{game.label}</strong>
          {phases.map((phase) => (
            <Button
              key={phase.id}
              variant={current === `${game.id}/${phase.id}` ? 'primary' : 'secondary'}
              onClick={() => choose(game.id, phase.id)}
            >
              {phase.label}
            </Button>
          ))}
        </section>
      ))}
    </aside>
  );
}

interface FrameProps {
  readonly source: string;
  readonly viewer: string;
  readonly device: string;
  readonly scale: string;
  readonly hidden: boolean;
  readonly viewers: readonly { id: string; label: string }[];
  readonly switchTo: (id: string) => void;
}

function Clients({ source, viewer, device, scale }: FrameProps) {
  const [opened, setOpened] = useState([viewer]);
  if (!opened.includes(viewer)) setOpened([...opened, viewer]);
  const size = devices.find((item) => item.value === device);
  if (!size) throw new Error('未知预览设备');
  const frames = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    frames.current
      ?.querySelector<HTMLIFrameElement>('iframe:not([hidden])')
      ?.contentWindow?.dispatchEvent(new Event('preview-activate'));
  }, [viewer]);
  useLayoutEffect(() => {
    for (const frame of frames.current?.querySelectorAll('iframe') ?? []) {
      frame.contentDocument?.documentElement?.style.setProperty('--preview-scale', `${scale}%`);
    }
  }, [scale, viewer]);
  return (
    <div className="preview-canvas" ref={frames}>
      {opened.map((id) => {
        const params = new URLSearchParams(source);
        params.set('viewer', id);
        const inactive = id !== viewer;
        return (
          <iframe
            key={id}
            data-testid={inactive ? undefined : TESTIDS.playgroundFrame}
            hidden={inactive}
            inert={inactive}
            className="preview-screen"
            width={size.width || '100%'}
            height={size.height || '100%'}
            title={inactive ? `已暂停 · ${id}` : '游戏页面预览'}
            src={`?${params}`}
            onLoad={(event) =>
              event.currentTarget.contentDocument?.documentElement?.style.setProperty(
                '--preview-scale',
                `${scale}%`,
              )
            }
          />
        );
      })}
    </div>
  );
}

const idle = () => () => undefined;
/** A stage change discards all old document-local inputs, including portalled dialogs. */
export function Workbench(props: FrameProps) {
  const session = useRef<Session | null>(null);
  const [room, setRoom] = useState<Session | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    window.attachPreview = (frame, create) => {
      if (!frame.frameElement?.isConnected) throw new Error('预览已关闭');
      if (!session.current) {
        session.current = create();
        setRoom(session.current);
      }
      return session.current;
    };
    return () => {
      delete window.attachPreview;
    };
  }, []);
  const revision = useSyncExternalStore(room?.subscribe ?? idle, () => room?.read().revision ?? 0);
  const status = room?.read().status;
  const advance = useCallback(() => {
    try {
      room?.advance();
    } catch (cause) {
      setRunning(false);
      setError(String(cause));
    }
  }, [room]);
  useEffect(() => {
    if (!room) return;
    room.run(running);
    const timer = room.read().status.timer;
    if (!running || !timer) return;
    const handle = window.setTimeout(advance, Math.max(0, timer.at - room.now()));
    return () => window.clearTimeout(handle);
  }, [running, room, revision, advance]);
  return (
    <div className="preview-stage">
      {!props.hidden && (
        <div className="preview-controls">
          <Button variant="secondary" disabled={!room} onClick={() => setRunning(!running)}>
            {running ? '暂停' : '恢复实时'}
          </Button>
          <Button variant="secondary" disabled={!status?.timer || running} onClick={advance}>
            下一定时事件
          </Button>
          {status?.pending?.length ? <span>待行动</span> : null}
          {props.viewers
            .filter((item) => status?.pending?.includes(item.id))
            .map((item) => (
              <Button key={item.id} variant="secondary" onClick={() => props.switchTo(item.id)}>
                {item.label}
              </Button>
            ))}
          {error && <span role="alert">{error}</span>}
        </div>
      )}
      <Clients key={room?.read().generation ?? 0} {...props} />
    </div>
  );
}
