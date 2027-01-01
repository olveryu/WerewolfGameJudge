import {
  type ComponentProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { Pressable } from '@/components/Pressable';
import { Select } from '@/components/Select';
import { TESTIDS } from '@/testids';

import type { Scene } from './galleryScenes';
import type { Session } from './session';

/** Lightweight control face for the workbench outside the player document. */
export function PreviewKey({ children, ...props }: ComponentProps<typeof Pressable>) {
  return (
    <Pressable {...props}>
      <span className="preview-key">{children}</span>
    </Pressable>
  );
}

const devices = [
  { value: 'phone', label: '390 × 844', width: 390, height: 844 },
  { value: 'narrow', label: '360 × 800', width: 360, height: 800 },
  { value: 'landscape', label: '844 × 390', width: 844, height: 390 },
  { value: 'tablet', label: '768 × 1024', width: 768, height: 1024 },
  { value: 'full', label: '自适应', width: 0, height: 0 },
];
const scales = ['100', '125', '150'];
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
  settings,
}: {
  settings: boolean;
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
      {settings && (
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
      )}
      <KeyGroupProvider group={keys}>
        <PreviewKey submit={{ key: 'copy', label: '复制链接', action: copy }}>复制链接</PreviewKey>
      </KeyGroupProvider>
      <span role="status">{message}</span>
    </>
  );
}

/** Keep sequential navigation available without moving focus into the game. */
export function SceneList({
  scenes,
  choose,
  current,
  hidden,
  back,
}: {
  scenes: readonly Scene[];
  choose: (phase: string) => void;
  current: string;
  hidden: boolean;
  back: () => void;
}) {
  const index = scenes.findIndex((item) => item.scene === current);
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current, hidden]);
  const move = useCallback(
    (offset: number) => {
      const phase = scenes[index + offset];
      if (phase) choose(phase.scene);
    },
    [scenes, index, choose],
  );
  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing
      )
        return;
      const target = event.view?.document.activeElement;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable], [role="dialog"], [role="alertdialog"], [role="listbox"], [role="slider"], [aria-expanded="true"][aria-haspopup]',
        )
      )
        return;
      if (event.key === 'Escape') back();
      else if (event.key === 'ArrowLeft') move(-1);
      else if (event.key === 'ArrowRight') move(1);
      else return;
      event.preventDefault();
    };
    const targets = new Set<Window>([window]);
    const bind = (frame: HTMLIFrameElement) => {
      const client = frame.contentWindow;
      if (!client) return;
      client.addEventListener('keydown', navigate);
      targets.add(client);
    };
    window.addEventListener('keydown', navigate);
    document.querySelectorAll<HTMLIFrameElement>('iframe.preview-screen').forEach(bind);
    const onLoad = (event: Event) => {
      if (event.target instanceof HTMLIFrameElement && event.target.matches('.preview-screen'))
        bind(event.target);
    };
    document.addEventListener('load', onLoad, true);
    return () => {
      document.removeEventListener('load', onLoad, true);
      for (const target of targets) target.removeEventListener('keydown', navigate);
    };
  }, [back, move]);
  if (hidden) return null;
  return (
    <aside className="preview-scenes" aria-label="场景">
      <div className="preview-step">
        <PreviewKey aria-label="上一场景" disabled={!index} onClick={() => move(-1)}>
          ←
        </PreviewKey>
        {index + 1} / {scenes.length}
        <PreviewKey
          aria-label="下一场景"
          disabled={index === scenes.length - 1}
          onClick={() => move(1)}
        >
          →
        </PreviewKey>
      </div>
      {scenes.map((phase) => (
        <PreviewKey
          key={phase.scene}
          fullWidth
          ref={current === phase.scene ? active : undefined}
          aria-current={current === phase.scene || undefined}
          onClick={() => choose(phase.scene)}
        >
          {phase.label}
        </PreviewKey>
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
  readonly fit: boolean;
  readonly viewers: readonly { id: string; label: string }[];
  readonly switchTo: (id: string) => void;
}

function Clients({ source, viewer, device, scale, fit }: FrameProps) {
  const [opened, setOpened] = useState([viewer]);
  if (!opened.includes(viewer)) setOpened([...opened, viewer]);
  const size = devices.find((item) => item.value === device);
  if (!size) throw new Error('未知预览设备');
  const frames = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const canvas = frames.current;
    if (!canvas || !fit || !size.width) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      canvas.style.setProperty(
        '--preview-fit',
        String(Math.min(1, width / size.width, height / size.height)),
      );
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [fit, size]);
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
    <div className="preview-canvas" ref={frames} data-fit={fit && size.width > 0}>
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
export function usePreviewRoom() {
  const session = useRef<Session | null>(null);
  const [room, setRoom] = useState<Session | null>(null);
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
  return { room, revision };
}

export function Workbench(props: FrameProps) {
  const { room, revision } = usePreviewRoom();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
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
          <PreviewKey disabled={!room} onClick={() => setRunning(!running)}>
            {running ? '暂停' : '恢复实时'}
          </PreviewKey>
          <PreviewKey disabled={!status?.timer || running} onClick={advance}>
            下一定时事件
          </PreviewKey>
          {status?.pending?.length ? <span>待行动</span> : null}
          {props.viewers
            .filter((item) => status?.pending?.includes(item.id))
            .map((item) => (
              <PreviewKey key={item.id} onClick={() => props.switchTo(item.id)}>
                {item.label}
              </PreviewKey>
            ))}
          {error && <span role="alert">{error}</span>}
        </div>
      )}
      <Clients key={room?.read().generation ?? 0} {...props} />
    </div>
  );
}
