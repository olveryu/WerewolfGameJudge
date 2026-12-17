/** Give the empty page the first collection snapshot, while keeping its editor connected. */
import type { Page } from '@playwright/test';

import { installCommandFrames } from './command-frames';
import { gotoWithRetry } from './ui';
import { waitForRoomScreenReady } from './waits';

export async function freezeEditor(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  return async () => {
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await cdp.detach();
  };
}

export async function openRelayEditor(blank: Page) {
  const editor = await blank.context().newPage();
  installCommandFrames(editor, 'RELAY-EDITOR');
  const held: (() => void)[] = [];
  let paused = false;
  await editor.routeWebSocket('**/ws*', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (paused) held.push(() => socket.send(message));
      else socket.send(message);
    });
  });
  await gotoWithRetry(editor, blank.url());
  await waitForRoomScreenReady(editor, { entry: 'other' });
  return {
    editor,
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      for (const deliver of held.splice(0)) deliver();
    },
  };
}
