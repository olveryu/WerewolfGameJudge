import { render, screen } from '@testing-library/react';

import { UndercoverLineup } from '../UndercoverLineup';

it('updates the public lineup when a civilian becomes a blank and hides invalid drafts', () => {
  const config = { numberOfPlayers: 6, hasBlank: false, includesAdultWords: false };
  const { rerender } = render(<UndercoverLineup config={config} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByText('白板')).not.toBeInTheDocument();

  rerender(<UndercoverLineup config={{ ...config, hasBlank: true }} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(screen.getByText('白板').closest('li')).toHaveTextContent('1 人');

  rerender(<UndercoverLineup config={{ ...config, numberOfPlayers: 5, hasBlank: true }} />);
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
});
