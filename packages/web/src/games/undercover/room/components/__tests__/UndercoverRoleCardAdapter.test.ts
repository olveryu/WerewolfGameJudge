/**
 * UndercoverRoleCardAdapter — BoardInfo 角色介绍（批：BoardInfo 角色预览）。
 * 文案来源是规则数据（undercover/rules.ts），本测试把 adapter 的三份文案钉成
 * 字面值防漂移；与规则页原文的一致性由 QA/评审在改文案时双向核对。
 */
import { getRevealArt } from '../../../assets/revealArt';
import { getRolePortrait } from '../../../assets/roleAvatars';
import { isUndercoverRole, toUndercoverRoleIntro } from '../UndercoverRoleCardAdapter';

describe('toUndercoverRoleIntro', () => {
  it('builds the civilian introduction with rules-page copy', () => {
    expect(toUndercoverRoleIntro('civilian')).toEqual({
      background: getRevealArt().background,
      face: { kind: 'role', portrait: getRolePortrait('civilian'), details: [], news: null },
      role: {
        name: '平民',
        description: [
          {
            label: '角色说明',
            content: '与其他平民拿到相同的词，词卡不显示所属阵营。找出拿到不同词语的玩家。',
          },
          {
            label: '胜利条件',
            content: '没有存活白板，且卧底全部出局。',
            tone: 'success',
            drawing: 'seal',
          },
        ],
      },
    });
  });

  it('builds the undercover introduction with rules-page copy', () => {
    expect(toUndercoverRoleIntro('undercover')).toEqual({
      background: getRevealArt().background,
      face: { kind: 'role', portrait: getRolePortrait('undercover'), details: [], news: null },
      role: {
        name: '卧底',
        description: [
          {
            label: '角色说明',
            content:
              '拿到与平民相关但不同的词，词卡同样不显示所属阵营。通过描述判断局势，避免被投出。',
          },
          {
            label: '胜利条件',
            content: '没有存活白板，且存活卧底人数不少于存活平民人数。',
            tone: 'success',
            drawing: 'seal',
          },
        ],
      },
    });
  });

  it('builds the blank introduction with rules-page copy', () => {
    expect(toUndercoverRoleIntro('blank')).toEqual({
      background: getRevealArt().background,
      face: { kind: 'role', portrait: getRolePortrait('blank'), details: [], news: null },
      role: {
        name: '白板',
        description: [
          {
            label: '角色说明',
            content: '没有词语，但知道自己是白板。根据其他人的描述寻找线索，争取留到最后。',
          },
          {
            label: '胜利条件',
            content: '白板存活且场上只剩 2 人时，白板独赢。白板仍在且超过 2 人时，继续游戏。',
            tone: 'success',
            drawing: 'seal',
          },
        ],
      },
    });
  });
});

describe('isUndercoverRole', () => {
  it('accepts the three role ids and rejects anything else', () => {
    expect(isUndercoverRole('civilian')).toBe(true);
    expect(isUndercoverRole('undercover')).toBe(true);
    expect(isUndercoverRole('blank')).toBe(true);
    expect(isUndercoverRole('fibber')).toBe(false);
    expect(isUndercoverRole('')).toBe(false);
  });
});
