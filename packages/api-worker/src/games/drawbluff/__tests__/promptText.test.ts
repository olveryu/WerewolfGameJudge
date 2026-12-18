/** A prompt's display text keeps Chinese punctuation; its key and ID fold every width variant. */
import { describe, expect, it } from 'vitest';

import { getDrawbluffWordId, parseDrawbluffPrompt, toChinesePunctuation } from '../promptText';

describe('Drawbluff prompt text', () => {
  it.each([
    ['我爸去蹦迪,第二天拄着拐去上班', '我爸去蹦迪，第二天拄着拐去上班'],
    ['如果我是圣诞老人你会爱我吗?', '如果我是圣诞老人你会爱我吗？'],
    ['好吃?!再来一碗', '好吃？！再来一碗'],
    ['老板说:明天放假;骗你的', '老板说：明天放假；骗你的'],
    ['(小声)老板来了', '（小声）老板来了'],
    ['我(真的)没偷吃', '我（真的）没偷吃'],
    ['女友cos圣诞老人,被求婚', '女友cos圣诞老人，被求婚'],
    ['音箱battle,大妈赢了', '音箱battle，大妈赢了'],
    ['等等......我的裤子', '等等……我的裤子'],
    ['我想想...算了', '我想想…算了'],
    ['喵~喵~', '喵～喵～'],
    ['吃了一碗(rice)', '吃了一碗（rice）'],
    ['好 , 吧', '好 ， 吧'],
  ])('restores Chinese punctuation in %s', (raw, text) => {
    expect(parseDrawbluffPrompt(raw)).toEqual({ text, key: raw });
  });

  it.each([
    '广场舞大妈音箱battle!',
    '我在打cos,battle',
    'Hello, world!',
    'Hello (world)',
    '他说OK?',
    '等等..走',
    '点点点....',
  ])('keeps half-width punctuation outside Chinese context in %s', (raw) => {
    expect(parseDrawbluffPrompt(raw).text).toBe(raw);
  });

  it('folds full-width input to the key and restores the same display text', () => {
    const fullWidth = parseDrawbluffPrompt('我爸去蹦迪，第二天拄着拐去上班');
    expect(fullWidth).toEqual(parseDrawbluffPrompt('我爸去蹦迪,第二天拄着拐去上班'));
    expect(parseDrawbluffPrompt('ＷｉＦｉ密码是什么？').text).toBe('WiFi密码是什么？');
  });

  it('is idempotent on its own output', () => {
    for (const raw of ['好吃?!再来一碗', '(小声)老板来了', '等等......我的裤子', '喵~喵~']) {
      const { text } = parseDrawbluffPrompt(raw);
      expect(toChinesePunctuation(parseDrawbluffPrompt(text).key)).toBe(text);
    }
  });

  it('keeps the ID every published prompt already has, for either punctuation width', async () => {
    // A prompt published on 2026-12-17 with a folded comma; its row ID must not move.
    const publishedId =
      'drawbluff:8dea632619856b34c890321af17d021681ff099aae33c2b93928d99b3d321e5a';
    expect(await getDrawbluffWordId('我爸去蹦迪,第二天拄着拐去上班')).toBe(publishedId);
    expect(await getDrawbluffWordId('我爸去蹦迪，第二天拄着拐去上班')).toBe(publishedId);
    expect(await getDrawbluffWordId('  我爸去蹦迪，第二天拄着拐去上班 ')).toBe(publishedId);
  });

  it.each(['等了３天终于等到你', '等了3天终于等到你'])(
    'rejects Arabic digits after folding in %s',
    (raw) => {
      expect(() => parseDrawbluffPrompt(raw)).toThrow('阿拉伯数字');
    },
  );

  it('rejects control characters and lengths outside 2–32', () => {
    expect(() => parseDrawbluffPrompt('老板\u0007来了')).toThrow('控制字符');
    expect(() => parseDrawbluffPrompt('憋')).toThrow();
    expect(parseDrawbluffPrompt('憋屁').text).toBe('憋屁');
    expect(() => parseDrawbluffPrompt('长'.repeat(33))).toThrow();
    expect(parseDrawbluffPrompt('长'.repeat(32)).key).toHaveLength(32);
  });
});
