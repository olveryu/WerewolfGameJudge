/**
 * Contract (PR #558 QA v3-2 SF-B): a lookup cell shows at most four characters. Four cells share
 * one 360px row and a dense cell never wraps, so a longer label would draw into its neighbour. The
 * compiler holds every lookup constructor to `LookupCellLabel`; a label built at run time (a seat
 * number) is refused there and stays on the action as its full, accessible name.
 */

import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';

import { buildViewIdentityButton } from '../RoomPlayerActions';
import { buildRoundRecordAction, buildRoundRecordHostAction } from '../roundRecordAction';

const press = () => undefined;
const surface = { key: 'card', audience: 'participant', isSubmitting: false } as const;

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
      onPress: press,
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
});
