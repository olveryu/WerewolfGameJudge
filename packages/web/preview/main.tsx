import 'pixi.js/unsafe-eval';

import { createRoot } from 'react-dom/client';

import { applyAvatarShapeTokens } from '@/config/avatarShape';
import { drawingReplayTransport } from '@/features/drawing/services/drawingArchive';
import { ReviewOutputContext } from '@/features/room/review/useRoomReview';
import { openLocalWork, workScope } from '@/features/room/services/localWork';
import { drawGuessMediaTransport } from '@/games/drawguess/services/drawGuessMediaTransport';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import { assistantTransport } from '@/services/assistant/assistantChatService';
import { pictionaryTestText } from '@/test-utils/pictionaryState';
import { storyRelayTestText } from '@/test-utils/storyrelayState';
import { TESTIDS } from '@/testids';
import { applyColorTokens } from '@/theme/colorTokenSheet';
import { applyMotionTokens } from '@/theme/motion';

import { installAdminPreview } from './adminPreview';
import { seedReadyAnswer } from './drawbluffPreview';
import { drawingSample, previewDrawingMedia, previewReplayTransport } from './drawing';
import { galleryScenes } from './galleryScenes';
import { pictionary } from './moreScenarios';
import { PreviewApp, PreviewScreen, readPreviewScreenParameters } from './PreviewApp';
import { activateRoomSurface, previewCatalogue } from './previewGames';
import { ReviewBrowser } from './ReviewBrowser';
import { publishReviewOutput, RoundComparison } from './RoundComparison';
import { storyPreview } from './scenarios';

const fetchAsset = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  // SnapDOM re-reads bundled artwork to embed it in the offline PNG.
  const image =
    (url.pathname.startsWith('/assets/') ||
      (import.meta.env.DEV &&
        /^\/(?:@fs\/.+\/assets|src\/(?:assets|games\/[^/]+\/assets))\//.test(url.pathname))) &&
    /\.(?:webp|svg|png|jpe?g)$/i.test(url.pathname);
  const audio =
    (url.pathname.startsWith('/@fs/') || url.pathname.startsWith('/assets/')) &&
    /\.(mp3|m4a)$/i.test(url.pathname);
  const review =
    import.meta.env.LOCAL_REVIEW === true &&
    parameters.has('review') &&
    !embedded &&
    url.pathname.startsWith('/preview/ci/');
  if (request.method === 'GET' && url.origin === location.origin && (audio || image || review)) {
    return fetchAsset(request, { redirect: 'error' });
  }
  throw new Error('离线预览禁止网络请求');
};

// Production step selections survive a reload. In preview their lifetime is one viewer document.
const values = new Map<string, string>();
const transientStorage: Storage = {
  get length() {
    return values.size;
  },
  key: (index) => Array.from(values.keys())[index] ?? null,
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => {
    values.set(key, String(value));
  },
  removeItem: (key) => {
    values.delete(key);
  },
  clear: () => values.clear(),
};
Object.defineProperty(window, 'localStorage', { value: transientStorage });
Object.assign(pictionaryMediaTransport, previewDrawingMedia);
Object.assign(drawGuessMediaTransport, { readDrawingDataUri: async () => drawingSample });
Object.assign(drawingReplayTransport, previewReplayTransport);
assistantTransport.stream = ({ consume, signal }) =>
  consume(
    (async function* () {
      signal?.throwIfAborted();
      yield 'data: {"choices":[{"delta":{"content":"离线预览：这是一条模拟回复。"}}]}\n\n';
      yield 'data: [DONE]\n\n';
    })(),
  );

applyColorTokens(document);
applyAvatarShapeTokens(document.documentElement);
applyMotionTokens(document.documentElement);
const root = document.getElementById('root');
if (root === null) throw new Error('预览页面缺少根节点');
root.dataset.testid = TESTIDS.playgroundRoot;
const embedded = new URLSearchParams(window.location.search).has('embedded');
// Ark's outside-interaction detector also observes the parent window. Workbench presses
// must not dismiss a player's sheet or return focus to a now-hidden client.
if (embedded && window.parent !== window) {
  for (const type of ['pointerdown.outside', 'focus.outside']) {
    document.addEventListener(
      type,
      (event) => {
        if (!(event instanceof CustomEvent)) return;
        const detail: unknown = event.detail;
        if (!detail || typeof detail !== 'object' || !('originalEvent' in detail)) return;
        const original = detail.originalEvent;
        if (!original || typeof original !== 'object' || !('target' in original)) return;
        const target = original.target;
        if (
          target &&
          typeof target === 'object' &&
          'ownerDocument' in target &&
          target.ownerDocument === window.parent.document
        )
          event.preventDefault();
      },
      true,
    );
  }
}
function seedReadyWork(parameters: URLSearchParams) {
  const game = parameters.get('game');
  const phase = parameters.get('phase');
  const viewer = parameters.get('viewer');
  if (game === 'drawbluff' && phase === 'ref-answer-submitted' && viewer === 'host')
    return seedReadyAnswer();
  const state =
    game === 'pictionary' && phase === 'ref-prompt-ready'
      ? pictionary.buildState(phase)
      : game === 'storyrelay' && phase === 'ref-write-ready'
        ? storyPreview.buildState(phase)
        : null;
  if (!state || viewer !== state.hostUserId) return;
  const seat = state.participants.find((player) => player.userId === viewer)?.seat;
  if (!state.roundId || seat === undefined || !state.readySeats.includes(seat))
    throw new Error('Expected a ready relay author');
  const scope = workScope(state.gameType, 'preview-room', viewer, state.roundId, state.stepIndex);
  const sample = state.gameType === 'pictionary' ? pictionaryTestText : storyRelayTestText;
  openLocalWork(scope, seat, { kind: 'text', text: sample(state.stepIndex, seat) }).start();
}
const parameters = new URLSearchParams(location.search);
if (embedded) seedReadyWork(parameters);
if (embedded && parameters.get('game') === 'ui-admin') {
  installAdminPreview(parameters.get('phase') === 'admin-login');
}
function reportFailure(error: unknown) {
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.dataset.previewError = 'true';
  message.textContent = `预览失败：${error instanceof Error ? error.message : String(error)}。请刷新页面重试。`;
  document.body.prepend(message);
  window.reportError(error);
}
const app = createRoot(root, { onUncaughtError: reportFailure });
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) app.unmount();
});
app.render(
  parameters.has('catalogue') ? (
    <pre data-testid={TESTIDS.playgroundCatalogue}>
      {JSON.stringify(
        parameters.get('catalogue') === 'gallery' ? galleryScenes() : previewCatalogue(),
        null,
        2,
      )}
    </pre>
  ) : embedded ? (
    <ReviewOutputContext.Provider value={parameters.has('mirror') ? publishReviewOutput : null}>
      <PreviewScreen {...readPreviewScreenParameters(window.location.search)} />
    </ReviewOutputContext.Provider>
  ) : parameters.has('compare') ? (
    <RoundComparison parameters={parameters} />
  ) : import.meta.env.LOCAL_REVIEW && parameters.has('review') ? (
    <ReviewBrowser />
  ) : (
    <PreviewApp />
  ),
);
const surface = parameters.get('surface');
if (embedded && surface && surface !== 'guide') {
  activateRoomSurface(surface).then(() => {
    root.dataset.surface = surface;
  }, reportFailure);
}
