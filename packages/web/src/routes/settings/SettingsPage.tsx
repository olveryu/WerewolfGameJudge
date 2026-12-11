import './SettingsPage.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  type ReactNode,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { toast } from '@/components/AppToaster';
import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { pickHandDrawnAvatarUrls } from '@/components/avatar/avatarSources';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { KeySpec, SubmitKey } from '@/components/keyPress';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { packBadgeText } from '@/components/packBadgeCount';
import { useDeclareUnsavedChanges } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { Select } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { Switch } from '@/components/Switch';
import { SegmentedChoice } from '@/components/Tabs';
import { TextField } from '@/components/TextField';
import { DEVELOPER_WECHAT_ID } from '@/config/announcements';
import { APP_VERSION } from '@/config/version';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import {
  refreshSavedProfile,
  useChangePassword,
  useUpdateProfile,
} from '@/features/account/accountMutations';
import { useUserStatsQuery } from '@/features/account/queries/useUserStatsQuery';
import { syncActiveRoomProfile } from '@/features/account/syncActiveRoomProfile';
import { useSignOut } from '@/features/auth/authMutations';
import { COLLECTION_PREVIEW_NOTICE } from '@/features/auth/guestPolicy';
import { LoginOptions } from '@/features/auth/LoginDialog';
import { requestLogin } from '@/features/auth/loginRequests';
import { countUnopenedPacks } from '@/features/gacha/model/unopenedPacks';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { RoomProfilePatch } from '@/features/room/model/RoomAccountCapability';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import { clearRecentRooms } from '@/features/room/services/recentRooms';
import { displaySettings } from '@/features/settings/displaySettings';
import { isExpectedStorageError } from '@/features/settings/services/userSettingsStorage';
import {
  type ClientGameAccountStatsSection,
  DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE,
  GAME_ACCOUNT_STATS_SECTIONS,
} from '@/games/catalog';
import { useActiveRoomAccount } from '@/games/clientModules';
import { resolveResidentDecorations, wearsFrame } from '@/scene/residentDecorations';
import type { SceneFrameRate } from '@/scene/stage';
import { TESTIDS } from '@/testids';
import { showPrompt } from '@/utils/alert';
import { showDestructiveAlert, showErrorToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { getUserFacingMessage, isExpectedError, translateReasonCode } from '@/utils/errorUtils';
import { createLogger } from '@/utils/logger';
import { isMiniProgram } from '@/utils/miniProgram';
import IconCameraOutline from '~icons/ion/camera-outline';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconColorPaletteOutline from '~icons/ion/color-palette-outline';
import IconCopyOutline from '~icons/ion/copy-outline';
import IconGiftOutline from '~icons/ion/gift-outline';
import IconInformationCircleOutline from '~icons/ion/information-circle-outline';
import IconKeyOutline from '~icons/ion/key-outline';
import IconLinkOutline from '~icons/ion/link-outline';
import IconLockClosed from '~icons/ion/lock-closed';
import IconLogOutOutline from '~icons/ion/log-out-outline';
import IconMailOutline from '~icons/ion/mail-outline';
import IconPencil from '~icons/ion/pencil';
import IconPersonOutline from '~icons/ion/person-outline';
import IconShirtOutline from '~icons/ion/shirt-outline';
import IconSparklesOutline from '~icons/ion/sparkles-outline';
import IconStatsChartOutline from '~icons/ion/stats-chart-outline';
import IconSwapHorizontalOutline from '~icons/ion/swap-horizontal-outline';

import { GrowthXpBar, UnlocksEntry } from './GrowthSection';

const settingsLog = createLogger('Settings');
/** The account card's requests: one at a time (useKeyGroup). */
type AccountKey = 'name' | 'bindExisting' | 'bindNew' | 'bindEmail' | 'switch' | 'logOut';

/** The statistics section of a game; the drop-down offers only the catalog's sections. */
function accountStatsSection(gameType: string): ClientGameAccountStatsSection {
  const section = GAME_ACCOUNT_STATS_SECTIONS.find((candidate) => candidate.gameType === gameType);
  if (section === undefined) {
    throw new Error(`[FAIL-FAST] Missing account statistics section for ${gameType}`);
  }
  return section;
}

/** Characters in the longest game name: the drop-down keeps that width whichever game is picked. */
const STATS_GAME_NAME_LENGTH = Math.max(
  ...GAME_ACCOUNT_STATS_SECTIONS.map((section) => Array.from(section.displayName).length),
);

function accountKey(key: AccountKey, label: string, action: () => Promise<unknown>): SubmitKey {
  return { key, label, action };
}
const MIN_PASSWORD_LENGTH = 6;
const FRAME_RATE_OPTIONS = [
  { value: '60', label: '60 帧', frameRate: 60 },
  { value: '30', label: '30 帧', frameRate: 30 },
] as const satisfies readonly { value: string; label: string; frameRate: SceneFrameRate }[];

/** The appearance page, kept in the room when settings was opened from one. */
function useAppearancePath(): string {
  const { roomCode } = useParams();
  return roomCode === undefined ? '/appearance' : `/appearance/${roomCode}`;
}

interface EntryBodyProps {
  readonly icon: ReactNode;
  readonly label: string;
  readonly hint?: string;
  /** Shown before the chevron (a badge). */
  readonly trailing?: ReactNode;
}

/** The content of a settings list row: icon, label with an optional hint, trailing, chevron. */
function EntryBody({ icon, label, hint, trailing }: EntryBodyProps) {
  return (
    <>
      <span className="settings-entry-icon">{icon}</span>
      <span className="settings-entry-text">
        <span>{label}</span>
        {hint !== undefined && <span className="settings-entry-hint">{hint}</span>}
      </span>
      {trailing}
      <IconChevronForward className="settings-entry-chevron" aria-hidden />
    </>
  );
}

/** A settings list row that opens another page. */
function LinkEntry({ to, ...body }: EntryBodyProps & { readonly to: string }) {
  return (
    <Link className="settings-entry" data-press to={to}>
      <EntryBody {...body} />
    </Link>
  );
}

interface ActionEntryProps extends EntryBodyProps {
  /** The row's key: a submit key of the account group, or an open key. */
  readonly press: KeySpec;
  /** `danger` paints the row in the error colour (sign out). */
  readonly tone?: 'danger';
  /** `data-testid` of the row's key. */
  readonly testId?: string;
}

/** A settings list row that runs an action. */
function ActionEntry({ press, tone, testId, ...body }: ActionEntryProps) {
  return (
    // The slot is the list's row (it takes the hairline); the Pressable fills it.
    <div className="settings-entry-slot">
      <Pressable pressFeedback="face" fullWidth {...press} data-tone={tone} data-testid={testId}>
        <span className="settings-entry">
          <EntryBody {...body} />
        </span>
      </Pressable>
    </div>
  );
}

/** Gacha entry with the unopened-pack badge, kept in the room when settings was opened from one. */
function GachaEntry() {
  const { roomCode } = useParams();
  const { data: gachaStatus } = useGachaStatusQuery();
  const badgeText = packBadgeText(gachaStatus ? countUnopenedPacks(gachaStatus) : 0);
  return (
    <LinkEntry
      to={roomCode === undefined ? '/gacha' : `/gacha/${roomCode}`}
      icon={<IconGiftOutline aria-hidden />}
      label="卡包"
      trailing={badgeText !== null && <span className="settings-entry-badge">{badgeText}</span>}
    />
  );
}

/** Number of portraits shown in the anonymous-user preview strip. */
const PREVIEW_STRIP_COUNT = 4;
/** Evenly spaced avatars for the anonymous-user preview strip. */
const PREVIEW_STRIP_AVATAR_URLS = pickHandDrawnAvatarUrls(PREVIEW_STRIP_COUNT);

/** Anonymous-user collection preview. */
function AvatarTeaser() {
  const appearancePath = useAppearancePath();
  return (
    <div className="settings-teaser">
      <div className="settings-teaser-strip" aria-hidden>
        {PREVIEW_STRIP_AVATAR_URLS.map((url) => (
          <span key={url} className="settings-teaser-item">
            <Avatar userId={url} avatarUrl={url} size="fill" />
          </span>
        ))}
        <span className={`settings-teaser-lock ${AVATAR_CONCENTRIC_CLASS}`}>
          <IconLockClosed aria-hidden />
        </span>
      </div>
      <p className="settings-teaser-text">{COLLECTION_PREVIEW_NOTICE}</p>
      <Link className="settings-teaser-link" to={appearancePath}>
        浏览全部头像 ›
      </Link>
    </div>
  );
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const changePassword = useChangePassword();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const keys = useKeyGroup('修改密码');
  // In the room's user settings panel, a password being typed keeps the panel from closing unasked.
  useDeclareUnsavedChanges('修改密码', {
    isDirty: oldPassword !== '' || newPassword !== '' || confirmPassword !== '',
    isSubmitting: keys.holds('any'),
  });

  const submit = async () => {
    if (!oldPassword) return setError('请输入旧密码');
    if (!newPassword) return setError('请输入新密码');
    if (newPassword.length < MIN_PASSWORD_LENGTH) return setError('新密码至少 6 个字符');
    if (newPassword !== confirmPassword) return setError('两次输入的新密码不一致');
    if (newPassword === oldPassword) return setError('新密码不能与旧密码相同');
    setError(null);
    try {
      await changePassword.mutateAsync({ oldPassword, newPassword });
      toast.success('密码已修改');
      onDone();
    } catch (caught: unknown) {
      settingsLog.warn('Change password failed', {}, caught);
      setError(getUserFacingMessage(caught));
    }
  };
  const changeKey: SubmitKey = { key: 'change', label: '确认修改', action: submit };

  return (
    <KeyGroupProvider group={keys}>
      <form className="settings-form" onSubmit={keys.form(changeKey).onSubmit}>
        <DraftFieldset legend="修改密码">
          <TextField
            type="password"
            placeholder="旧密码"
            autoComplete="current-password"
            value={oldPassword}
            onChange={(event) => setOldPassword(event.target.value)}
          />
          <TextField
            type="password"
            placeholder="新密码（至少 6 位）"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
          <TextField
            type="password"
            placeholder="确认新密码"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </DraftFieldset>
        {error && <p className="settings-error">{error}</p>}
        <div className="settings-row-actions">
          {/* 取消 leaves the form: it waits with the form while the change runs. */}
          <DraftFieldset legend="取消修改密码">
            <Button variant="secondary" onClick={onDone}>
              取消
            </Button>
          </DraftFieldset>
          <Button type="submit" submit={changeKey}>
            确认修改
          </Button>
        </div>
      </form>
    </KeyGroupProvider>
  );
}

function AccountSection({ user }: { user: User }) {
  const { refreshUser } = useAuthContext();
  const updateProfile = useUpdateProfile();
  const { data: growthStats } = useUserStatsQuery();
  const appearancePath = useAppearancePath();
  const signOut = useSignOut();
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [selectedStatsGame, setSelectedStatsGame] = useState<GameType>(
    DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE,
  );
  const selectedStatsSection = accountStatsSection(selectedStatsGame);
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const inMiniProgram = isMiniProgram();
  const activeRoom = useActiveRoomAccount();
  const isInRoom = activeRoom.phase !== 'idle';
  const { canSwitchAccount } = activeRoom;
  const keys = useKeyGroup('账户');

  /** Pushes a saved profile change into the active room; warns and returns false on failure. */
  const syncRoomProfile = async (patch: RoomProfilePatch) => {
    const synced = await syncActiveRoomProfile(activeRoom, patch);
    if (!synced) toast.warning('资料已保存，房间内同步失败');
    return synced;
  };

  // Binding an email upgrades the guest in place; the room still shows the guest profile.
  const wasAnonymous = useRef(user.isAnonymous);
  const syncUpgradedProfile = useEffectEvent(() => {
    settingsLog.info('Anonymous→email upgrade detected, syncing profile to the room');
    void syncRoomProfile({
      displayName: user.displayName ?? undefined,
      avatarUrl: user.avatarUrl ?? undefined,
    });
  });
  useEffect(() => {
    if (wasAnonymous.current && !user.isAnonymous) syncUpgradedProfile();
    wasAnonymous.current = user.isAnonymous;
  }, [user.isAnonymous]);

  const saveName = async (value: string) => {
    const displayName = value.trim();
    if (!displayName) {
      toast.warning('请输入名字');
      return;
    }
    try {
      await updateProfile.mutateAsync({ displayName });
      const refreshed = await refreshSavedProfile(refreshUser);
      const roomSynced = await syncRoomProfile({ displayName });
      if (!refreshed) toast.warning('昵称已保存，资料刷新失败');
      else if (roomSynced) toast.success('昵称已更新');
    } catch (error: unknown) {
      settingsLog.error('Update name failed', {}, error);
      showErrorToast('更新失败', getUserFacingMessage(error));
    }
  };

  // The name key asks for the name first; the confirmed name is what its work saves.
  const confirmedName = useRef('');
  const nameKey: SubmitKey = {
    key: 'name' satisfies AccountKey,
    label: '修改昵称',
    action: () => saveName(confirmedName.current),
    ask: (run) =>
      showPrompt('修改昵称', {
        placeholder: '请输入昵称',
        defaultValue: user.displayName ?? '',
        onConfirm: (value) => {
          confirmedName.current = value;
          run();
        },
      }),
  };

  /** Opens the login dialog in a binding mode; the row stays busy until the dialog settles. */
  const bindEmail = (title: string, signUpLabel: '绑定' | '注册', hideDisplayName = false) =>
    requestLogin({
      title,
      startWith: 'emailSignUp',
      signUpLabel,
      showToggleMode: false,
      showSuccessOnLogin: true,
      hideDisplayName,
    });

  /** Switching while seated leaves the seat first, so the room never keeps the old account seated. */
  const switchWork = async () => {
    try {
      if (activeRoom.phase !== 'idle' && activeRoom.isSeated) {
        const result = await activeRoom.leaveSeat();
        if (!isSuccessfulRoomCommand(result)) {
          presentRoomCommandFailure(
            '离座失败',
            result,
            translateReasonCode(getRoomCommandFailureReason(result)),
          );
          return;
        }
      }
      await requestLogin({
        title: '切换账号',
        startWith: 'emailSignIn',
        signOutFirst: true,
        showSuccessOnLogin: true,
      });
    } catch (error: unknown) {
      handleError(error, {
        label: '切换账号',
        logger: settingsLog,
        feedback: false,
        isExpected: isExpectedError,
      });
      showErrorToast('切换失败', getUserFacingMessage(error));
    }
  };
  // A guest confirms losing the anonymous data first; the switch then runs on the row's key.
  const switchAccountKey: SubmitKey = {
    ...accountKey('switch', '切换账号', switchWork),
    ...(user.isAnonymous && {
      ask: (run: () => void) =>
        showDestructiveAlert('切换账号', '匿名数据将无法恢复，确定切换账号？', '切换', run),
    }),
  };

  const logOut = async () => {
    try {
      await signOut.mutateAsync();
      clearRecentRooms(user.id);
    } catch (error: unknown) {
      settingsLog.error('Sign out failed', {}, error);
      showErrorToast('退出失败', getUserFacingMessage(error));
    }
  };

  const hasCollectionEntries = !user.isAnonymous || growthStats !== undefined;
  const residents = resolveResidentDecorations({
    avatarFrame: user.avatarFrame ?? undefined,
    seatFlair: user.seatFlair ?? undefined,
  });
  const showBindEmail = canSwitchAccount && !user.email && !inMiniProgram;
  const showMiniProgramBind = canSwitchAccount && !user.email && inMiniProgram && !user.isAnonymous;
  const showSwitchAccount = canSwitchAccount && !isChangingPassword && !inMiniProgram;
  const showLogOut = !isInRoom && !isChangingPassword && !inMiniProgram;
  const hasAccountEntries =
    showBindEmail || showMiniProgramBind || !!user.email || showSwitchAccount || showLogOut;

  return (
    <KeyGroupProvider group={keys}>
      <div className="settings-card" role="group" aria-label="个人资料">
        <ResidentSceneLayer hostRef={sceneHostRef} />
        <div className="settings-profile">
          <Link
            className={`settings-avatar ${AVATAR_CONCENTRIC_CLASS}`}
            data-framed={wearsFrame(residents)}
            to={appearancePath}
            aria-label="更换头像"
          >
            <ResidentAvatarTile
              userId={user.id}
              avatarUrl={user.avatarUrl}
              residents={residents}
              sceneHostRef={sceneHostRef}
            />
            {!user.isAnonymous && (
              <span className="settings-avatar-badge">
                <IconCameraOutline aria-hidden />
              </span>
            )}
          </Link>
          <div className="settings-profile-text">
            {user.isAnonymous ? (
              <span className="settings-name">匿名用户</span>
            ) : (
              <span className="settings-name-row">
                <Pressable submit={nameKey}>
                  <span className="settings-name">
                    {user.displayName === null ? (
                      '点击设置名字'
                    ) : (
                      <NameStyleText styleId={user.nameStyle}>{user.displayName}</NameStyleText>
                    )}
                    <IconPencil aria-hidden />
                  </span>
                </Pressable>
                {growthStats && <span className="settings-level">{`Lv.${growthStats.level}`}</span>}
              </span>
            )}
            <span className="settings-status">
              <span className="settings-status-dot" />
              {user.isAnonymous ? '匿名登录' : user.email ? '邮箱登录' : '微信登录'}
            </span>
            {user.email && (
              <span className="settings-email" data-testid={TESTIDS.settingsEmail}>
                {user.email}
              </span>
            )}
          </div>
        </div>
        {user.isAnonymous && <AvatarTeaser />}
        {growthStats && <GrowthXpBar stats={growthStats} />}
      </div>

      {hasCollectionEntries && (
        <section className="settings-card">
          <h2 className="settings-card-title">
            <IconColorPaletteOutline aria-hidden /> 形象与收藏
          </h2>
          <div className="settings-list">
            {!user.isAnonymous && (
              <LinkEntry
                to={appearancePath}
                icon={<IconShirtOutline aria-hidden />}
                label="更换头像与装扮"
              />
            )}
            {growthStats && <UnlocksEntry stats={growthStats} />}
            {!user.isAnonymous && <GachaEntry />}
          </div>
        </section>
      )}

      {growthStats && (
        <section className="settings-card" data-testid={TESTIDS.settingsStatsCard}>
          <div className="settings-card-head">
            <h2 className="settings-card-title">
              <IconStatsChartOutline aria-hidden /> 战绩
            </h2>
            <span
              className="settings-stats-game"
              style={{ '--stats-game-name-length': STATS_GAME_NAME_LENGTH }}
            >
              <Select
                aria-label="选择游戏"
                name="stats-game"
                data-testid={TESTIDS.settingsStatsGameSelect}
                value={selectedStatsGame}
                onChange={(event) =>
                  setSelectedStatsGame(accountStatsSection(event.target.value).gameType)
                }
              >
                {GAME_ACCOUNT_STATS_SECTIONS.map((statsSection) => (
                  <option key={statsSection.gameType} value={statsSection.gameType}>
                    {statsSection.displayName}
                  </option>
                ))}
              </Select>
            </span>
          </div>
          <HeadingsUnderTitle>
            <Suspense fallback={<Spinner label="加载战绩" />}>
              <selectedStatsSection.Section userId={user.id} />
            </Suspense>
          </HeadingsUnderTitle>
        </section>
      )}

      {hasAccountEntries && (
        <section className="settings-card">
          <h2 className="settings-card-title">
            <IconPersonOutline aria-hidden /> 账户
          </h2>
          <div className="settings-list">
            {showMiniProgramBind && (
              <>
                <ActionEntry
                  icon={<IconLinkOutline aria-hidden />}
                  label="绑定已有账号"
                  hint="输入之前注册的邮箱和密码，恢复昵称、头像等数据"
                  press={{
                    submit: accountKey('bindExisting', '绑定已有账号', () =>
                      bindEmail('绑定已有账号', '绑定', true),
                    ),
                  }}
                />
                <ActionEntry
                  icon={<IconMailOutline aria-hidden />}
                  label="注册新邮箱"
                  hint="绑定后可在网页端登录，数据不丢失"
                  press={{
                    submit: accountKey('bindNew', '注册新邮箱', () =>
                      bindEmail('注册新邮箱', '注册'),
                    ),
                  }}
                />
              </>
            )}
            {showBindEmail && (
              <ActionEntry
                icon={<IconMailOutline aria-hidden />}
                label="绑定邮箱"
                press={{
                  submit: accountKey('bindEmail', '绑定邮箱', () => bindEmail('绑定邮箱', '绑定')),
                }}
                testId={TESTIDS.settingsBindEmailButton}
              />
            )}
            {user.email &&
              (isChangingPassword ? (
                <ChangePasswordForm onDone={() => setIsChangingPassword(false)} />
              ) : (
                <ActionEntry
                  icon={<IconKeyOutline aria-hidden />}
                  label="修改密码"
                  press={{ onClick: () => setIsChangingPassword(true) }}
                />
              ))}
            {showSwitchAccount && (
              <ActionEntry
                icon={<IconSwapHorizontalOutline aria-hidden />}
                label="切换账号"
                press={{ submit: switchAccountKey }}
              />
            )}
            {showLogOut && (
              <ActionEntry
                icon={<IconLogOutOutline aria-hidden />}
                label="登出"
                tone="danger"
                press={{ submit: accountKey('logOut', '登出', logOut) }}
              />
            )}
          </div>
        </section>
      )}
    </KeyGroupProvider>
  );
}

function DisplaySection() {
  const settings = useSyncExternalStore(displaySettings.subscribe, displaySettings.getSnapshot);
  const frameRateTitleId = useId();
  const frameRateHintId = useId();

  const save = (write: () => void) => {
    try {
      write();
    } catch (error: unknown) {
      handleError(error, {
        label: '保存显示设置',
        logger: settingsLog,
        alertMessage: '设置未保存，请检查浏览器存储权限后重试',
        isExpected: isExpectedStorageError,
      });
    }
  };

  return (
    <section className="settings-card">
      <h2 className="settings-card-title">
        <IconSparklesOutline aria-hidden /> 显示
      </h2>
      <label className="settings-row">
        <span className="settings-row-text">
          <span>座位装饰</span>
          <span className="settings-row-hint">房间内的座位光效、宠物与入座动画；关闭可省电</span>
        </span>
        <Switch
          checked={settings.seatDecorationsEnabled}
          data-testid={TESTIDS.settingsSeatDecorationsSwitch}
          onChange={(event) =>
            save(() => displaySettings.setSeatDecorationsEnabled(event.target.checked))
          }
        />
      </label>
      <div className="settings-row">
        <span className="settings-row-text">
          <span id={frameRateTitleId}>动画帧率</span>
          <span id={frameRateHintId} className="settings-row-hint">
            座位装饰和特效的帧率；30 帧更省电
          </span>
        </span>
        <span className="settings-frame-rate">
          <SegmentedChoice
            labelledBy={frameRateTitleId}
            describedBy={frameRateHintId}
            value={String(settings.sceneFrameRate)}
            options={FRAME_RATE_OPTIONS}
            onValueChange={(value) => {
              const picked = FRAME_RATE_OPTIONS.find((option) => option.value === value);
              if (picked !== undefined) {
                save(() => displaySettings.setSceneFrameRate(picked.frameRate));
              }
            }}
          />
        </span>
      </div>
    </section>
  );
}

function AboutSection() {
  const keys = useKeyGroup('关于');
  const copyWechat = async () => {
    try {
      await navigator.clipboard.writeText(DEVELOPER_WECHAT_ID);
      toast.success('已复制微信号');
    } catch (error: unknown) {
      handleError(error, { label: '复制微信号', logger: settingsLog, feedback: 'toast' });
    }
  };
  return (
    <KeyGroupProvider group={keys}>
      <section className="settings-card">
        <h2 className="settings-card-title">
          <IconInformationCircleOutline aria-hidden /> 关于
        </h2>
        <div className="settings-row">
          <span className="settings-row-hint">版本</span>
          <span>{APP_VERSION}</span>
        </div>
        <div className="settings-row">
          <span className="settings-row-hint">联系微信</span>
          <span className="settings-copy">
            {DEVELOPER_WECHAT_ID}
            <IconButton
              variant="plain"
              label="复制微信号"
              icon={<IconCopyOutline aria-hidden />}
              submit={{ key: 'copy', label: '复制微信号', action: copyWechat }}
            />
          </span>
        </div>
      </section>
    </KeyGroupProvider>
  );
}

/**
 * Settings: a profile card, then grouped lists — appearance and collection entries, per-game
 * stats, account actions, display preferences (decorations, frame rate) and about. Opened from a
 * room (`/settings/:roomCode`), it returns to that room and applies account changes to the room.
 */
/**
 * A login method of the signed-out Settings list: its work is the login dialog it opens, so the
 * key is busy (and the list's other methods held) until the dialog settles. Its logged duration
 * therefore includes the time the user spends in the dialog.
 */
function emailLoginKey(key: 'emailSignUp' | 'emailSignIn', title: string): SubmitKey {
  return { key, label: title, action: () => requestLogin({ title, startWith: key }) };
}

export function SettingsContent() {
  const { user, loading } = useAuthContext();
  const navigate = useNavigate();
  const appearancePath = useAppearancePath();
  return (
    <div className="settings-content">
      {user ? (
        <AccountSection user={user} />
      ) : (
        !loading && (
          <section className="settings-card">
            <h2 className="settings-card-title">
              <IconPersonOutline aria-hidden /> 账户
            </h2>
            <LoginOptions
              emailSignUpKey={{ submit: emailLoginKey('emailSignUp', '邮箱注册') }}
              emailSignInKey={{ submit: emailLoginKey('emailSignIn', '邮箱登录') }}
              onBrowseAvatars={() => void navigate(appearancePath)}
            />
          </section>
        )
      )}
      <DisplaySection />
      <AboutSection />
    </div>
  );
}

/** Standalone settings page. The same content can be opened from a room. */
export function SettingsPage() {
  const { roomCode } = useParams();
  return (
    <div className="settings-page">
      <ScreenHeader
        title="设置"
        parentPath={roomCode === undefined ? '/' : roomPath(roomCode)}
        backTestId={TESTIDS.settingsBackButton}
      />
      <main>
        <SettingsContent />
      </main>
    </div>
  );
}
