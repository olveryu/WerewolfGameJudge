import {
  getAllRoleIds,
  getRoleDisplayName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { GAME_WORD_GAMES } from '@game-judge/game-engine/product/wordSupply';

import {
  gameConfigCreatePath,
  gameGuidePath,
  gamePickerPath,
  gamePickerTierPath,
} from '@/features/navigation/model/gamePaths';
import { GAME_MODE_OPTIONS } from '@/games/catalog';
import {
  GALLERY_OVERLAY_KEYS,
  GALLERY_RANKING_CASES,
  GALLERY_ROOM_MENU_BLOCKS,
} from '@/routes/bench/galleryCases';

interface UiScene {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly role?: RoleId;
}

function scene(id: string, label: string, path = '/'): UiScene {
  return { id, label, path };
}

/** Stable links to production pages and deliberately selected states within a page. */
export const uiGroups = [
  {
    id: 'ui-home',
    label: '首页与账号',
    phases: [
      scene('home', '应用首页'),
      scene('announcement', '版本公告'),
      scene('join', '加入房间'),
      scene('create', '创建游戏', gamePickerPath('create')),
      scene('guides', '选择游戏图鉴', gamePickerPath('guide')),
      ...GAME_MODE_OPTIONS.map(({ gameType, displayName }) =>
        scene(`config-${gameType}`, `${displayName} · 创建配置`, gameConfigCreatePath(gameType)),
      ),
      ...GAME_MODE_OPTIONS.map(({ gameType, displayName }) =>
        scene(`guide-${gameType}`, `${displayName} · 图鉴规则`, gameGuidePath(gameType, null)),
      ),
      scene('main', '主游戏', gamePickerTierPath('create', 'main')),
      scene('mini', '小游戏', gamePickerTierPath('create', 'mini')),
      scene('login', '登录'),
      scene('signup', '邮箱注册'),
      scene('settings', '设置与个人资料', '/settings'),
      scene('guest', '游客设置', '/settings'),
      scene('music', '音乐设置', '/settings/music'),
      scene('stats', '我的战绩', '/settings/stats'),
      scene('history', '历史对局', '/settings/stats'),
      scene('appearance', '外观', '/appearance'),
      scene('collection', '收藏', '/unlocks'),
      scene('packs', '卡包', '/gacha'),
      scene('shards', '碎片兑换', '/shard-exchange'),
    ],
  },
  {
    id: 'ui-components',
    label: '公共组件与弹窗',
    phases: [
      scene('controls', '控件、确认框、抽屉与弹窗', '/__bench/ui'),
      ...GALLERY_OVERLAY_KEYS.map(({ overlay, label }) =>
        scene(`overlay-${overlay}`, `弹窗 · ${label}`, `/__bench/ui?overlay=${overlay}`),
      ),
      scene('scene', '座位装饰', '/__bench/scene'),
      ...GALLERY_RANKING_CASES.map((id) =>
        scene(`ranking-${id}`, `排名 · ${id}`, `/__bench/ui/ranking?case=${id}`),
      ),
      scene('decrypto-hud', '解码战状态栏', '/__bench/ui/stage-hud/decrypto'),
      scene(
        'decrypto-urgent',
        '菜单 · 机器人紧急提醒示例',
        '/__bench/ui/stage-hud/decrypto?urgent=1',
      ),
      scene('decrypto-takeover', '解码战 · 接管座位', '/__bench/ui/stage-hud/decrypto?takeover=1'),
      scene('spotmatch-hud', '一眼成对状态栏', '/__bench/ui/stage-hud/spotmatch'),
      scene(
        'spotmatch-success',
        '一眼成对 · 成功',
        '/__bench/ui/stage-hud/spotmatch?feedback=success',
      ),
      scene(
        'spotmatch-wrong',
        '一眼成对 · 误点锁定',
        '/__bench/ui/stage-hud/spotmatch?feedback=wrong',
      ),
      scene(
        'spotmatch-longest',
        '一眼成对 · 最长昵称',
        '/__bench/ui/stage-hud/spotmatch?feedback=longest',
      ),
      scene('pack-result', '开包结果', '/__bench/gacha-result'),
      ...GALLERY_ROOM_MENU_BLOCKS.map((menu) =>
        scene(`menu-${menu}`, `房间菜单 · ${menu}`, `/__bench/ui/room-menu?menu=${menu}&open=1`),
      ),
    ],
  },
  {
    id: 'ui-states',
    label: '异常与空状态',
    phases: [
      scene('loading', '加载中'),
      scene('failure', '加载失败'),
      scene('offline', '断线重连'),
      scene('maintenance', '系统维护'),
      scene('empty', '空历史记录', '/settings/stats'),
      scene('readonly', '无编辑权限 · 游客外观', '/appearance'),
    ],
  },
  {
    id: 'ui-admin',
    label: '管理后台',
    phases: [
      scene('admin-login', '后台登录', '/admin'),
      scene('overview', '概览', '/admin'),
      scene('users', '用户', '/admin/users'),
      scene('rooms', '房间与诊断', '/admin/rooms'),
      scene('system', '系统维护设置', '/admin/maintenance'),
      scene('growth', '增长', '/admin/growth'),
      scene('performance', '性能', '/admin/performance'),
      scene('traffic', '请求额度', '/admin/traffic'),
      scene('traffic-analysis', '路由分析', '/admin/traffic?view=analysis'),
      scene('do', 'DO 用量', '/admin/do'),
      scene('d1', 'D1 用量', '/admin/d1'),
      scene('r2', 'R2 月用量', '/admin/r2'),
      scene('r2-day', 'R2 近 24 小时', '/admin/r2?range=24h'),
      scene('ai', 'AI 用量', '/admin/ai'),
      scene('words', '词库入口', '/admin/words'),
      ...GAME_WORD_GAMES.flatMap((game) => [
        scene(`words-${game}`, `词库 · ${game}`, `/admin/words/${game}`),
        scene(`agents-${game}`, `投稿代理 · ${game}`, `/admin/agents/${game}`),
      ]),
    ],
  },
  {
    id: 'ui-roles',
    label: '狼人杀角色卡与技能',
    phases: getAllRoleIds().map((role) => ({
      ...scene(`role-${role}`, getRoleDisplayName(role), gameGuidePath('werewolf', null)),
      role,
    })),
  },
];

export const uiScenes = uiGroups.flatMap((group) => group.phases);
