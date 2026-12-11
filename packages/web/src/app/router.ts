import { wrapCreateBrowserRouter } from '@sentry/react/react-router';
import { createBrowserRouter } from 'react-router';

import { recordPageTransitions } from '@/app/pageTransition';
import { routes } from '@/app/routes';

const createSentryBrowserRouter = wrapCreateBrowserRouter(createBrowserRouter);

/** Application router; wrapped so Sentry names navigation spans by route pattern. */
export const router = createSentryBrowserRouter(routes);

// Before React Router's own subscription (a layout effect): page handles are validated here,
// before the first render, and every page change is tagged for the page transition and focus.
recordPageTransitions(router);
