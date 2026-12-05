/**
 * announcements — What's New modal content config
 *
 * Each version maps to one announcement. On app launch, if MMKV-stored lastSeenVersion
 * does not equal current APP_VERSION and the current version has an entry, show once.
 * Add an entry here on each new release. Only describe user-visible changes.
 */

/** Single What's New announcement entry. */
interface Announcement {
  /** Modal title (e.g. "v2.5.0 更新内容") */
  title: string;
  /** Update item list; each is a one-sentence description of a user-visible change */
  items: string[];
}

/** Announcements keyed by version. Key format matches APP_VERSION: `v{major}.{minor}.{patch}` */
export const ANNOUNCEMENTS: Record<string, Announcement> = {
  'v3.1.0': {
    title: 'v3.1.0 更新内容',
    items: [
      '扭蛋机换成卡包：每局结束送 1 个普通卡包，一包 5 张，可以一包一包撕开连着开',
      '旧的抽奖券已自动换成卡包：每 5 张 1 包，不足 5 张也算 1 包',
      '狼人杀 MVP 奖励调整：6–9 人局送 1 个黄金卡包，10 人及以上送 2 个',
    ],
  },
  'v3.0.0': {
    title: 'v3.0.0 更新内容',
    items: [
      '全新夜间流程重构，狼人、阿瓦隆、希特勒等游戏的操作与确认更清晰',
      '房间底部统一为卡牌式操作与信息入口，规则、复盘、设置和主持更好找',
      '暗夜角色技能、夜间提示和复盘记录升级，复杂局的状态一目了然',
      '阿瓦隆与希特勒新增匿名投票、公开结果和信息轨迹',
      '狼人、希特勒及其他游戏角色头像全面焕新',
      '断线重连、画面恢复和弱网操作稳定性全面提升',
    ],
  },
  'v2.9.0': {
    title: 'v2.9.0 更新内容',
    items: [
      '新增狼女孩板子，12 人特色局，首夜表白与狼伴侣玩法',
      '你画我猜计分升级，画手按猜中节奏得分、全员猜中不得分，词库新增 10 类',
      '夜报全新改版，浅色档案式呈现，分享带进度提示',
      '警长选举与复盘统一为面板呈现，底部流程只属房主',
      '建房设置统一改版，规则单独成步、配置自动记住',
      '房间连接重构，断线重连更稳',
      '语音播报期间锁定操作，流程不再抢跑',
    ],
  },
  'v2.8.0': {
    title: 'v2.8.0 更新内容',
    items: [
      '新增阿瓦隆，组队远征与刺杀对决开局',
      '新增经典你画我猜，轮流绘画猜词',
      '首页全新游戏库，选游戏更快更直观',
      '房间提示升级，下一步与等待进度一目了然',
      '阿瓦隆新增对局记录，按任务回看全程',
      '卧底与瞎掰王流程升级，先看身份再开局',
    ],
  },
  'v2.7.0': {
    title: 'v2.7.0 更新内容',
    items: [
      '新增你画我猜接龙，支持 4–20 人轮流画画、猜词',
      '你画我猜接龙支持自定义出题、画册逐项揭晓和自由回看',
      '新增瞎掰王，支持多人真假词义对决',
      '瞎掰王支持词语拼音、观战和返回大厅',
      '等级成长取消上限，新增高阶称号',
      '个人资料新增阵营分布统计',
      '断线重连与房间恢复体验提升',
      '角色翻牌与图鉴改用完整头像',
    ],
  },
  'v2.6.0': {
    title: 'v2.6.0 更新内容',
    items: [
      '新增游戏规则设置（如女巫能否自救）',
      '新增 5 首背景音乐，音乐设置列表支持滚动',
      '登录过期自动跳转重新登录',
      '切后台/息屏自动管理屏幕亮度',
      '座位装饰退场更省电，降低发热',
      '座位高亮升级为独立高亮环',
      '微信头像上传与离线检测修复',
    ],
  },
  'v2.5.0': {
    title: 'v2.5.0 更新内容',
    items: [
      '新增隐狼角色及隐狼乌鸦板子',
      '每日登录赠送 1 次金色扭蛋机会',
      '微信小程序登录体验全面优化',
      '修复头像框玩家座位高亮不显示',
      '弱网环境连接稳定性提升',
      '座位动画流畅度大幅优化',
    ],
  },
  'v2.4.0': {
    title: 'v2.4.0 更新内容',
    items: [
      '公告弹窗改版，新增板子推荐和反馈入口',
      '扭蛋奖励随机化，新增概率公示',
      '最近房间卡片 UI 焕新',
      '修复座位点击误触和音频播放稳定性',
      '动画流畅度优化',
    ],
  },
  'v2.3.0': {
    title: 'v2.3.0 更新内容',
    items: [
      '新增意见反馈入口，遇到问题可直接提交，开发者第一时间处理',
      '修复丘比特殉情链在特定板子中未正确触发的严重 Bug',
      '大幅优化错误提示，操作失败时给出具体原因而非笼统报错',
      '扭蛋系统稳定性加固，杜绝网络波动导致重复扣券',
      '全面重构底层通信架构，大幅提升流畅度和断线恢复速度',
      '音频初始化失败时自动提示并可手动恢复',
    ],
  },
  'v2.2.0': {
    title: 'v2.2.0 更新内容',
    items: [
      '新增角色图鉴 + 板子攻略，一站式查阅所有角色技能和板子策略',
      '新增 72 件外观装饰（头像框/座位装饰/座位宠物）+ 入场动画',
      '新增扭蛋概率公示，角色揭示特效可在资料卡预览',
      '优化国内访问速度，修复装饰品断线重连后未同步',
    ],
  },
  'v2.1.0': {
    title: 'v2.1.0 更新内容',
    items: [
      '网络不稳定时自动重试，减少操作失败',
      '断线后可手动点击重连',
      '微信小程序登录失败时显示明确提示',
    ],
  },
  'v2.0.0': {
    title: 'v2.0 更新内容',
    items: ['新增扭蛋抽奖 + 外观装饰系统', '支持微信小程序登录', '修复安卓微信音频无法自动播放'],
  },
  'v1.0.0': {
    title: 'v1.0 首发',
    items: [
      '支持 12 人标准局，含预女猎白守混血等经典角色',
      '语音播报自动裁判，无需人工主持',
      '支持自定义板子 + 预设模板一键开局',
      '微信扫码加入房间',
    ],
  },
};

/** Developer WeChat ID, shown fixed at announcement footer */
export const DEVELOPER_WECHAT_ID = 'olveryu';

/** All versions in descending order (latest first), for AnnouncementModal paging */
export const ANNOUNCEMENT_VERSIONS = Object.keys(ANNOUNCEMENTS);
