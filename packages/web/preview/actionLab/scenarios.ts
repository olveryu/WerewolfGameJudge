/** Fictional steps for the room action comparison. No engine runs; every variant plays the same data. */

export interface LabNotice {
  readonly title: string;
  readonly text: string;
}

export interface LabPickSeatAction {
  readonly kind: 'pickSeat';
  readonly key: string;
  readonly label: string;
  readonly eligible: readonly number[];
}

export interface LabDirectAction {
  readonly kind: 'direct';
  readonly key: string;
  readonly label: string;
  /** Declining the step: variants with a key hierarchy draw it as the quieter key. */
  readonly quiet?: boolean;
}

export interface LabViewAction {
  readonly kind: 'view';
  readonly key: string;
  readonly label: string;
  readonly content: LabNotice;
}

export type LabAction = LabPickSeatAction | LabDirectAction | LabViewAction;

export interface LabScenario {
  readonly id: string;
  readonly label: string;
  readonly context: string;
  readonly progress: string | null;
  readonly stepTitle: string;
  /** The status sentence above the seats. */
  readonly instruction: string;
  readonly actions: readonly LabAction[];
  /** The action that belongs to host management rather than to the viewer's role. */
  readonly hostTaskKey: string | null;
  readonly isHost: boolean;
  readonly isLobby: boolean;
  /** Private information shown after a submitted action, when the step has any. */
  readonly describeResult: (action: LabAction, seat: number | null) => LabNotice | null;
}

export const LAB_SEAT_COUNT = 12;
export const LAB_OWN_SEAT = 1;

const ALL_SEATS = Array.from({ length: LAB_SEAT_COUNT }, (_, index) => index + 1);
const OTHER_SEATS = ALL_SEATS.filter((seat) => seat !== LAB_OWN_SEAT);
const ATTACKED_SEAT = 3;

const noResult = () => null;

export const labScenarios: readonly LabScenario[] = [
  {
    id: 'seer',
    label: '预言家：选一个人',
    context: '夜晚',
    progress: '第2步 / 共4步',
    stepTitle: '预言家行动',
    instruction: '请选择要查验的玩家',
    actions: [{ kind: 'pickSeat', key: 'check', label: '查验', eligible: OTHER_SEATS }],
    hostTaskKey: null,
    isHost: false,
    isLobby: false,
    describeResult: (_action, seat) =>
      seat === null ? null : { title: '查验结果', text: `${seat}号是好人` },
  },
  {
    id: 'guard',
    label: '守卫：选人或不用技能',
    context: '夜晚',
    progress: '第4步 / 共4步',
    stepTitle: '守卫行动',
    instruction: '请选择要守护的玩家，如不使用请点击「不用技能」',
    actions: [
      { kind: 'pickSeat', key: 'guard', label: '守护', eligible: ALL_SEATS },
      { kind: 'direct', key: 'skip', label: '不用技能', quiet: true },
    ],
    hostTaskKey: null,
    isHost: false,
    isLobby: false,
    describeResult: noResult,
  },
  {
    id: 'witch',
    label: '女巫：解药、毒药或不用',
    context: '夜晚',
    progress: '第3步 / 共4步',
    stepTitle: '女巫行动',
    instruction: `${ATTACKED_SEAT}号被狼人袭击`,
    actions: [
      { kind: 'direct', key: 'save', label: `对${ATTACKED_SEAT}号用解药` },
      {
        kind: 'pickSeat',
        key: 'poison',
        label: '用毒药',
        eligible: OTHER_SEATS.filter((seat) => seat !== ATTACKED_SEAT),
      },
      { kind: 'direct', key: 'skip', label: '不用技能', quiet: true },
    ],
    hostTaskKey: null,
    isHost: false,
    isLobby: false,
    describeResult: noResult,
  },
  {
    id: 'hunter',
    label: '猎人：查看信息',
    context: '夜晚',
    progress: '第4步 / 共4步',
    stepTitle: '猎人行动',
    instruction: '请点击「查看开枪状态」',
    actions: [
      {
        kind: 'view',
        key: 'status',
        label: '查看开枪状态',
        content: { title: '开枪状态', text: '你可以开枪' },
      },
    ],
    hostTaskKey: null,
    isHost: false,
    isLobby: false,
    describeResult: noResult,
  },
  {
    id: 'waiting',
    label: '没轮到你：等待狼人',
    context: '夜晚',
    progress: '第1步 / 共4步',
    stepTitle: '狼人行动',
    instruction: '正在等待 狼人 行动',
    actions: [],
    hostTaskKey: null,
    isHost: false,
    isLobby: false,
    describeResult: noResult,
  },
  {
    id: 'host-lobby',
    label: '房主：座位已满，分配角色',
    context: '待开局',
    progress: null,
    stepTitle: '开局准备',
    instruction: '座位已满，可以分配角色',
    actions: [{ kind: 'direct', key: 'assign', label: '分配角色' }],
    hostTaskKey: 'assign',
    isHost: true,
    isLobby: true,
    describeResult: noResult,
  },
];

export function getLabScenario(id: string): LabScenario {
  const scenario = labScenarios.find((candidate) => candidate.id === id);
  if (scenario === undefined) throw new Error(`Unknown action lab scenario: ${id}`);
  return scenario;
}

/** The step's one seat-picking action; the fictional steps never declare two. */
export function findPickSeatAction(scenario: LabScenario): LabPickSeatAction | null {
  return (
    scenario.actions.find((action): action is LabPickSeatAction => action.kind === 'pickSeat') ??
    null
  );
}

/** The sentence a variant prints for an action, with its target when it has one. */
export function describeAction(action: LabAction, seat: number | null): string {
  return seat === null ? action.label : `${action.label} ${seat}号`;
}

/** Entries every viewer can open outside their turn; the lab only names them. */
export function listUtilityLabels(scenario: LabScenario): readonly string[] {
  return [
    ...(scenario.isLobby ? [] : ['查看身份']),
    '本局配置',
    '手册',
    ...(scenario.isLobby ? ['分享房间'] : []),
  ];
}

export const LAB_HOST_TOOL_LABELS: readonly string[] = ['音乐设置', '重新开始'];
