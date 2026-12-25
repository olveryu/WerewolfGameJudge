/** The appearance page's hero previews and footer action. */
import type { RefObject } from 'react';

import pines from '@/assets/journal/pines.svg';
import { Button } from '@/components/Button';
import { InkWash } from '@/components/InkWash';
import type { SubmitKey } from '@/components/keyPress';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { ResidentAvatarTile } from '@/features/product/components/ResidentPreview';
import { resolveResidentDecorations } from '@/scene/residentDecorations';

import type { AppearanceState } from './useAppearanceState';

interface HeroPreviewProps {
  readonly state: AppearanceState;
  readonly userId: string;
  readonly displayName: string;
  readonly sceneHostRef: RefObject<HTMLDivElement | null>;
  readonly scrollRootRef: RefObject<HTMLElement | null>;
}

/** A single live seat shows all the draft decorations together. */
export function HeroPreview({
  state,
  userId,
  displayName,
  sceneHostRef,
  scrollRootRef,
}: HeroPreviewProps) {
  const residents = resolveResidentDecorations({
    avatarFrame: state.effectiveFrame ?? undefined,
    seatFlair: state.effectiveFlair ?? undefined,
    seatPetId: state.heroPetId,
    seatAnimation: state.effectiveSeatAnimation ?? undefined,
  });
  const showPet = state.activeTab === 'effect';
  const status = !state.heroPetUnlocked
    ? '未解锁 · 仅预览'
    : state.isTryingOn
      ? '试戴中'
      : '当前装扮';
  return (
    <div className="appearance-hero ink-scene" role="group" aria-label="形象预览">
      <InkWash src={pines} className="ink-landscape" />
      <div className="appearance-hero-avatar">
        <ResidentAvatarTile
          userId={userId}
          avatarUrl={state.previewAvatarUrl}
          residents={residents}
          sceneHostRef={sceneHostRef}
          scrollRootRef={scrollRootRef}
        />
      </div>
      <div className="appearance-hero-text">
        <div className="appearance-hero-name">
          <NameStyleText styleId={state.effectiveNameStyle}>{displayName}</NameStyleText>
        </div>
        <p className="appearance-hero-meta" aria-live="polite">
          {status}
          <span className="appearance-hero-item">{state.previewLabel}</span>
          {state.changeCount > 0 && <span>未保存 {state.changeCount} 项</span>}
          {showPet && state.heroPetRarity !== null && (
            <span
              className="appearance-hero-rarity"
              style={{ '--rarity-color': RARITY_VISUAL[state.heroPetRarity].color }}
            >
              {RARITY_VISUAL[state.heroPetRarity].label}
            </span>
          )}
        </p>
        {showPet && (
          <p className="appearance-hero-description">{state.heroPetPresentation.description}</p>
        )}
        {state.readOnly && <p className="appearance-hero-muted">注册或绑定邮箱后可上传</p>}
      </div>
    </div>
  );
}

interface AppearanceFooterProps {
  readonly readOnly: boolean;
  readonly hasSelection: boolean;
  readonly hasUser: boolean;
  /** Saves the draft (the page's write group). */
  readonly confirmKey: SubmitKey;
  readonly onConfirmUnavailable: () => void;
  readonly upgradeKey: SubmitKey;
}

/** Account benefits scroll with the preview, leaving only the action pinned. */
export function AppearanceBenefits({ hasUser }: { readonly hasUser: boolean }) {
  return (
    <div className="appearance-upgrade">
      <p className="appearance-upgrade-title">{hasUser ? '绑定邮箱' : '注册账号'}，打造专属形象</p>
      <ul className="appearance-upgrade-benefits ink-ticks" role="list">
        <li>收集并使用头像</li>
        <li>上传自定义头像</li>
        <li>收集并装备头像框</li>
        <li>设置昵称</li>
      </ul>
    </div>
  );
}

/** Confirm the draft or open registration. */
export function AppearanceFooter({
  readOnly,
  hasSelection,
  hasUser,
  confirmKey,
  onConfirmUnavailable,
  upgradeKey,
}: AppearanceFooterProps) {
  if (readOnly) {
    return (
      <Button fullWidth submit={upgradeKey}>
        {hasUser ? '立即绑定' : '立即注册'}
      </Button>
    );
  }
  return (
    <Button
      size="lg"
      fullWidth
      // Nothing to save keeps the key focusable: its press says so.
      {...(hasSelection ? { submit: confirmKey } : { onClick: onConfirmUnavailable })}
      aria-disabled={!hasSelection}
    >
      {hasSelection ? '确认使用' : '未做更改'}
    </Button>
  );
}
