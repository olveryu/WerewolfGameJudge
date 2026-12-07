import { buildRoomHeaderModel } from '../buildRoomHeaderModel';

describe('buildRoomHeaderModel', () => {
  const onBack = () => undefined;
  const onTitlePress = () => undefined;
  const onTitleLongPress = () => undefined;
  const onUserActionPress = () => undefined;
  const user = { id: 'u1', avatarUrl: null };

  it('passes handlers through and sums the gacha balances', () => {
    const header = buildRoomHeaderModel({
      onBack,
      onTitlePress,
      onTitleLongPress,
      user,
      gachaStatus: { normalPacks: 3, goldenPacks: 2 },
      onUserActionPress,
    });
    expect(header.back).toEqual({ onClick: onBack });
    expect(header.onTitlePress).toBe(onTitlePress);
    expect(header.onTitleLongPress).toBe(onTitleLongPress);
    expect(header.userAction).toEqual({ user, packCount: 5, onPress: onUserActionPress });
  });

  it('passes a room back submit key through unchanged', () => {
    const back = { key: 'leave', label: '离开房间', action: () => Promise.resolve() };
    const header = buildRoomHeaderModel({
      onBack: back,
      onTitlePress,
      onTitleLongPress,
      user,
      gachaStatus: null,
      onUserActionPress,
    });
    expect(header.back).toEqual({ submit: back });
  });

  it('reports a null pack count while the gacha balance is unknown', () => {
    for (const gachaStatus of [null, undefined]) {
      const header = buildRoomHeaderModel({
        onBack,
        onTitlePress,
        onTitleLongPress,
        user: null,
        gachaStatus,
        onUserActionPress,
      });
      expect(header.userAction?.packCount).toBeNull();
      expect(header.userAction?.user).toBeNull();
    }
  });
});
