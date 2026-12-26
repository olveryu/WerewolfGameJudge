import './UiGallery.css';

import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';

import approveImage from '@/assets/avalon-vote/approve.webp';
import rejectImage from '@/assets/avalon-vote/reject.webp';
import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { makeBuiltinAvatarUrl, pickHandDrawnAvatarUrls } from '@/components/avatar/avatarSources';
import { Badge, type BadgeTone } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { Chip, type ChipTone } from '@/components/Chip';
import { ChoiceCard } from '@/components/ChoiceCard';
import { DecisionDialog } from '@/components/DecisionDialog';
import { Disclosure } from '@/components/Disclosure';
import { FactionChip } from '@/components/FactionChip';
import { IconButton } from '@/components/IconButton';
import { IonIcon } from '@/components/icons/IonIcon';
import { IndeterminateProgressBar } from '@/components/IndeterminateProgressBar';
import { InfoSheet } from '@/components/InfoSheet';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { NumPad } from '@/components/NumPad';
import { OptionRow } from '@/components/OptionRow';
import { PanelDialog } from '@/components/PanelDialog';
import { PickerSheet } from '@/components/PickerSheet';
import { Radio } from '@/components/Radio';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SeatDot } from '@/components/SeatDot';
import { LabeledSelect, Select, type SelectOption } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { Stepper } from '@/components/Stepper';
import { Switch } from '@/components/Switch';
import { SegmentedChoice, TabList, type TabListProps, TabPanel, Tabs } from '@/components/Tabs';
import { TextArea } from '@/components/TextArea';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { DrawingReactionChips } from '@/features/drawing/components/DrawingReactionChips';
import {
  DRAWING_REACTION_TYPES,
  type DrawingReaction,
} from '@/features/drawing/model/drawingReactions';
import { RoomPlayerPickDialog } from '@/features/room/components/RoomPlayerPickList';
import { GAME_ACCOUNT_STATS_SECTIONS } from '@/games/catalog';
import { TESTIDS } from '@/testids';
import IconAdd from '~icons/ion/add';
import IconSettings from '~icons/ion/settings-outline';

import { GALLERY_OVERLAY_KEYS } from './galleryCases';

const BUTTON_VARIANTS = [
  'primary',
  'secondary',
  'danger',
  'danger-outline',
  'ghost',
  'outline',
  'soft',
  'text',
] as const;
const BUTTON_SIZES = ['xs', 'sm', 'md', 'lg'] as const;
const BADGE_TONES: readonly BadgeTone[] = [
  'wolf',
  'god',
  'villager',
  'third',
  'muted',
  'success',
  'warning',
  'danger',
];
const CHIP_TONES: readonly ChipTone[] = ['wolf', 'god', 'villager', 'third', 'neutral', 'success'];
const GALLERY_FACTIONS: readonly SelectOption<string>[] = [
  { value: 'all', label: '全部 · 51' },
  { value: 'god', label: '神职 · 20' },
  { value: 'wolf', label: '狼人 · 14' },
  { value: 'third', label: '第三方 · 9' },
];
/** The drop-down with covers: the statistics game sheet's first three rows (real cover art). */
const GALLERY_GAME_OPTIONS: readonly SelectOption<string>[] = GAME_ACCOUNT_STATS_SECTIONS.slice(
  0,
  3,
).map((section) => ({ value: section.gameType, label: section.displayName, media: section.media }));
/** The plain drop-down's two rows, for the resting, placeholder and disabled states. */
const GALLERY_CHOICES: readonly SelectOption<string>[] = [
  { value: 'a', label: '选项一' },
  { value: 'b', label: '选项二' },
];
/** Fixed user ids, so every fallback avatar draws the same tint on every run. */
const AVATAR_SEEDS = ['gallery-a', 'gallery-b', 'gallery-c'] as const;
/** One avatar of every source: fallback (no avatar), generated (common, rare), hand-drawn portrait. */
const AVATAR_SOURCES: readonly (string | null)[] = [
  null,
  makeBuiltinAvatarUrl('genC-gallery'),
  makeBuiltinAvatarUrl('genR-gallery'),
  ...pickHandDrawnAvatarUrls(1),
];
const AVATAR_SIZES = [24, 48, 80] as const;

/** The gallery frames the strip alone; reveal its sample panel when keyboard focus enters it. */
function GalleryTabs({ initial, ...list }: TabListProps & { readonly initial: string }) {
  const [value, setValue] = useState(initial);
  const [focused, setFocused] = useState(false);
  const selected = list.items.find((item) => item.value === value);
  if (!selected) throw new Error(`Unknown gallery tab: ${value}`);
  return (
    <Tabs value={value} onValueChange={setValue}>
      <TabList {...list} />
      <div
        className={focused ? undefined : 'visually-hidden'}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <TabPanel value={value}>{selected.label} · 页签内容示例</TabPanel>
      </div>
    </Tabs>
  );
}

/** The drop-down's states: resting (fill and fitted), placeholder, disabled, and with covers. */
function GallerySelects() {
  const id = useId();
  const [choice, setChoice] = useState('b');
  const [empty, setEmpty] = useState<string | null>(null);
  const [faction, setFaction] = useState('god');
  const secondGame = GALLERY_GAME_OPTIONS[1];
  if (secondGame === undefined) {
    throw new Error('[FAIL-FAST] The gallery needs three statistics games');
  }
  const [game, setGame] = useState(secondGame.value);
  const field = (key: string) => ({ id: `${id}-${key}`, labelId: `${id}-${key}-label` });
  return (
    <>
      <label htmlFor={field('rest').id} id={field('rest').labelId}>
        选择
      </label>
      <Select
        {...field('rest')}
        name="gallery-choice"
        title="选择选项"
        options={GALLERY_CHOICES}
        value={choice}
        onChange={setChoice}
      />
      <label htmlFor={field('empty').id} id={field('empty').labelId}>
        占位
      </label>
      <Select
        {...field('empty')}
        name="gallery-empty"
        title="选择选项"
        placeholder="请选择"
        options={GALLERY_CHOICES}
        value={empty}
        onChange={setEmpty}
      />
      <label htmlFor={field('disabled').id} id={field('disabled').labelId}>
        禁用
      </label>
      <Select
        {...field('disabled')}
        name="gallery-disabled"
        title="选择选项"
        options={GALLERY_CHOICES}
        value="b"
        disabled
        onChange={setChoice}
      />
      <label htmlFor={field('media').id} id={field('media').labelId}>
        游戏
      </label>
      <Select
        {...field('media')}
        name="gallery-game"
        title="选择游戏"
        options={GALLERY_GAME_OPTIONS}
        value={game}
        onChange={setGame}
        data-testid={TESTIDS.uiGallerySelectMedia}
      />
      <LabeledSelect
        label="阵营"
        name="gallery-faction"
        options={GALLERY_FACTIONS}
        value={faction}
        onChange={setFaction}
      />
    </>
  );
}

/**
 * Every shared component in every variant, size and state, drawn from fixed data with no
 * backend: the page the visual gate (`e2e/visual`) screenshots block by block. Each block is a
 * `TESTIDS.uiGalleryBlock` section, so a change to one component shows up in that block's image.
 * Hover and focus are produced by the real pointer and keyboard in the spec, on the
 * `interaction` block's targets, so no component carries a test-only state hook.
 */
/** The overlay classes (docs/DESIGN.md「浮层」), each opened from one key in the overlay block. */
type GalleryOverlay = (typeof GALLERY_OVERLAY_KEYS)[number]['overlay'];

const GALLERY_SEATS = ['阿青', '小周', '老王', '若溪'].map((displayName, seat) => ({
  seat,
  displayName,
  isSelf: seat === 0,
  tag: null,
  isPreselected: false,
  disabledReason: null,
}));

/** The picker sample's choices: a real multi-select so the sheet shows a live pick. */
function GalleryFilterChips() {
  const [picked, setPicked] = useState<readonly string[]>(['神职']);
  return (
    <div className="ui-gallery-row">
      {['神职', '狼人', '平民', '第三方'].map((label) => (
        <Chip
          key={label}
          pressed={picked.includes(label)}
          onClick={() =>
            setPicked((current) =>
              current.includes(label)
                ? current.filter((item) => item !== label)
                : [...current, label],
            )
          }
        >
          {label}
        </Chip>
      ))}
    </div>
  );
}

/** Every surface is controlled, so closing plays its exit as it does in the app. */
function GalleryOverlayView({
  overlay: value,
  onClose,
}: {
  readonly overlay: GalleryOverlay | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(value);
  const overlay = shown.content;
  if (overlay === null) return null;
  const presence = { open: shown.open, onExitComplete: shown.onExitComplete };
  switch (overlay) {
    case 'decision':
      return (
        <DecisionDialog
          logName="UiGalleryDecisionDialog"
          {...presence}
          onClose={onClose}
          title="确认离开房间？"
          subtitle="离开后本局座位会让给其他玩家。"
          testId={TESTIDS.uiGalleryOverlay(overlay)}
          actions={{
            kind: 'keys',
            keys: {
              kind: 'confirm',
              size: 'md',
              danger: true,
              dismiss: { label: '取消', onPress: onClose },
              confirm: { label: '离开', onPress: onClose },
            },
          }}
        >
          {null}
        </DecisionDialog>
      );
    case 'decision-icon':
      return (
        <RoomPlayerPickDialog
          {...presence}
          title="本局 MVP"
          titleIcon={{ name: 'trophy-outline', tone: 'warning' }}
          hint="选出本局表现最好的玩家"
          mode={{ kind: 'single' }}
          initialSelection={[]}
          players={GALLERY_SEATS}
          confirmLabel="确认评选"
          cancelLabel="暂不评选"
          closeLabel="关闭评选"
          confirmKey={() => ({
            key: 'gallery-mvp',
            label: '确认评选',
            action: () => {
              onClose();
              return Promise.resolve();
            },
          })}
          onClose={onClose}
          testIds={{
            modal: TESTIDS.uiGalleryOverlay(overlay),
            row: (seat) => `gallery-seat-${seat}`,
          }}
        />
      );
    case 'picker':
      return (
        <PickerSheet
          {...presence}
          title="筛选角色"
          onClose={onClose}
          header={{ description: '可多选', closeLabel: null }}
          testId={TESTIDS.uiGalleryOverlay(overlay)}
          confirm={{
            label: '确认',
            disabled: false,
            press: { onPress: onClose },
            secondary: { label: '清除筛选', onClick: onClose },
          }}
        >
          <GalleryFilterChips />
        </PickerSheet>
      );
    case 'info':
    case 'info-tall':
      return (
        <InfoSheet
          {...presence}
          title={overlay === 'info' ? '轨道规则' : '概率公示'}
          onClose={onClose}
          height={overlay === 'info' ? 'fit' : 'expandable'}
          header={{ description: null, closeLabel: '关闭' }}
          testId={TESTIDS.uiGalleryOverlay(overlay)}
        >
          <p>看完就关：没有确认键，点外面、按 Esc 或点关闭键都能关闭；手机上贴底时也能下滑关闭。</p>
        </InfoSheet>
      );
    case 'panel':
      return (
        <PanelDialog
          height="expandable"
          unsavedChanges={null}
          {...presence}
          title="公告与反馈"
          onClose={onClose}
          testId={TESTIDS.uiGalleryOverlay(overlay)}
          footer={<Button onClick={onClose}>提交</Button>}
        >
          <p>长内容：手机上从四分之三屏打开、上拉到满屏，宽屏是卡片；标题与底栏固定，中间滚动。</p>
        </PanelDialog>
      );
  }
}

export function UiGallery() {
  const [params] = useSearchParams();
  const [code, setCode] = useState('12');
  const [overlay, setOverlay] = useState<GalleryOverlay | null>(() => {
    const id = params.get('overlay');
    if (id === null) return null;
    const entry = GALLERY_OVERLAY_KEYS.find((key) => key.overlay === id);
    if (!entry) throw new Error(`Unknown gallery overlay: ${id}`);
    return entry.overlay;
  });
  const keys = useKeyGroup('陈列页');
  return (
    <KeyGroupProvider group={keys}>
      <main className="ui-gallery" data-testid={TESTIDS.uiGalleryRoot}>
        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('screen-header')}>
          <ScreenHeader title="陈列页" parentPath="/" />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('button')}>
          {BUTTON_VARIANTS.map((variant) => (
            <div key={variant} className="ui-gallery-row">
              {BUTTON_SIZES.map((size) =>
                // Narrowed per branch: only the `secondary` variant admits `pressed` (ButtonProps).
                variant === 'secondary' ? (
                  <Button key={size} variant="secondary" size={size}>
                    {variant}
                  </Button>
                ) : (
                  <Button key={size} variant={variant} size={size}>
                    {variant}
                  </Button>
                ),
              )}
            </div>
          ))}
          <div className="ui-gallery-row">
            <Button disabled>disabled</Button>
            <Button look={KeyLook.busy}>loading</Button>
            <Button variant="secondary" disabled>
              disabled
            </Button>
          </div>
          <div className="ui-gallery-row">
            <Button variant="secondary" cell="regular">
              cell regular
            </Button>
            <Button variant="ghost" cell="dense">
              <IonIcon name="document-text-outline" />
              本局复盘
            </Button>
            <span className="ui-gallery-cell-stacked">
              <Button variant="ghost" cell="dense">
                <IonIcon name="options-outline" />
                本局配置
              </Button>
            </span>
          </div>
          <Button fullWidth>fullWidth</Button>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('interaction')}>
          <div className="ui-gallery-row">
            <Button data-testid={TESTIDS.uiGalleryTarget('button-primary')}>主操作</Button>
            <Button variant="secondary" data-testid={TESTIDS.uiGalleryTarget('button-secondary')}>
              次操作
            </Button>
            <IconButton
              label="设置"
              icon={<IconSettings aria-hidden />}
              data-testid={TESTIDS.uiGalleryTarget('icon-button')}
            />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('icon-button')}>
          <div className="ui-gallery-row">
            <IconButton label="添加" icon={<IconAdd aria-hidden />} />
            <IconButton label="设置" icon={<IconSettings aria-hidden />} />
            <IconButton label="添加" icon={<IconAdd aria-hidden />} disabled />
          </div>
          <div className="ui-gallery-row">
            <IconButton label="小" size="sm" icon={<IconAdd aria-hidden />} />
            <IconButton label="大" size="lg" icon={<IconAdd aria-hidden />} />
            <IconButton label="开启" active icon={<IconSettings aria-hidden />} />
            <IconButton label="纯图标" variant="plain" icon={<IconSettings aria-hidden />} />
            <IconButton
              label="纯图标禁用"
              variant="plain"
              disabled
              icon={<IconAdd aria-hidden />}
            />
          </div>
          <div className="ui-gallery-row ui-gallery-media">
            <IconButton label="关闭" variant="on-media" icon={<IconAdd aria-hidden />} />
            <Spinner label="加载中" size="sm" tone="inverse" />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('switch')}>
          <div className="ui-gallery-row">
            <Switch aria-label="关" defaultChecked={false} />
            <Switch aria-label="开" defaultChecked />
            <Switch aria-label="警示" tone="warning" defaultChecked />
            <Switch aria-label="禁用" disabled />
            <Switch aria-label="禁用开" disabled defaultChecked />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('choice-card')}>
          <div className="ui-gallery-row">
            <ChoiceCard
              label="赞成"
              imageSrc={approveImage}
              isSelected
              disabled={false}
              testId={TESTIDS.uiGalleryChoice('selected')}
              onClick={() => {}}
            />
            <ChoiceCard
              label="反对"
              imageSrc={rejectImage}
              isSelected={false}
              disabled={false}
              testId={TESTIDS.uiGalleryChoice('unselected')}
              onClick={() => {}}
            />
            <ChoiceCard
              label="禁用"
              imageSrc={rejectImage}
              disabled
              testId={TESTIDS.uiGalleryChoice('disabled')}
              onClick={() => {}}
            />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('badge')}>
          <div className="ui-gallery-row">
            {BADGE_TONES.map((tone) => (
              <Badge key={tone} tone={tone}>
                {tone}
              </Badge>
            ))}
          </div>
          <div className="ui-gallery-row">
            <FactionChip label="预言家" tone="god" size="md" />
            <FactionChip label="平民×4" tone="villager" onPress={() => {}} showChevron />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('chip')}>
          <div className="ui-gallery-row">
            <Chip pressed onClick={() => {}} data-testid={TESTIDS.uiGalleryTarget('chip-selected')}>
              全部
            </Chip>
            <Chip pressed={false} onClick={() => {}}>
              经典
            </Chip>
            <Chip pressed={false} disabled onClick={() => {}}>
              禁用
            </Chip>
            <Chip onClick={() => {}}>动作</Chip>
          </div>
          {[false, true].map((pressed) => (
            <div key={String(pressed)} className="ui-gallery-row">
              {CHIP_TONES.map((tone) => (
                <Chip key={tone} tone={tone} pressed={pressed} onClick={() => {}}>
                  {tone}
                </Chip>
              ))}
            </div>
          ))}
          {/* Hue chips, as the reaction group: at rest, then each hue sent with the others flat. */}
          {[null, ...DRAWING_REACTION_TYPES].map((sent: DrawingReaction | null) => (
            <DrawingReactionChips
              key={sent ?? 'rest'}
              size="regular"
              choices={DRAWING_REACTION_TYPES.map((kind) => ({
                kind,
                selected: kind === sent,
                press: { onClick: () => {}, disabled: sent !== null },
              }))}
            />
          ))}
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('option-row')}>
          <div className="ui-gallery-list">
            <OptionRow label="全部类别" count="（128）" selected onPress={() => {}} />
            <OptionRow label="动物" count="（12）" selected={false} onPress={() => {}} />
            <OptionRow label="陈列页" to="/__bench/ui" showCheck={false} />
          </div>
        </section>

        {/* The dense workspace's metrics (DESIGN.md density), as the admin console draws them. */}
        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('density')}>
          <div className="ui-gallery-compact">
            <div className="ui-gallery-row">
              <Button>主操作</Button>
              <Button variant="secondary">次操作</Button>
              <Button variant="danger-outline">拒绝</Button>
              <Button variant="text">详情</Button>
            </div>
            <div className="ui-gallery-row">
              <Button size="sm">补词</Button>
              <Button variant="secondary" size="sm">
                全部类别
              </Button>
              <Button variant="danger-outline" size="sm">
                批量拒绝
              </Button>
              <IconButton label="设置" icon={<IconSettings aria-hidden />} />
              <Chip pressed onClick={() => {}}>
                全部
              </Chip>
            </div>
            <TextField aria-label="搜索" type="search" placeholder="搜索昵称" />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('tabs')}>
          <GalleryTabs
            initial="wolf"
            label="分段页签"
            variant="segmented"
            items={[
              { value: 'wolf', label: '角色' },
              { value: 'god', label: '板子' },
            ]}
          />
          <GalleryTabs
            initial="god"
            label="下划线页签"
            variant="underline"
            items={[
              { value: 'wolf', label: '狼人', tone: 'wolf' },
              { value: 'god', label: '神职', tone: 'god' },
              { value: 'villager', label: '平民', tone: 'villager' },
              { value: 'third', label: '第三方', tone: 'third' },
            ]}
          />
          <GalleryTabs
            initial="all"
            label="滚动页签"
            variant="underline"
            layout="scroll"
            testId={TESTIDS.uiGalleryScrollTabs}
            items={[
              {
                value: 'all',
                label: '全部',
                testId: TESTIDS.uiGalleryTarget('tab-scroll-selected'),
              },
              {
                value: 'classic',
                label: '经典',
                testId: TESTIDS.uiGalleryTarget('tab-scroll-unselected'),
              },
              { value: 'advanced', label: '进阶板子' },
              { value: 'party', label: '娱乐板子' },
              { value: 'third', label: '第三方板子' },
              { value: 'beginner', label: '新手推荐' },
              { value: 'custom', label: '自定义板子' },
              { value: 'saved', label: '我的收藏' },
            ]}
          />
          <SegmentedChoice
            label="分段单选"
            value="60"
            options={[
              { value: '60', label: '60 帧' },
              { value: '30', label: '30 帧' },
            ]}
            onValueChange={() => {}}
          />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('stepper')}>
          <Stepper
            label="人数"
            entry={{ kind: 'text', value: '8', onChangeText: () => {}, readOnly: false }}
            decrementKey={{ disabled: false, onClick: () => {} }}
            incrementKey={{ disabled: false, onClick: () => {} }}
            testId="gallery-stepper-text"
            decrementTestId="gallery-stepper-text-dec"
            incrementTestId="gallery-stepper-text-inc"
          />
          <Stepper
            label="平民"
            entry={{ kind: 'readonly', value: 0 }}
            decrementKey={{ disabled: true, onClick: () => {} }}
            incrementKey={{ disabled: false, onClick: () => {} }}
            testId="gallery-stepper-readonly"
            decrementTestId="gallery-stepper-readonly-dec"
            incrementTestId="gallery-stepper-readonly-inc"
          />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('seat-dot')}>
          <div className="ui-gallery-row">
            <SeatDot seat={0} />
            <SeatDot seat={1} size="sm" />
            <SeatDot seat={2} emphasis="leader" />
            <SeatDot seat={3} emphasis="filled" />
            <SeatDot seat={4} withdrawn stateLabel="已退水" />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('avatar')}>
          <div className="ui-gallery-avatars">
            {AVATAR_SEEDS.map((seed) => (
              <Avatar key={seed} userId={seed} avatarUrl={null} size={48} />
            ))}
          </div>
          <div className="ui-gallery-avatars">
            {AVATAR_SOURCES.map((avatarUrl) => (
              <Avatar
                key={avatarUrl ?? 'fallback'}
                userId="gallery-a"
                avatarUrl={avatarUrl}
                size={48}
              />
            ))}
          </div>
          <div className="ui-gallery-avatars">
            {AVATAR_SIZES.map((size) => (
              <Avatar
                key={size}
                userId="gallery-b"
                avatarUrl={AVATAR_SOURCES[1] ?? null}
                size={size}
              />
            ))}
            {/* `fill` in a sized host, and in a concentric box (border plus padding as its inset). */}
            <span className="ui-gallery-avatar-host">
              <Avatar userId="gallery-c" avatarUrl={AVATAR_SOURCES[3] ?? null} size="fill" />
            </span>
            <span className={`ui-gallery-avatar-box ${AVATAR_CONCENTRIC_CLASS}`}>
              <Avatar userId="gallery-c" avatarUrl={AVATAR_SOURCES[3] ?? null} size="fill" />
            </span>
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('progress')}>
          <div className="ui-gallery-row">
            <Spinner label="加载中" size="sm" />
            <Spinner label="加载中" />
            <Spinner label="加载中" size="lg" />
          </div>
          <IndeterminateProgressBar />
          <IndeterminateProgressBar tone="error" />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('num-pad')}>
          <NumPad value={code} onValueChange={setCode} maxLength={4} />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('text-field')}>
          <TextField aria-label="文本" placeholder="请输入" />
          <TextField aria-label="已填" defaultValue="狼人杀" />
          <TextField aria-label="错误" defaultValue="8" invalid />
          <TextField aria-label="禁用" defaultValue="禁用" disabled />
          <TextField aria-label="密码" type="password" defaultValue="secret" reveal />
          <TextField aria-label="搜索" type="search" placeholder="搜索角色" />
          <TextArea aria-label="多行" rows={2} defaultValue="多行文本" />
          <TextArea
            aria-label="行内笔记"
            height="auto"
            tone="quiet"
            rows={1}
            defaultValue="行内笔记"
          />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('select')}>
          <GallerySelects />
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('check-radio')}>
          <div className="ui-gallery-row">
            <Checkbox aria-label="未选" />
            <Checkbox aria-label="已选" defaultChecked />
            <Checkbox aria-label="禁用" disabled />
            <Checkbox aria-label="禁用已选" disabled defaultChecked />
            <Radio aria-label="未选单选" name="gallery-radio" />
            <Radio aria-label="已选单选" name="gallery-radio" defaultChecked />
            <Radio aria-label="小号单选" size="sm" name="gallery-radio-sm" defaultChecked />
            <Radio aria-label="禁用单选" disabled />
          </div>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('disclosure')}>
          <Disclosure variant="ruled" label="好人" gist="查验找狼，守住神职" tone="good">
            <p>预言家每晚查验一人，女巫保留解药。</p>
          </Disclosure>
          <Disclosure variant="ruled" label="狼人" gist={null} tone="evil">
            <p>首夜刀神职，白天悍跳预言家。</p>
          </Disclosure>
          <Disclosure
            variant="panel"
            label="上一段"
            defaultOpen={false}
            tail="很久很久以前，村子里住着一位老猎人。他每天清晨上山，傍晚回家。"
          >
            <p>很久很久以前，村子里住着一位老猎人。他每天清晨上山，傍晚回家。</p>
          </Disclosure>
          <Disclosure variant="panel" label="参考" defaultOpen tail={null}>
            <p>第 1 轮：红队 3-1-4，蓝队 2-4-1。</p>
          </Disclosure>
          {['预女猎白', '狼王守卫'].map((board) => (
            <Disclosure
              key={board}
              variant="header"
              header={(isOpen) => (isOpen ? board : `${board} · 12人`)}
              defaultOpen={false}
              name="ui-gallery-boards"
              testId={null}
            >
              <p>预言家、女巫、猎人、白痴，4 狼 4 民。</p>
            </Disclosure>
          ))}
          <Disclosure variant="plain" label="查看趋势数据">
            <TextField
              aria-label="方案名"
              defaultValue="12 人标准局"
              data-testid={TESTIDS.uiGalleryTarget('disclosure-field')}
            />
          </Disclosure>
        </section>

        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('overlay')}>
          <div className="ui-gallery-row">
            {GALLERY_OVERLAY_KEYS.map((key) => (
              <Button
                key={key.overlay}
                variant="secondary"
                size="sm"
                data-testid={TESTIDS.uiGalleryTarget(`overlay-${key.overlay}`)}
                onClick={() => setOverlay(key.overlay)}
              >
                {key.label}
              </Button>
            ))}
          </div>
        </section>
        {/* A two-team game's sides (Decrypto): the team segmented control and a team card's link fold. */}
        <section className="ui-gallery-block" data-testid={TESTIDS.uiGalleryBlock('team-tones')}>
          <GalleryTabs
            initial="blue"
            label="队伍分段页签"
            variant="segmented"
            items={[
              { value: 'blue', label: '蓝队 · 我方', tone: 'teamA' },
              { value: 'purple', label: '紫队', tone: 'teamB' },
            ]}
          />
          <Disclosure variant="link" label="看每条线索对错" defaultOpen={false} tone="teamA">
            <p>第 1 条 黑白键 · 猜 4 · 正确 4</p>
          </Disclosure>
          <Disclosure variant="link" label="看每条线索对错" defaultOpen={false} tone="teamB">
            <p>第 1 条 岩浆 · 猜 3 · 正确 3</p>
          </Disclosure>
        </section>
        <GalleryOverlayView overlay={overlay} onClose={() => setOverlay(null)} />
      </main>
    </KeyGroupProvider>
  );
}
