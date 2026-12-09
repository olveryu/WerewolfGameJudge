import { describe, expect, it } from 'vitest';

import { bindGameNavigation, defineGameNavigation } from '../GameNavigationContribution';

const parseParams = (): object => ({});
const Screen = (): null => null;

describe('GameNavigationContribution', () => {
  it('binds exactly the parser and the screen of each route', () => {
    // A non-literal route may carry fields the definition does not declare; binding must drop them.
    const route = { kind: 'screen', parseParams };
    const contribution = bindGameNavigation(
      defineGameNavigation({ gameType: 'demo', config: route, guide: route }),
      { config: Screen, guide: Screen },
    );

    expect(contribution.config).toEqual({ parseParams, Screen });
    expect(contribution.guide).toEqual({ parseParams, Screen });
  });

  it('rejects fields a route definition does not declare', () => {
    defineGameNavigation({
      gameType: 'demo',
      // @ts-expect-error A route definition is only `{ parseParams }`.
      config: { kind: 'screen', parseParams },
      guide: { parseParams },
    });
  });
});
