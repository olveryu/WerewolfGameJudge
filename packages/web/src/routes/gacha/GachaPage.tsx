/**
 * The card-pack page (docs/gacha-system-design.md, direction A): the normal / golden segment, the
 * stack of unopened packs with its count, 「开 1 包」 and — with two or more — 「连开 n 包」. Each
 * pack is its own confirmed request (`POST /api/gacha/open`); a run of packs opens one after
 * another in the pack opening (`features/gacha/pack`), and two or more end on the summary.
 */
import './GachaPage.css';

import {
  DAILY_LOGIN_NORMAL_PACKS,
  type GachaStatus,
  GAME_NORMAL_PACKS,
  PACK_FLOOR,
  PACK_SIZE,
  type PackType,
  WELCOME_PACKS,
} from '@game-judge/game-engine/product/rewards';
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, use, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import calendar from '@/assets/journal/calendar.webp';
import cup from '@/assets/journal/cup.svg';
import dice from '@/assets/journal/dice.svg';
import gem from '@/assets/journal/gem.svg';
import medal from '@/assets/journal/medal.webp';
import { toast } from '@/components/AppToaster';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Spinner } from '@/components/Spinner';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { useAuthContext } from '@/contexts/AuthContext';
import { userStatsOptions } from '@/features/account/queries/accountQueryOptions';
import { GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import { requestLogin } from '@/features/auth/loginRequests';
import { cardBacks, sleeves } from '@/features/gacha/pack/PackBag';
import { PackReveal } from '@/features/gacha/pack/PackReveal';
import { PackStack } from '@/features/gacha/pack/PackStack';
import { PackSummary } from '@/features/gacha/pack/PackSummary';
import { useStackLook } from '@/features/gacha/pack/useStackLook';
import { ENTRY_PACK_TYPE } from '@/features/gacha/pack/useWarmGachaPage';
import { PACK_HOW_TO_GET_TEXT } from '@/features/gacha/packRewardCopy';
import {
  useOpenPackMutation,
  usePendingGachaOperation,
} from '@/features/gacha/queries/gachaMutations';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import { useWarmAppearancePage } from '@/features/product/appearanceEntryImages';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { TESTIDS } from '@/testids';
import { getUserFacingMessage, isExpectedError } from '@/utils/errorUtils';
import { gachaLog } from '@/utils/logger';
import { useWarmImages } from '@/utils/useWarmImages';

import { useWarmShardExchangePage } from '../shardExchange/shardExchangeEntryImages';
import { useWarmUnlocksPage } from '../unlocks/unlocksEntryImages';
import { RateDisclosureModal } from './components/RateDisclosureModal';
import { type PackChainView, packLookAt, usePackChain } from './usePackChain';

const PACK_NAMES: Readonly<Record<PackType, string>> = { normal: '普通卡包', golden: '黄金卡包' };

/** The tab values come only from the tab list below. */
function parsePackTab(value: string): PackType {
  if (value === 'normal' || value === 'golden') return value;
  throw new Error(`[FAIL-FAST] Unknown pack tab: ${value}`);
}

const PACK_TYPES: readonly PackType[] = ['normal', 'golden'];

function EmptyPool({ type }: { readonly type: PackType }) {
  return (
    <div className="gacha-empty" data-testid={TESTIDS.gachaEmpty}>
      <CardFan type={type} />
      <p className="gacha-empty-title">暂无{PACK_NAMES[type]}</p>
      <div className="gacha-ways">
        <div>
          <InkWash src={dice} />
          <span>
            <strong>每局结束</strong>普通卡包 ×{GAME_NORMAL_PACKS}
          </span>
        </div>
        <div>
          <InkWash src={calendar} />
          <span>
            <strong>每日登录</strong>普通卡包 ×{DAILY_LOGIN_NORMAL_PACKS}
          </span>
        </div>
      </div>
      <div className="gacha-source ink-aside">
        <InkWash src={cup} />
        <div>
          <strong>{PACK_NAMES.golden}</strong>
          <p className="gacha-empty-hint">{PACK_HOW_TO_GET_TEXT.golden}</p>
        </div>
      </div>
    </div>
  );
}

function CardFan({ type }: { readonly type: PackType }) {
  return (
    <span className="gacha-card-fan" aria-hidden>
      {Array.from({ length: PACK_SIZE }, (_, index) => (
        <InkWash key={index} src={cardBacks[type]} />
      ))}
    </span>
  );
}

/**
 * The pools a pack can be opened from: those holding packs, and the pool of an open waiting to be
 * recovered (恢复待确认操作 opens a pack of that pool, whichever tab is shown).
 */
function packPools(status: GachaStatus | undefined, pendingPool: PackType | null): PackType[] {
  const packs: Readonly<Record<PackType, number>> = {
    normal: status?.normalPacks ?? 0,
    golden: status?.goldenPacks ?? 0,
  };
  return PACK_TYPES.filter((packType) => packs[packType] > 0 || packType === pendingPool);
}

function withRoomCode(path: string, roomCode: string | undefined): string {
  return roomCode === undefined ? path : `${path}/${roomCode}`;
}

/**
 * Opens the login dialog; the login key stays busy until it settles. The signed-out request
 * declares no 匿名登录, as an anonymous account still cannot open packs; a guest is already
 * anonymous, so its 绑定邮箱 dialog never offers it.
 */
function requestPackLogin(isGuest: boolean) {
  return requestLogin(
    isGuest
      ? { title: '绑定邮箱', intent: 'bind', subtitle: GUEST_GROWTH_NOTICE }
      : { title: '登录', subtitle: '登录后即可开卡包', offerAnonymous: false },
  );
}

/** The page's own requests: one at a time (useKeyGroup). */
type GachaKey = 'login' | 'reload' | 'recover' | 'openOne' | 'openAll';

function gachaKey(key: GachaKey, label: string, action: () => Promise<unknown>): SubmitKey {
  return { key, label, action };
}

type PackOverlay = Extract<PackChainView, { readonly phase: 'pack' | 'review' }>;

interface PackOpeningProps {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly view: PackOverlay;
  readonly onLanded: () => void;
  readonly onNext: () => void;
  readonly onTake: () => void;
}

/** The one pack 查看刚才的卡包 shows again: a reopened run always holds exactly one opened pack. */
function reviewedPack(chain: PackOverlay['chain']) {
  const [pack] = chain.opened;
  if (pack === undefined || chain.opened.length !== 1) {
    throw new Error(
      `[FAIL-FAST] Review expects one opened pack, run ${chain.id} has ${chain.opened.length}`,
    );
  }
  return pack;
}

/**
 * The run's pack on screen; suspends until the product UI modules load. While a pack is on screen,
 * the run's next pack's portrait is warmed, so 下一包 shows it at once.
 */
function PackOpening({ open, onExitComplete, view, onLanded, onNext, onTake }: PackOpeningProps) {
  const { chain } = view;
  const reopened = view.phase === 'review';
  const index = reopened ? 0 : view.index;
  const nextIndex = index + 1;
  const nextPortraits = useMemo(
    () =>
      !reopened && nextIndex < chain.planned ? [packLookAt(chain, nextIndex).portrait.url] : [],
    [chain, nextIndex, reopened],
  );
  useWarmImages(nextPortraits, 'next pack');
  const productUi = use(loadClientProductUi());
  return (
    <PackReveal
      open={open}
      onExitComplete={onExitComplete}
      look={packLookAt(chain, index)}
      chain={reopened ? { index: 0, size: 1 } : { index: view.index, size: chain.planned }}
      pack={reopened ? reviewedPack(chain) : view.pack}
      reopened={reopened}
      productUi={productUi}
      onLanded={onLanded}
      onNext={onNext}
      onTake={onTake}
    />
  );
}

/** What the summary shows: a finished run. */
type SummaryContent = Extract<PackChainView, { readonly phase: 'summary' }>;

interface SummaryProps {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly content: SummaryContent;
  readonly onTake: () => void;
  readonly onDress: () => void;
}

/** The summary; suspends until the product UI modules load. */
function Summary({ open, onExitComplete, content, onTake, onDress }: SummaryProps) {
  const productUi = use(loadClientProductUi());
  const cards = content.chain.opened.flatMap((pack) => pack.cards);
  const title = `${content.chain.opened.length} 包 · ${cards.length} 张`;
  return (
    <PackSummary
      open={open}
      onExitComplete={onExitComplete}
      title={title}
      cards={cards}
      productUi={productUi}
      onTake={onTake}
      onDress={onDress}
    />
  );
}

/** Card-pack page; a different account starts a fresh session (run, tab). */
export function GachaPage() {
  const { user } = useAuthContext();
  return <GachaSession key={user?.id ?? 'anonymous'} />;
}

function GachaSession() {
  const { roomCode } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthContext();
  const isAnon = !user || user.isAnonymous;
  const isGuest = user?.isAnonymous ?? false;
  const { data: status, isPending, isError, fetchStatus, refetch } = useGachaStatusQuery();
  const { mutateAsync: openPack } = useOpenPackMutation();
  const keys = useKeyGroup('卡包');
  const { pendingOperation, confirmRecovery } = usePendingGachaOperation();
  const { view, start, accept, land, next, take, fail, reopen } = usePackChain();
  const [activeTab, setActiveTab] = useState<PackType>(ENTRY_PACK_TYPE);
  const pendingPool =
    pendingOperation?.request.operation === 'open' ? pendingOperation.request.packType : null;
  const stackLook = useStackLook(
    useMemo(() => packPools(status, pendingPool), [status, pendingPool]),
  );
  const [showRates, setShowRates] = useState(false);

  const packOverlay = useOverlayContent<PackOverlay>(
    view.phase === 'pack' || view.phase === 'review' ? view : null,
  );
  const summaryOverlay = useOverlayContent<SummaryContent>(view.phase === 'summary' ? view : null);

  const appearancePath = withRoomCode('/appearance', roomCode);
  const shardExchangePath = withRoomCode('/shard-exchange', roomCode);
  // The header's 装扮/收藏 and the shard entry push pages that open on images of their own
  // (docs/DESIGN.md「Images on a first visit」).
  useWarmAppearancePage();
  useWarmUnlocksPage();
  useWarmShardExchangePage();
  // The opening and the summary read the product UI; its modules load while the stack is shown.
  useEffect(() => {
    loadClientProductUi().catch((error: unknown) => {
      gachaLog.warn('Product UI preload failed', {}, error);
    });
  }, []);
  // The pool stays put while a run is on screen or a page request runs.
  const poolLocked = view.phase === 'pack' || keys.holds('any');

  const prefetchStatsAndGo = (path: string) => {
    if (!isAnon) void queryClient.prefetchQuery(userStatsOptions(user.id));
    void navigate(path);
  };

  /**
   * Requests the run's current pack and tells whether it was confirmed; the run ends with what was
   * opened if it fails.
   */
  const requestPack = async (packType: PackType): Promise<boolean> => {
    try {
      accept(await openPack(packType));
      return true;
    } catch (error: unknown) {
      fail();
      // Expected rejections are warn-only; the MutationCache reports unexpected failures.
      if (isExpectedError(error)) gachaLog.warn('Pack open rejected', { packType }, error);
      else gachaLog.error('Pack open failed', { packType }, error);
      toast.error(getUserFacingMessage(error, '开卡包失败，请稍后重试'));
      return false;
    }
  };

  /**
   * Starts a run with the pool's top pack, in the look the stack shows; its first pack's request is
   * the work of the key that started it. Once that pack is confirmed it has left the stack, which
   * shows the next pack's look; a failed open leaves the stack as it was.
   */
  const openPacks = async (packType: PackType, planned: number) => {
    start(stackLook.lookOf(packType), planned);
    if (await requestPack(packType)) stackLook.retire(packType);
  };

  const openNext = () => {
    if (view.phase !== 'pack') {
      throw new Error(`[FAIL-FAST] 下一包 offered while ${view.phase}`);
    }
    next();
    // The run owns this request's in-flight state (`pack: null` until confirmed), which the
    // reveal's 下一包 key reads; the page's key group is not involved.
    void requestPack(view.chain.packType);
  };

  const recover = async () => {
    if (pendingOperation === null || !confirmRecovery()) return;
    const { request } = pendingOperation;
    if (request.operation === 'open') {
      await openPacks(request.packType, 1);
      return;
    }
    void navigate(shardExchangePath);
  };

  const header = (
    <ScreenHeader title="卡包" parentPath={withRoomCode('/settings', roomCode)}>
      <IconButton
        label="装扮"
        variant="plain"
        icon={<InkIcon name="shirt" />}
        onClick={() => prefetchStatsAndGo(appearancePath)}
      />
      <IconButton
        label="收藏"
        variant="plain"
        icon={<InkIcon name="collection" />}
        onClick={() => prefetchStatsAndGo(withRoomCode('/unlocks', roomCode))}
      />
    </ScreenHeader>
  );

  if (isAnon || status === undefined) {
    return (
      <KeyGroupProvider group={keys}>
        <div className="gacha-page" data-testid={TESTIDS.gachaScreen}>
          {header}
          <div className="gacha-status">
            {isAnon ? (
              <>
                <div className="gacha-welcome">
                  {PACK_TYPES.map((type) => (
                    <PackStack key={type} look={stackLook.lookOf(type)} count="preview" />
                  ))}
                </div>
                <p className="gacha-welcome-title">
                  {isGuest ? '绑定邮箱，开启你的收藏' : '登录后，开启你的收藏'}
                </p>
                <div className="gacha-gift ink-note">
                  <strong>
                    <InkWash src={medal} />
                    新账号初见礼
                  </strong>
                  <span>
                    <InkWash src={sleeves.normal} />
                    普通卡包 ×{WELCOME_PACKS.normalPacks}
                  </span>
                  <span>
                    <InkWash src={sleeves.golden} />
                    黄金卡包 ×{WELCOME_PACKS.goldenPacks}
                  </span>
                </div>
                {isGuest && <p className="gacha-status-message">{GUEST_GROWTH_NOTICE}</p>}
                <Button
                  fullWidth
                  size="lg"
                  submit={gachaKey('login', '登录开卡包', () => requestPackLogin(isGuest))}
                  data-testid={TESTIDS.gachaLoginButton}
                >
                  {isGuest ? '绑定邮箱开启成长' : '登录后开卡包'}
                </Button>
                <Button variant="text" size="sm" onClick={() => setShowRates(true)}>
                  概率公示
                </Button>
                <RateDisclosureModal open={showRates} onClose={() => setShowRates(false)} />
              </>
            ) : isPending && fetchStatus !== 'paused' ? (
              <Spinner label="正在读取资产" />
            ) : (
              <>
                <p className="gacha-status-message" role="alert">
                  资产读取失败，请重试
                </p>
                <Button submit={gachaKey('reload', '重新读取资产', () => refetch())}>
                  重新读取
                </Button>
              </>
            )}
          </div>
        </div>
      </KeyGroupProvider>
    );
  }

  const counts: Readonly<Record<PackType, number>> = {
    normal: status.normalPacks,
    golden: status.goldenPacks,
  };
  const count = counts[activeTab];
  // A run on screen is a modal reveal: the page behind it, these keys included, is inert.
  const openOneKey = gachaKey('openOne', '开 1 包', () => openPacks(activeTab, 1));
  const openAllKey = gachaKey('openAll', `连开 ${count} 包`, () => openPacks(activeTab, count));

  return (
    <KeyGroupProvider group={keys}>
      <div className="gacha-page" data-testid={TESTIDS.gachaScreen}>
        {header}
        <div className="gacha-body">
          {isError && (
            <div className="gacha-status-banner">
              <p className="gacha-status-message" role="alert">
                刷新失败，当前显示上次读取的资产
              </p>
              <Button
                variant="ghost"
                size="sm"
                submit={gachaKey('reload', '重新读取资产', () => refetch())}
              >
                重新读取
              </Button>
            </div>
          )}
          {pendingOperation !== null && (
            <Button variant="soft" submit={gachaKey('recover', '恢复待确认操作', recover)}>
              恢复待确认操作
            </Button>
          )}
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(parsePackTab(value))}>
            <TabList
              label="卡包类型"
              variant="seal"
              layout="wrap"
              disabled={poolLocked}
              items={PACK_TYPES.map((packType) => ({
                value: packType,
                label: PACK_NAMES[packType],
                testId: TESTIDS.gachaPackTab(packType),
                trailing: (
                  <span className="gacha-tab-count">
                    {counts[packType]}
                    <span className="visually-hidden"> 包</span>
                  </span>
                ),
              }))}
            />
            <TabPanel value={activeTab}>
              <div className="gacha-panel">
                {count > 0 ? (
                  <>
                    <PackStack look={stackLook.lookOf(activeTab)} count={count} />
                    <div className="gacha-guarantee">
                      <CardFan type={activeTab} />
                      <span>
                        <b>每包 {PACK_SIZE} 张</b>至少 1 张
                        <strong>{RARITY_VISUAL[PACK_FLOOR[activeTab]].label}以上</strong>
                      </span>
                    </div>
                  </>
                ) : (
                  <EmptyPool type={activeTab} />
                )}
                <div className="gacha-actions">
                  {view.phase === 'dismissed' && (
                    <Button variant="soft" fullWidth onClick={reopen}>
                      查看刚才的卡包
                    </Button>
                  )}
                  {count > 0 && (
                    <div className="gacha-keys">
                      <Button size="lg" fullWidth submit={openOneKey}>
                        开 1 包
                      </Button>
                      {count >= 2 && (
                        <Button variant="secondary" size="lg" fullWidth submit={openAllKey}>
                          连开 {count} 包
                        </Button>
                      )}
                    </div>
                  )}
                  <Link
                    className="gacha-shard-row"
                    data-press
                    to={shardExchangePath}
                    aria-label="碎片兑换"
                  >
                    <span className="gacha-shard-info">
                      <InkWash src={gem} className="gacha-shard-icon" />
                      <span className="gacha-shard-label">碎片</span>
                      <span className="gacha-shard-count">{status.shards.toLocaleString()}</span>
                    </span>
                    <span className="gacha-shard-hint">
                      兑换
                      <InkIcon name="next" />
                    </span>
                  </Link>
                  <div className="gacha-meta">
                    {count > 0 ? (
                      <>
                        <InkWash src={activeTab === 'normal' ? dice : cup} />
                        <span className="gacha-meta-hint">{PACK_HOW_TO_GET_TEXT[activeTab]}</span>
                      </>
                    ) : (
                      <span className="gacha-meta-hint">查看各类卡包获取条件</span>
                    )}
                    <Button variant="text" size="sm" onClick={() => setShowRates(true)}>
                      <span className="gacha-rates">
                        概率公示
                        <InkIcon name="next" />
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            </TabPanel>
          </Tabs>
        </div>

        {packOverlay.content !== null && (
          <Suspense fallback={null}>
            <PackOpening
              // A new run is a new dialog; the packs of one run share it.
              key={packOverlay.content.chain.id}
              open={packOverlay.open}
              onExitComplete={packOverlay.onExitComplete}
              view={packOverlay.content}
              onLanded={land}
              onNext={openNext}
              onTake={take}
            />
          </Suspense>
        )}
        {summaryOverlay.content !== null && (
          <Suspense fallback={null}>
            <Summary
              open={summaryOverlay.open}
              onExitComplete={summaryOverlay.onExitComplete}
              content={summaryOverlay.content}
              onTake={take}
              onDress={() => {
                take();
                prefetchStatsAndGo(appearancePath);
              }}
            />
          </Suspense>
        )}

        <RateDisclosureModal open={showRates} onClose={() => setShowRates(false)} />
      </div>
    </KeyGroupProvider>
  );
}
