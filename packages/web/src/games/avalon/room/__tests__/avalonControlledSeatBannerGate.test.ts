import { readFileSync } from 'fs';
import { join } from 'path';

import { createControlledSeatModel } from '@/features/room/model/createControlledSeatModel';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

function takeoverModel(controlledSeat: number | null) {
  return createControlledSeatModel({
    controlledSeat,
    seatSource: seatSource([seatViewModel(0), seatViewModel(1, { isBot: true })]),
    release: () => undefined,
    gameName: 'Avalon',
  });
}

describe('avalon takeover menu', () => {
  it('pins the factory wiring in the shell factory', () => {
    const adapter = readFileSync(join(__dirname, '../avalonRoomAdapter.ts'), 'utf8');
    expect(adapter).toMatch(
      /createControlledSeatModel\(\{\s*controlledSeat: input\.controlledSeat,/,
    );
  });

  it('reports no controlled seat while no takeover is active', () => {
    expect(takeoverModel(null)).toBeNull();
  });

  it('keeps release available while a takeover is active', () => {
    const model = takeoverModel(1);
    expect(model).toMatchObject({ seat: 1 });
    expect(typeof model?.onRelease).toBe('function');
  });
});
