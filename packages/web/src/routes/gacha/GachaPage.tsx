/**
 * Gacha: the capsule machine on top, the ticket tabs, counts, pity and draw
 * button below. A single draw plays the machine and reveals one card; a multi-draw opens a card
 * pack (`features/gacha/pack`) the moment it is asked for, whose dealt cards are its results.
 */
import './GachaPage.css';

import { PITY_THRESHOLD } from '@game-judge/game-engine/product/rewards';
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, use, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { toast } from '@/components/AppToaster';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Spinner } from '@/components/Spinner';
import { TabPanel, Tabs } from '@/components/Tabs';
import { useOverlayContent } from '@/components/useOverlayContent';
import { useAuthContext } from '@/contexts/AuthContext';
import { userStatsOptions } from '@/features/account/queries/accountQueryOptions';
import { GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import { requestLogin } from '@/features/auth/loginRequests';
import { GACHA_PALETTE_VARS } from '@/features/gacha/gachaPalette';
import CapsuleMachine, { type CapsuleMachineHandle } from '@/features/gacha/machine/CapsuleMachine';
import { PHASE } from '@/features/gacha/machine/gachaConstants';
import { PackReveal } from '@/features/gacha/pack/PackReveal';
import { useDrawMutation, usePendingGachaOperation } from '@/features/gacha/queries/gachaMutations';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import { useAppVisibility } from '@/features/product/hooks/useAppVisibility';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { getUserFacingMessage, isExpectedError } from '@/utils/errorUtils';
import { gachaLog } from '@/utils/logger';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconDiamondOutline from '~icons/ion/diamond-outline';
import IconGridOutline from '~icons/ion/grid-outline';
import IconShirtOutline from '~icons/ion/shirt-outline';

import { DrawButton } from './components/DrawButton';
import { PityProgressBar } from './components/PityProgressBar';
import { RateDisclosureModal } from './components/RateDisclosureModal';
import { SingleResultReveal } from './components/SingleResultReveal';
import { parseTicketTab, type TicketTab, TicketTabList } from './components/TicketTabBar';
import { type PackOpening, useDrawPresentation } from './useDrawPresentation';

function withRoomCode(path: string, roomCode: string | undefined): string {
  return roomCode === undefined ? path : `${path}/${roomCode}`;
}

function requestDrawLogin(isGuest: boolean): void {
  void requestLogin(
    isGuest
      ? { title: '绑定邮箱', subtitle: GUEST_GROWTH_NOTICE }
      : { title: '登录', subtitle: '登录后即可抽奖' },
  );
}

interface SingleResultProps {
  open: boolean;
  onExitComplete: () => void;
  item: DrawResultItem;
  onDismiss: () => void;
  onGoEquip: () => void;
}

/** The single draw's result card; suspends until the product UI modules load. */
function SingleResult({ open, onExitComplete, item, onDismiss, onGoEquip }: SingleResultProps) {
  const productUi = use(loadClientProductUi());
  return (
    <SingleResultReveal
      open={open}
      onExitComplete={onExitComplete}
      item={item}
      productUi={productUi}
      onDismiss={onDismiss}
      onGoEquip={onGoEquip}
    />
  );
}

interface MultiResultProps {
  open: boolean;
  onExitComplete: () => void;
  opening: PackOpening;
  onLanded: () => void;
  onClose: () => void;
}

/** The multi-draw's pack; suspends until the product UI modules load. */
function MultiResult({ open, onExitComplete, opening, onLanded, onClose }: MultiResultProps) {
  const productUi = use(loadClientProductUi());
  return (
    <PackReveal
      open={open}
      onExitComplete={onExitComplete}
      pool={opening.drawType}
      count={opening.count}
      results={opening.results}
      reopened={opening.reopened}
      productUi={productUi}
      onLanded={onLanded}
      onClose={onClose}
    />
  );
}

/** Gacha page; a different account starts a fresh session (draw state, tabs). */
export function GachaPage() {
  const { user } = useAuthContext();
  return <GachaSession key={user?.id ?? 'anonymous'} />;
}

function GachaSession() {
  const { roomCode } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reducedMotion = usePrefersReducedMotion();
  const isAmbientAnimationActive = useAppVisibility();
  const { user } = useAuthContext();
  const isAnon = !user || user.isAnonymous;
  const isGuest = user?.isAnonymous ?? false;
  const {
    data: status,
    isPending,
    isError,
    isFetching,
    fetchStatus,
    refetch,
  } = useGachaStatusQuery();
  const { mutate: draw, isPending: isDrawPending } = useDrawMutation();
  const { pendingOperation, confirmRecovery } = usePendingGachaOperation();

  const machineRef = useRef<CapsuleMachineHandle>(null);
  const { presentation, begin, accept, land, reopen, dismiss, fail } = useDrawPresentation(
    !reducedMotion && isAmbientAnimationActive,
    () => machineRef.current?.cancelAnimation(),
  );
  const opening = presentation.phase === 'idle' ? null : presentation.opening;
  const isMultiDraw = opening !== null && opening.count > 1;
  // The single result leaves showing the finished draw while its exit plays.
  const singleResult = useOverlayContent(
    !isMultiDraw && presentation.phase === 'results'
      ? (presentation.opening.results[0] ?? null)
      : null,
  );
  // The pack is up from the request until 收下; it is the same opening until then.
  const packOpen =
    isMultiDraw &&
    (presentation.phase === 'requesting' ||
      presentation.phase === 'animating' ||
      presentation.phase === 'results');
  const packOpening = useOverlayContent(packOpen ? opening : null);
  const [activeTab, setActiveTab] = useState<TicketTab>('normal');
  const [showRates, setShowRates] = useState(false);

  const appearancePath = withRoomCode('/appearance', roomCode);
  const shardExchangePath = withRoomCode('/shard-exchange', roomCode);
  const isAnimating = presentation.phase === 'animating' || presentation.phase === 'requesting';
  // The machine wears the current draw's pool; between draws, the normal one.
  const machineDrawType: TicketTab =
    presentation.phase === 'idle' ? 'normal' : presentation.opening.drawType;
  const busy = isAnimating || isDrawPending;

  const prefetchStatsAndGo = (path: string) => {
    if (!isAnon) void queryClient.prefetchQuery(userStatsOptions(user.id));
    void navigate(path);
  };

  const handlePhaseChange = (phase: number) => {
    if (phase === PHASE.DONE) land();
  };

  const handleDraw = (drawType: TicketTab, count: number) => {
    if (isAnon) {
      requestDrawLogin(isGuest);
      return;
    }
    if (busy) return;
    begin(drawType, count);
    // The machine plays only the single draw; a multi-draw is the pack's.
    const playsMachine = count === 1 && !reducedMotion;
    if (playsMachine) machineRef.current?.startAnimation();
    draw(
      { drawType, count },
      {
        onSuccess: (data) => {
          accept(data.results);
          if (playsMachine) machineRef.current?.setResults(data.results.map((r) => r.rarity));
        },
        onError: (error) => {
          fail();
          // Expected rejections are warn-only; the MutationCache reports unexpected failures.
          if (isExpectedError(error)) gachaLog.warn('Draw rejected', { drawType, count, error });
          else gachaLog.error('Draw failed', { drawType, count, error });
          toast.error(getUserFacingMessage(error, '抽奖失败，请稍后重试'));
        },
      },
    );
  };

  const headerActions = (
    <>
      <IconButton
        label="装扮"
        icon={<IconShirtOutline aria-hidden />}
        onClick={() => prefetchStatsAndGo(appearancePath)}
      />
      <IconButton
        label="收藏"
        icon={<IconGridOutline aria-hidden />}
        onClick={() => prefetchStatsAndGo(withRoomCode('/unlocks', roomCode))}
      />
    </>
  );
  const header = (
    <ScreenHeader title="扭蛋抽奖" parentPath={withRoomCode('/settings', roomCode)}>
      {headerActions}
    </ScreenHeader>
  );

  if (isAnon || status === undefined) {
    return (
      <div className="gacha-page" style={GACHA_PALETTE_VARS} data-testid="gacha-screen">
        {header}
        <div className="gacha-status">
          {isAnon ? (
            <>
              {isGuest && <p className="gacha-status-message">{GUEST_GROWTH_NOTICE}</p>}
              <Button onClick={() => requestDrawLogin(isGuest)}>
                {isGuest ? '绑定邮箱开启成长' : '登录后抽奖'}
              </Button>
            </>
          ) : isPending && fetchStatus !== 'paused' ? (
            <Spinner label="正在读取资产" />
          ) : (
            <>
              <p className="gacha-status-message" role="alert">
                资产读取失败，请重试
              </p>
              <Button loading={isFetching} onClick={() => void refetch()}>
                重新读取
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  const { normalDraws, goldenDraws, normalPity, goldenPity, shards } = status;
  const isGoldenTab = activeTab === 'golden';
  const activeDraws = isGoldenTab ? goldenDraws : normalDraws;
  const activePity = isGoldenTab ? goldenPity : normalPity;
  const multiCount = Math.min(PITY_THRESHOLD, activeDraws || PITY_THRESHOLD);
  const showingResults = singleResult.open;
  const goEquip = () => {
    dismiss();
    prefetchStatsAndGo(appearancePath);
  };

  return (
    <div className="gacha-page" style={GACHA_PALETTE_VARS} data-testid="gacha-screen">
      {header}
      {isError && (
        <div className="gacha-status-banner">
          <p className="gacha-status-message" role="alert">
            刷新失败，当前显示上次读取的资产
          </p>
          <Button variant="ghost" size="sm" loading={isFetching} onClick={() => void refetch()}>
            重新读取
          </Button>
        </div>
      )}
      <div className="gacha-machine-area">
        <Suspense fallback={<Spinner label="正在加载扭蛋机" />}>
          <CapsuleMachine
            ref={machineRef}
            drawType={machineDrawType}
            onPhaseChange={handlePhaseChange}
            released={showingResults}
          />
        </Suspense>
      </div>

      <div className="gacha-panel">
        {/* While a pack is open it is the whole screen; this key is for the machine's draw. */}
        {((presentation.phase === 'animating' && !isMultiDraw) ||
          presentation.phase === 'dismissed') && (
          <Button variant="soft" onClick={presentation.phase === 'dismissed' ? reopen : land}>
            查看抽奖结果
          </Button>
        )}
        {pendingOperation !== null && (
          <Button
            variant="soft"
            onClick={() => {
              if (!confirmRecovery()) return;
              const { request } = pendingOperation;
              if (request.operation === 'draw') handleDraw(request.drawType, request.count);
              else void navigate(shardExchangePath);
            }}
          >
            恢复待确认操作
          </Button>
        )}
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            if (!busy) setActiveTab(parseTicketTab(value));
          }}
        >
          <TicketTabList normalCount={normalDraws} goldenCount={goldenDraws} />
          <TabPanel value={activeTab}>
            <div className="gacha-card">
              <div className="gacha-stats-row">
                <p className="gacha-count" data-golden={isGoldenTab} data-zero={activeDraws === 0}>
                  <span className="gacha-count-value">{activeDraws}</span>
                  <span className="gacha-count-unit">张</span>
                </p>
                <div className="gacha-pity">
                  <span className="gacha-pity-label">距离保底</span>
                  <PityProgressBar
                    pity={activePity}
                    threshold={PITY_THRESHOLD}
                    golden={isGoldenTab}
                    reducedMotion={reducedMotion}
                    isAnimationActive={isAmbientAnimationActive}
                  />
                </div>
              </div>

              <Link className="gacha-shard-row" to={shardExchangePath} aria-label="碎片兑换">
                <span className="gacha-shard-info">
                  <IconDiamondOutline aria-hidden className="gacha-shard-icon" />
                  <span className="gacha-shard-count">{shards.toLocaleString()}</span>
                  <span className="gacha-shard-label">碎片</span>
                </span>
                <span className="gacha-shard-hint">
                  兑换
                  <IconChevronForward aria-hidden />
                </span>
              </Link>

              <DrawButton
                label={`抽 ×${multiCount}`}
                disabled={activeDraws < 1 || busy}
                onPress={() => handleDraw(activeTab, multiCount)}
                golden={isGoldenTab}
                multiPullCount={activeDraws}
                reducedMotion={reducedMotion}
                isAnimationActive={isAmbientAnimationActive}
              />

              <div className="gacha-meta">
                <span className="gacha-meta-hint">每局+1~5普通 · 每日+1~5普通 · 升级+1~5黄金</span>
                <Button variant="text" size="xs" onClick={() => setShowRates(true)}>
                  概率公示
                </Button>
              </div>
            </div>
          </TabPanel>
        </Tabs>
      </div>

      {singleResult.content !== null && (
        <Suspense fallback={null}>
          <SingleResult
            open={singleResult.open}
            onExitComplete={singleResult.onExitComplete}
            item={singleResult.content}
            onDismiss={dismiss}
            onGoEquip={goEquip}
          />
        </Suspense>
      )}
      {packOpening.content !== null && (
        <Suspense fallback={null}>
          <MultiResult
            open={packOpening.open}
            onExitComplete={packOpening.onExitComplete}
            opening={packOpening.content}
            onLanded={land}
            onClose={dismiss}
          />
        </Suspense>
      )}

      <RateDisclosureModal open={showRates} onClose={() => setShowRates(false)} />
    </div>
  );
}
