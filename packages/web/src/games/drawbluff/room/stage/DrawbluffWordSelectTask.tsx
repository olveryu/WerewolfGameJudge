/** Drawbluff word choice: pick one of the dealt words to draw. */

import { DrawingWordChoiceButtons } from '@/features/drawing/components/DrawingWordChoiceButtons';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';
import IconBulbOutline from '~icons/ion/bulb-outline';

import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';

export function DrawbluffWordSelectTask({
  options,
  chooseKey,
}: {
  readonly options: readonly string[];
  readonly chooseKey: Parameters<typeof DrawingWordChoiceButtons>[0]['chooseKey'];
}) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={<RoomTaskHeading icon={<IconBulbOutline />} title="选一个题目来画" />}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.drawbluffWordSelectTask}
      footer={null}
    >
      <DrawingWordChoiceButtons choices={options} chooseKey={chooseKey} />
    </RoomTaskFrame>
  );
}
