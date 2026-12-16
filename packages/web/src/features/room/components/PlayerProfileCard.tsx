/**
 * Player profile card for a seat: public profile (level, title, XP, stats) for a human, the
 * roster name for a bot, its equipped cosmetics, plus the seat actions the model offers (leave
 * seat, kick). While one of them is in flight its key is busy and the card holds until it settles.
 */
import './PlayerProfileCard.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  getLevelProgress,
  getLevelThreshold,
  getLevelTitle,
} from '@game-judge/game-engine/product/growth';
import { TOTAL_UNLOCKABLE_COUNT } from '@game-judge/game-engine/product/rewards';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, Suspense, useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { Button } from '@/components/Button';
import { InfoSheet } from '@/components/InfoSheet';
import { useGroupHold } from '@/components/keyGroup';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { PanelOrSubpage } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { NestedHeadings, SectionHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { PlayerStats } from '@/features/account/PlayerStats';
import { userUnlocksOptions } from '@/features/account/queries/accountQueryOptions';
import { useUserProfileQuery } from '@/features/account/queries/useUserProfileQuery';
import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import {
  getRoomOccupantAvatarSeed,
  getRoomOccupantUserId,
} from '@/features/room/model/RoomOccupant';
import type { RoomProfileCardModel } from '@/features/room/model/RoomProfile';
import { resolveResidentDecorations, wearsFrame } from '@/scene/residentDecorations';
import { TESTIDS } from '@/testids';
import IconChevronForward from '~icons/ion/chevron-forward';

import { ProfileEquipmentShowcase } from './ProfileEquipmentShowcase';
import { RoomSceneLayerBoundary } from './RoomSceneLayerBoundary';

/** Title tier per level band; colors live in the stylesheet. */
function levelTier(level: number): string {
  if (level >= 41) return 'legend';
  if (level >= 31) return 'elder';
  if (level >= 21) return 'veteran';
  if (level >= 11) return 'regular';
  if (level >= 6) return 'beginner';
  return 'newbie';
}

function SeatActions({ model }: { readonly model: RoomProfileCardModel }) {
  const seatKey = model.isSelf ? model.leaveKey : model.kickKey;
  if (seatKey === null) return null;
  return (
    <div className="profile-seat-actions">
      {model.isSelf ? (
        <Button
          variant="secondary"
          submit={seatKey}
          data-testid={TESTIDS.playerProfileLeaveSeatButton}
        >
          离座
        </Button>
      ) : (
        <Button
          variant="danger-outline"
          submit={seatKey}
          data-testid={TESTIDS.playerProfileKickButton}
        >
          移出座位
        </Button>
      )}
    </div>
  );
}

export function PlayerProfileCard({
  gameType,
  open,
  onExitComplete,
  model,
  roomCode,
  profileDetailsRenderer,
}: {
  readonly gameType: GameType;
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete: () => void;
  readonly model: RoomProfileCardModel;
  /** The room the card opens in; the unlocks page returns to it. */
  readonly roomCode: string;
  /** Renders the game-specific stats section when the model carries `gameDetails`. */
  readonly profileDetailsRenderer?: (
    statsUserId: string,
    onGamesPlayedChange: (gamesPlayed: number | null) => void,
  ) => ReactNode;
}) {
  const { target } = model;
  const isBot = target.occupant.kind === 'bot';
  const humanUserId = getRoomOccupantUserId(target.occupant);
  const avatarSeed = getRoomOccupantAvatarSeed(target.occupant);
  const { data: profile, isLoading, isError } = useUserProfileQuery(humanUserId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const sceneHostRef = useRef<HTMLDivElement>(null);
  // Set once the card's scene layer fails (`RoomSceneLayerBoundary`), as on the seat board: the
  // card then drops the canvas and the avatar's decorations and shows the plain avatar. The flag
  // is owned by this card instance: reopening the card starts clean and loads the layer once more;
  // a failure the page caches (no WebGL context, an entrance's bitmaps) fails again at once.
  const [hasSceneFailed, setSceneFailed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const onSceneFailure = () => setSceneFailed(true);
  const [gameCountState, setGameCountState] = useState<{
    readonly statsUserId: string;
    readonly count: number | null;
  } | null>(null);
  // A seat action pressed on the card is in flight (its key is busy in the room's group): the card
  // stays, with nothing else to press. Derived from the group, never declared by the model.
  const isHeld = useGroupHold(
    'PlayerProfileCard',
    model.seatActionKey === null ? [] : [model.seatActionKey],
  );
  const profileName = target.seat === null ? target.rosterName : `${target.seat + 1}号座位`;
  const handleGameCountChange = useCallback(
    (count: number | null) => {
      const statsUserId = model.gameDetails?.statsUserId;
      if (statsUserId !== undefined) setGameCountState({ statsUserId, count });
    },
    [model.gameDetails?.statsUserId],
  );
  const gameCount =
    gameCountState !== null &&
    model.gameDetails !== null &&
    gameCountState.statsUserId === model.gameDetails.statsUserId
      ? gameCountState.count
      : null;

  const viewUnlocks = (displayName: string) => {
    if (humanUserId === null) throw new Error('Unlocks are only viewable for a human occupant');
    model.onClose();
    void queryClient.prefetchQuery(userUnlocksOptions(humanUserId));
    const search = new URLSearchParams({ userId: humanUserId });
    if (displayName) search.set('displayName', displayName);
    // This navigation must land immediately: as a transition it can stay
    // pending and leave the previous route on screen.
    void navigate(`/unlocks/${roomCode}?${search.toString()}`, { flushSync: true });
  };

  let body: ReactNode;
  if (isBot) {
    body = (
      <>
        <div className="profile-header-band" data-tier="newbie" aria-hidden />
        <div className={`profile-avatar ${AVATAR_CONCENTRIC_CLASS}`}>
          <ResidentAvatarTile
            userId={avatarSeed}
            avatarUrl={null}
            residents={null}
            sceneHostRef={sceneHostRef}
          />
        </div>
        <p className="profile-name">{target.rosterName}</p>
        <span className="profile-title" data-tier="newbie">
          机器人
        </span>
        <SeatActions model={model} />
      </>
    );
  } else if (isLoading) {
    body = (
      <div className="profile-status">
        <Spinner label="加载中" size="lg" />
        <p>加载中</p>
      </div>
    );
  } else if (isError || profile === undefined) {
    body = (
      <div className="profile-status">
        <p className="profile-error">加载失败</p>
        <p>请稍后重试</p>
      </div>
    );
  } else {
    const tier = levelTier(profile.level);
    const nextThreshold = getLevelThreshold(profile.level + 1);
    const progress = getLevelProgress(profile.xp);
    const residents = hasSceneFailed
      ? null
      : resolveResidentDecorations({
          avatarFrame: profile.avatarFrame,
          seatFlair: profile.seatFlair,
        });
    body = (
      <>
        {!hasSceneFailed && (
          <RoomSceneLayerBoundary part="profile canvas" onFailure={onSceneFailure}>
            <ResidentSceneLayer hostRef={sceneHostRef} />
          </RoomSceneLayerBoundary>
        )}
        <div className="profile-header-band" data-tier={tier} aria-hidden />
        <div
          className={`profile-avatar ${AVATAR_CONCENTRIC_CLASS}`}
          data-framed={wearsFrame(residents)}
        >
          <ResidentAvatarTile
            userId={avatarSeed}
            avatarUrl={profile.avatarUrl ?? null}
            residents={residents}
            sceneHostRef={sceneHostRef}
            wrapDecorations={(decorations) => (
              <RoomSceneLayerBoundary part="profile avatar" onFailure={onSceneFailure}>
                {decorations}
              </RoomSceneLayerBoundary>
            )}
          />
          <span className="profile-level" data-tier={tier}>
            Lv.{profile.level}
          </span>
        </div>
        <p className="profile-name">
          <NameStyleText styleId={profile.nameStyle}>
            {profile.displayName || profileName}
          </NameStyleText>
        </p>
        <span className="profile-title" data-tier={tier}>
          {profile.title ?? getLevelTitle(profile.level)}
        </span>
        <div className="profile-xp">
          <div className="profile-xp-row">
            <span>经验值</span>
            <span className="profile-xp-value">
              {profile.xp} / {nextThreshold}
            </span>
          </div>
          <progress className="profile-xp-bar" value={progress} max={1} />
        </div>
        <dl className="profile-stats" data-game-scope={model.gameDetails !== null}>
          <div className="profile-stat" data-stat="games">
            <dd>{model.gameDetails === null ? profile.gamesPlayed : (gameCount ?? '—')}</dd>
            <dt>{model.gameDetails?.countLabel ?? '总局数'}</dt>
          </div>
          <div className="profile-stat">
            <dd>{`${profile.unlockedItemCount}/${TOTAL_UNLOCKABLE_COUNT}`}</dd>
            <dt>
              <Pressable
                disabled={isHeld}
                onClick={() => viewUnlocks(profile.displayName)}
                aria-label={`已解锁 ${profile.unlockedItemCount} 件，共 ${TOTAL_UNLOCKABLE_COUNT} 件，查看收藏`}
              >
                <span className="profile-stat-link">已解锁 ›</span>
              </Pressable>
            </dt>
          </div>
        </dl>
        {model.gameDetails !== null && (
          <section className="profile-game-details">
            <div className="profile-game-details-head">
              <SectionHeading tier="group">{model.gameDetails.title}</SectionHeading>
              <Button
                variant="text"
                size="sm"
                disabled={isHeld}
                onClick={() => setHistoryOpen(true)}
                data-testid={TESTIDS.playerProfileHistoryButton}
              >
                历史对局
                <IconChevronForward aria-hidden />
              </Button>
            </div>
            <NestedHeadings>
              {profileDetailsRenderer?.(model.gameDetails.statsUserId, handleGameCountChange)}
            </NestedHeadings>
            <PanelOrSubpage
              open={historyOpen && open}
              title="玩家战绩"
              height="expandable"
              unsavedChanges={null}
              onClose={() => setHistoryOpen(false)}
              footer={null}
            >
              {historyOpen && open && (
                <PlayerStats
                  userId={model.gameDetails.statsUserId}
                  initialGame={gameType}
                  initialTab="history"
                  heading={
                    <SectionHeading tier="group">
                      {profile.displayName || profileName}
                    </SectionHeading>
                  }
                />
              )}
            </PanelOrSubpage>
          </section>
        )}
        <Suspense fallback={<Spinner label="加载中" />}>
          <ProfileEquipmentShowcase profile={profile} avatarSeed={avatarSeed} />
        </Suspense>
        <SeatActions model={model} />
      </>
    );
  }

  return (
    <InfoSheet
      open={open}
      title={profileName}
      onClose={model.onClose}
      onExitComplete={onExitComplete}
      cornerCloseLabel="关闭玩家资料"
      testId={TESTIDS.playerProfileCard}
      held={isHeld}
    >
      <div className="profile-card">{body}</div>
    </InfoSheet>
  );
}
