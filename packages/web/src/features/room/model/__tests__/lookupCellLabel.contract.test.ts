/**
 * Contract (PR #558 QA v3-2 SF-B): a lookup cell shows at most four characters. Up to five cells
 * share one row (icon over label on a phone) and a dense cell never wraps, so a longer label would
 * draw into its neighbour. The
 * compiler holds every lookup constructor to `LookupCellLabel`; a label built at run time (a seat
 * number) is refused there; it goes to the slot's detail, which the cell's accessible name reads
 * after the visible label (WCAG 2.5.3 Label in Name: the visible text leads the name).
 */

import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';

import { lookupAccessibleName } from '../roomLookupSlot';
import { buildViewIdentityButton } from '../RoomPlayerActions';
import { buildRoundRecordAction, buildRoundRecordHostAction } from '../roundRecordAction';

const press = () => undefined;
const surface = {
  key: 'card',
  audience: 'participant',
  cellDetail: null,
} as const;

function recordOf(label: string, cellLabel: '对局记录') {
  return {
    record: buildRoundRecordAction({
      key: 'history',
      label: cellLabel,
      testID: 'history-button',
      hasSettledRecord: true,
      onPress: press,
    }),
    host: buildRoundRecordHostAction({
      key: 'last-night',
      label,
      cellLabel: '昨夜信息',
      icon: 'moon-outline',
      confirmation: { title: '查看昨夜信息？' },
      testID: 'last-night-button',
      hasSettledRecord: true,
      press: { kind: 'open', onPress: press },
    }),
  };
}

describe('lookup cell label contract', () => {
  it('takes a literal label of one to four characters into every lookup slot', () => {
    const identity = buildViewIdentityButton(
      { label: '查看12号词卡', onPress: press },
      { ...surface, standing: 'available', cellLabel: '查看词卡' },
    );
    const { record, host } = recordOf('查看昨夜信息', '对局记录');
    const review = buildReviewBottomButton({ isEnabled: true, onPress: press });
    const cells = [identity, record, host, review].map((action) => action.slot?.label);
    expect(cells).toEqual(['查看词卡', '对局记录', '昨夜信息', '本局复盘']);
    for (const cell of cells) expect(Array.from(cell ?? '').length).toBeLessThanOrEqual(4);
  });

  it('refuses a longer, empty or run-time cell label at compile time', () => {
    const seat: string = '12号';
    const refused = () => [
      buildViewIdentityButton(
        { label: '查看词卡', onPress: press },
        // @ts-expect-error five characters do not fit a cell
        { ...surface, standing: 'available', cellLabel: '查看我的词' },
      ),
      buildViewIdentityButton(
        { label: '查看词卡', onPress: press },
        // @ts-expect-error a label built at run time has no checked length
        { ...surface, standing: 'available', cellLabel: `查看${seat}词卡` },
      ),
      buildRoundRecordAction({
        key: 'history',
        // @ts-expect-error six characters do not fit a cell
        label: '查看昨夜信息',
        testID: 'history-button',
        hasSettledRecord: true,
        onPress: press,
      }),
      buildRoundRecordAction({
        key: 'history',
        // @ts-expect-error an empty cell names nothing
        label: '',
        testID: 'history-button',
        hasSettledRecord: true,
        onPress: press,
      }),
    ];
    expect(refused).toBeTypeOf('function');
  });

  it('reads every lookup cell out with its visible label first', () => {
    const takenOver = buildViewIdentityButton(
      { label: '查看12号词卡', onPress: press },
      { ...surface, standing: 'available', cellLabel: '查看词卡', cellDetail: '12号' },
    );
    const own = buildViewIdentityButton(
      { label: '查看身份', onPress: press },
      { ...surface, standing: 'available', cellLabel: '查看身份' },
    );
    const { record, host } = recordOf('查看昨夜信息', '对局记录');
    const review = buildReviewBottomButton({ isEnabled: true, onPress: press });
    const names = [takenOver, own, record, host, review].map((action) => {
      if (action.slot === undefined) throw new Error(`${action.key} has no lookup slot`);
      return { label: action.slot.label, name: lookupAccessibleName(action.slot) };
    });
    expect(names).toEqual([
      { label: '查看词卡', name: '查看词卡（12号）' },
      { label: '查看身份', name: null },
      { label: '对局记录', name: null },
      { label: '昨夜信息', name: null },
      { label: '本局复盘', name: null },
    ]);
    for (const { label, name } of names)
      if (name !== null) expect(name.startsWith(label)).toBe(true);
  });
});
