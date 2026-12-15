/**
 * The two-column vote grid keeps engine order: short choices pair up, a long choice or a short one
 * left alone takes the whole row, and nothing is reordered to fill gaps.
 */
import { DRAWBLUFF_VOTE_WIDE_UNITS, layoutVoteChoices } from '../drawbluffVoteLayout';

const choice = (label: string) => ({ label });
const wide = 'x'.repeat(DRAWBLUFF_VOTE_WIDE_UNITS + 1);
const edge = 'y'.repeat(DRAWBLUFF_VOTE_WIDE_UNITS);

function spans(labels: readonly string[]) {
  return layoutVoteChoices(labels.map(choice)).map((cell) => `${cell.choice.label}:${cell.span}`);
}

it('pairs short choices in engine order and gives an odd last one the whole row', () => {
  expect(spans(['a', 'b', 'c'])).toEqual(['a:half', 'b:half', 'c:full']);
});

it('gives a long choice the whole row and never moves a later short one up', () => {
  expect(spans(['a', wide, 'b', 'c'])).toEqual(['a:full', `${wide}:full`, 'b:half', 'c:half']);
});

it('counts a choice at exactly the limit as short', () => {
  expect(spans([edge, 'b'])).toEqual([`${edge}:half`, 'b:half']);
});

it('returns nothing for no choices', () => {
  expect(layoutVoteChoices([])).toEqual([]);
});
