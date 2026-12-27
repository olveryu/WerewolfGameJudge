import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { expect, test } from 'vitest';

import { renderReview } from './visual-review.mjs';

function example(t) {
  const root = mkdtempSync(join(tmpdir(), 'visual-review-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const state = {
    provider: 'preview',
    group: 'example',
    scene: 'config',
    recipe: 'settings',
    recipeVersion: 1,
    checkpoint: 'open',
    actor: 'guest',
    seat: null,
    targetSeat: null,
    project: 'chromium',
    width: 1,
    height: 3,
    textPercent: 100,
  };
  const side = (reference) => ({ state, source: { kind: 'historical', reference } });
  const item = {
    pair: { version: 1, purpose: 'archive', left: side('before'), right: side('after') },
    title: 'Example',
    left: { image: 'left.png' },
    right: { image: 'right.png' },
  };
  const image = new PNG({ width: 1, height: 3 });
  image.data.fill(255);
  for (const name of ['left.png', 'right.png'])
    writeFileSync(join(root, name), PNG.sync.write(image));
  const file = join(root, 'input.json');
  function render(items = [item]) {
    writeFileSync(file, JSON.stringify(items));
    return renderReview(file);
  }
  return { root, image, item, render };
}

test('reports changes outside a half-open crop even when the text matches and one tree is missing', (t) => {
  const { root, image, item, render } = example(t);
  item.crop = [0, 2];
  item.left.text = item.right.text = 'same';
  item.left.buttons = [{ name: 'Open', disabled: false }];
  image.data[8] = 0;
  writeFileSync(join(root, 'right.png'), PNG.sync.write(image));
  const html = render();
  expect(html).toContain('文字相同 / 像素变化 · y=2–2 / 限定语义未知');
  expect(html).toContain('变化超出摘要');
  item.crop = [2, 3];
  expect(render()).not.toContain('变化超出摘要');
});

test('isolates semantic changes, embeds local originals and treats all displayed values as text', (t) => {
  const { root, item, render } = example(t);
  item.title = item.note = item.left.text = '</script><b>&{{hash}}';
  item.left.buttons = [{ name: '<b>Before', disabled: false }];
  item.right.buttons = [{ name: 'After', disabled: false }];
  const html = render();
  expect(html).toContain('文字未知 / 像素相同 / 限定语义变化');
  expect(html).toContain('&lt;/script&gt;&lt;b&gt;&amp;{{hash}}');
  expect(html).toContain('&lt;b&gt;Before');
  expect(html).not.toContain(root);
  expect(html.match(/data:image\/png;base64,/g)).toHaveLength(2);
});

test('rejects duplicate keys, incompatible sources, paths, links and mismatched images', (t) => {
  const { root, item, render } = example(t);
  expect(() => render([item, item])).toThrow(/Duplicate/);
  item.pair.purpose = 'revision';
  expect(() => render()).toThrow(/captures/);
  item.pair.purpose = 'archive';
  item.pair.right.source.reference = 'before';
  expect(() => render()).toThrow(/distinct historical/);
  item.pair.right.source.reference = 'after';
  symlinkSync('left.png', join(root, 'link.png'));
  for (const image of ['../left.png', '/left.png', 'https://example.invalid/a.png', 'link.png']) {
    item.left.image = image;
    expect(() => render()).toThrow();
  }
  item.left.image = 'left.png';
  item.pair.left.state.height = 4;
  expect(() => render()).toThrow(/dimensions/);
});
