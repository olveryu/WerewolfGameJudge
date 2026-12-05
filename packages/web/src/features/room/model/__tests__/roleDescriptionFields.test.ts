import { toRoleDescriptionFields } from '../roleDescriptionFields';

describe('toRoleDescriptionFields', () => {
  it('orders sections by the shared table whatever order the source object lists them in', () => {
    const fields = toRoleDescriptionFields({
      winCondition: '赢',
      special: '特',
      restriction: '限',
      trigger: '触',
      passive: '被',
      skill: '技',
    });
    expect(fields.map((field) => field.label)).toEqual([
      '主动技能',
      '被动特性',
      '触发效果',
      '限制条件',
      '特殊规则',
      '胜利条件',
    ]);
  });

  it('skips missing and empty sections', () => {
    const fields = toRoleDescriptionFields({ skill: '', passive: '被动', winCondition: '赢' });
    expect(fields.map((field) => field.content)).toEqual(['被动', '赢']);
  });

  it('marks the limits as a warning and the win condition as a success', () => {
    const fields = toRoleDescriptionFields({ skill: '技', restriction: '限', winCondition: '赢' });
    expect(fields.map((field) => field.tone)).toEqual(['default', 'warning', 'success']);
  });

  it('places the first-night section last, after the win condition', () => {
    const fields = toRoleDescriptionFields({ firstNight: '夜', winCondition: '赢' });
    expect(fields.map((field) => [field.label, field.icon, field.tone])).toEqual([
      ['胜利条件', 'trophy-outline', 'success'],
      ['首夜信息', 'moon-outline', 'default'],
    ]);
  });
});
