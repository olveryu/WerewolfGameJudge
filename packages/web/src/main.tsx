// Evaluation order matters: the boot mark comes first, then Sentry, which must initialise before
// any other application module (https://docs.sentry.io/platforms/javascript/guides/react/).
// global.css loads from index.html so the boot splash is styled before any script runs.
import './boot/markBootStart';
import './instrument';

import { reactErrorHandler } from '@sentry/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';

import { queryClient } from '@/app/queryClient';
import { router } from '@/app/router';
import { reportBootProgress } from '@/boot/bootProgress';
import { dismissBootSplash } from '@/boot/dismissBootSplash';
import { reportLoadTiming } from '@/boot/loadTiming';
import { capturePwaInstallPrompt } from '@/boot/pwaInstallPrompt';
import { resolveRuntimeEnvironment } from '@/boot/runtimeEnvironment';
import { installStaleTabReload, removeLegacyServiceWorkers } from '@/boot/tabLifecycle';
import { WechatBrowserGuide } from '@/boot/WechatBrowserGuide';
import { applyAvatarShapeTokens } from '@/config/avatarShape';
import { MaintenanceGate } from '@/features/maintenance/MaintenanceGate';
import { startAdminMockWorker } from '@/mocks/adminMock/browser';
import { applyColorTokens } from '@/theme/colors';
import { applyMotionTokens } from '@/theme/motion';
import { log, recordingThrownError } from '@/utils/logger';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('index.html is missing the #root element');
}
const appRoot = rootElement;

applyColorTokens(document.documentElement);
applyAvatarShapeTokens(document.documentElement);
applyMotionTokens(document.documentElement);
installStaleTabReload();
capturePwaInstallPrompt();

/** The router renders its first route once the matched lazy route modules have loaded. */
function dismissBootSplashOnceRouted(): void {
  if (router.state.initialized) {
    reportBootProgress('app-ready');
    requestAnimationFrame(dismissBootSplash);
    return;
  }
  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) return;
    unsubscribe();
    reportBootProgress('app-ready');
    requestAnimationFrame(dismissBootSplash);
  });
}

// Each callback records the thrown value before Sentry extends its cause chain, so error
// boundaries log the error as thrown (`thrownErrorAttributes`).
const root = createRoot(appRoot, {
  onUncaughtError: recordingThrownError(reactErrorHandler()),
  onCaughtError: recordingThrownError(reactErrorHandler()),
  onRecoverableError: recordingThrownError(reactErrorHandler()),
});

async function startApplication(): Promise<void> {
  if (import.meta.env.DEV && import.meta.env.MODE === 'admin-mock') {
    try {
      await removeLegacyServiceWorkers();
      await startAdminMockWorker();
    } catch (cause: unknown) {
      log.extend('AdminMock').error('Failed to start the local admin mock worker', cause);
      appRoot.textContent = '本地管理后台模拟启动失败，请查看调试日志。';
      return;
    }
  } else {
    void removeLegacyServiceWorkers();
  }

  const environment = await resolveRuntimeEnvironment();
  reportBootProgress('environment-ready');
  root.render(
    <StrictMode>
      {environment === 'wechatBrowser' ? (
        <QueryClientProvider client={queryClient}>
          <MaintenanceGate>
            <WechatBrowserGuide />
          </MaintenanceGate>
        </QueryClientProvider>
      ) : (
        <RouterProvider router={router} />
      )}
    </StrictMode>,
  );
  performance.mark('app:registered');
  if (environment === 'wechatBrowser') {
    requestAnimationFrame(() => {
      reportBootProgress('app-ready');
      dismissBootSplash();
    });
  } else {
    dismissBootSplashOnceRouted();
  }
  window.setTimeout(reportLoadTiming, 0);
}

void startApplication();
