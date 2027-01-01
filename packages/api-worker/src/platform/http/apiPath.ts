/** Route both direct API and same-origin requests without another fetch or Worker invocation. */
import { getPath } from 'hono/utils/url';

const PREFIX = '/_wwgj';

export function apiPath(request: Request): string {
  const path = getPath(request);
  return path.startsWith(`${PREFIX}/`) ? path.slice(PREFIX.length) : path;
}

/** Public links returned by uploads must keep the ingress path of the request. */
export function publicAssetUrl(request: Request, path: string): URL {
  const url = new URL(request.url);
  url.pathname = (url.pathname.startsWith(`${PREFIX}/`) ? PREFIX : '') + path;
  url.search = '';
  return url;
}
