/** Drawbluff word choice: pick one of the dealt words to draw. */

import book from '@/assets/journal/book.webp';
import paint from '@/assets/journal/paint.webp';
import { InkWash } from '@/components/InkWash';
import { DrawingWordChoiceButtons } from '@/features/drawing/components/DrawingWordChoiceButtons';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';

export function DrawbluffWordSelectTask({
  options,
  disabled,
  chooseKey,
}: {
  readonly options: readonly string[];
  readonly disabled: boolean;
  readonly chooseKey: Parameters<typeof DrawingWordChoiceButtons>[0]['chooseKey'];
}) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={<RoomTaskHeading icon={<InkWash src={book} />} title="选一个题目来画" />}
      inset="wide"
      testId={TESTIDS.drawbluffWordSelectTask}
      footer={null}
    >
      <div className="drawbluff-selection">
        <DrawingWordChoiceButtons
          choices={options}
          disabled={disabled}
          chooseKey={chooseKey}
          testId={TESTIDS.drawbluffWordChoice}
        />
        <p className="drawbluff-selection-note">
          选完后同时开画
          <InkWash src={paint} />
        </p>
      </div>
    </RoomTaskFrame>
  );
}
