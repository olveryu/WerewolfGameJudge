import { getPreviewGame, previewCatalogue, previewGames, roomScenes } from './previewGames';

export type Scene = ReturnType<typeof previewCatalogue>[number] & {
  thumbnail: string;
  phase: string;
  surface: string | null;
};

const comparisons = new Map([
  ['大厅', ['lobby', 'unseated']],
  ['配置', ['config']],
  ['规则', ['guide']],
  ['身份', ['identity', 'word-card', 'fib-card', 'hand']],
  ['结算', ['ended', 'dawn']],
  ['复盘', ['review']],
  ['分享房间', ['invite']],
]);

const preparation = [
  'lobby',
  'unseated',
  'seated',
  'assigned',
  'ready',
  'viewing',
  'dealing',
  'teams',
  'preparing',
  'preparationFailed',
  'packs',
  'identity',
  'invite',
];
const endings = [
  'ended',
  'dawn',
  'tie',
  'void',
  'review',
  'history',
  'night-info',
  'review-access',
];

function category(item: Scene) {
  if (item.scene.startsWith('night-')) return '首夜技能';
  if (item.scene === 'sheriff') return '竞选';
  if (['review', 'night-info', 'review-access', 'history'].includes(item.scene))
    return '复盘与授权';
  if (['config', 'guide'].includes(item.scene)) return '配置与规则';
  if (item.surface) return '菜单与弹窗';
  return '常用流程';
}

/** Keep comparison and keyboard order identical to the visible rows. */
export function galleryView(
  scenes: readonly Scene[],
  group: string,
  tab: string,
  search: string,
  saved: string[],
  recent: string[],
) {
  const terms = search.trim().toLowerCase().split(/\s+/);
  const single = previewGames.find((game) => game.id === group);
  const rows = new Map<string, Scene[]>();
  const list = (items: Scene[], title: string, tabs: string[] = []) => {
    rows.set('', items);
    return { title, tabs, rows };
  };
  if (search.trim()) {
    return list(
      scenes.filter((item) => {
        const text =
          `${getPreviewGame(item.group).label} ${item.group} ${item.label} ${item.scene}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
      '搜索结果',
    );
  }
  if (group === 'compare') {
    const keys = comparisons.get(tab || '大厅');
    if (!keys) throw new Error(`未知对比分类：${tab}`);
    return list(
      scenes.filter(
        (item) =>
          !getPreviewGame(item.group).product &&
          (keys.includes(item.scene) ||
            (item.group === 'toolbox' && (!tab || tab === '大厅') && item.scene === 'preparing')),
      ),
      `按场景对比 · ${tab || '大厅'}`,
      [...comparisons.keys()],
    );
  }
  if (!single) {
    const keys = group === 'saved' ? saved : recent;
    const items = keys.flatMap((key) => scenes.filter((item) => item.thumbnail === key));
    return list(items, group === 'saved' ? '我的收藏' : '最近浏览');
  }
  const items = scenes.filter((item) => item.group === group);
  if (single.product) return list(items, single.label);
  const tabs = ['常用流程', '首夜技能', '竞选', '复盘与授权', '菜单与弹窗', '配置与规则'].filter(
    (name) => items.some((item) => category(item) === name),
  );
  if (tab && tab !== '常用流程')
    return list(
      items.filter((item) => category(item) === tab),
      single.label,
      tabs,
    );
  const ordered = (ids: string[]) => ids.flatMap((id) => items.filter((item) => item.scene === id));
  const playing = items.filter(
    (item) =>
      category(item) === '常用流程' &&
      !preparation.includes(item.scene) &&
      !endings.includes(item.scene),
  );
  if (group === 'werewolf') {
    const order = ['wolf', 'vote', 'witch', 'hunter', 'seer'];
    playing.sort((a, b) => order.indexOf(a.scene) - order.indexOf(b.scene));
  }
  if (group === 'storyrelay')
    playing.sort((a, b) => Number(b.scene === 'opening') - Number(a.scene === 'opening'));
  const sections: [string, Scene[]][] = [
    ['开局准备', ordered(preparation)],
    [group === 'werewolf' ? '首夜行动' : '游戏进行中', playing],
    ['结算与复盘', ordered(endings)],
  ];
  for (const [title, entries] of sections) if (entries.length) rows.set(title, entries);
  return { title: single.label, tabs, rows };
}

/** Include room subviews without turning them into synthetic engine phases. */
export function galleryScenes(): Scene[] {
  const base = previewCatalogue();
  const extras = roomScenes();
  const entries = [...base, ...extras];
  for (const game of previewGames) {
    if (game.product) continue;
    const start = base.find((item) => item.group === game.id);
    if (!start) throw new Error(`没有游戏场景：${game.id}`);
    for (const [scene, label] of [
      ['config', '创建配置'],
      ['guide', '图鉴规则'],
    ] as const) {
      const url = new URL(start.link, location.origin);
      if (scene === 'guide') url.searchParams.set('surface', scene);
      else url.searchParams.set('page', scene);
      entries.push({ group: game.id, scene, label, link: url.pathname + url.search, room: false });
    }
  }
  const keys = new Set<string>();
  return entries.map((entry) => {
    const key = `${encodeURIComponent(entry.group)}/${encodeURIComponent(entry.scene)}`;
    if (keys.has(key)) throw new Error(`重复的预览场景：${key}`);
    keys.add(key);
    const params = new URL(entry.link, location.origin).searchParams;
    const phase = params.get('phase');
    if (!phase) throw new Error(`预览场景缺少阶段：${key}`);
    return {
      ...entry,
      phase,
      surface: params.get('surface'),
      thumbnail: `/preview/shots/${key}.jpg`,
    };
  });
}
