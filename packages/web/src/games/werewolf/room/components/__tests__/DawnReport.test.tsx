import { render } from '@testing-library/react';

import { buildDawnReport } from '../DawnReport';

it('announces a bot death without repeating its seat in the display name', () => {
  const roster = { 2: { kind: 'bot' as const, seat: 2 } };
  const { container } = render(buildDawnReport({ roster }, [2]));

  expect(container).toHaveTextContent('昨夜死亡 1 人');
  expect(container).toHaveTextContent('机器人');
  expect(container.textContent?.match(/3号/g)).toHaveLength(1);
});
