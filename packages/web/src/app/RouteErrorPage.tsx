import './RouteErrorPage.css';

import { captureException } from '@sentry/react';
import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';

import { Button, ButtonLink } from '@/components/Button';
import { pageTitleRef } from '@/features/navigation/pageFocus';

/**
 * Error element for the route tree. Unknown paths render a not-found page; any other error is a
 * failure, reported to Sentry and shown with a reload action.
 */
export function RouteErrorPage() {
  const error = useRouteError();
  const isNotFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => {
    if (!isNotFound) {
      captureException(error);
    }
  }, [error, isNotFound]);

  if (isNotFound) {
    return (
      <main className="route-error">
        <h1 tabIndex={-1} ref={pageTitleRef}>
          页面不存在
        </h1>
        <ButtonLink to="/" variant="primary">
          返回首页
        </ButtonLink>
      </main>
    );
  }

  return (
    <main className="route-error" role="alert">
      <h1 tabIndex={-1} ref={pageTitleRef}>
        出错了
      </h1>
      <p>页面遇到问题，已自动上报。</p>
      <Button onClick={() => window.location.reload()}>重新加载</Button>
    </main>
  );
}
