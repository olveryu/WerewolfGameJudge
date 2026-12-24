/** The appearance page's hero previews and footer action. */
import type { RefObject } from 'react';

import { Button } from '@/components/Button';
import { IonIcon } from '@/components/icons/IonIcon';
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

/** The draft look: avatar with frame and flair beside the styled name and the frame's name. */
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
  });
  return (
    <div className="appearance-hero" role="group" aria-label="形象预览">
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
        <p className="appearance-hero-meta">当前框：{state.frameLabel}</p>
        {state.readOnly && <p className="appearance-hero-muted">注册或绑定邮箱后可上传</p>}
      </div>
    </div>
  );
}

interface PetHeroPreviewProps {
  readonly state: AppearanceState;
  readonly userId: string;
  readonly sceneHostRef: RefObject<HTMLDivElement | null>;
  readonly scrollRootRef: RefObject<HTMLElement | null>;
  /** Equips the highlighted pet (the page's write group). */
  readonly equipKey: SubmitKey;
  readonly onEquipUnavailable: () => void;
}

/** The highlighted pet: the pet beside the avatar (or the choice's icon), description, rarity and equip. */
export function PetHeroPreview({
  state,
  userId,
  sceneHostRef,
  scrollRootRef,
  equipKey,
  onEquipUnavailable,
}: PetHeroPreviewProps) {
  const { heroPetId, heroPetPresentation: presentation, heroPetRarity } = state;
  const canEquip = state.heroPetUnlocked && !state.heroPetIsEquipped;
  const isChoice = heroPetId === 'none' || heroPetId === 'random';
  let equipLabel = '装备';
  if (!state.heroPetUnlocked) equipLabel = '未解锁';
  else if (state.heroPetIsEquipped) equipLabel = '已装备';
  return (
    <div className="appearance-hero" role="group" aria-label="宠物预览">
      <div className="appearance-hero-avatar">
        {isChoice ? (
          <span className="appearance-hero-effect-icon">
            <IonIcon name={presentation.icon} />
          </span>
        ) : (
          <ResidentAvatarTile
            userId={userId}
            avatarUrl={state.previewAvatarUrl}
            residents={resolveResidentDecorations({ seatPetId: heroPetId })}
            sceneHostRef={sceneHostRef}
            scrollRootRef={scrollRootRef}
          />
        )}
      </div>
      <div className="appearance-hero-text">
        <p className="appearance-hero-heading">
          <span className="appearance-hero-title">{presentation.label}</span>
          {heroPetRarity !== null && (
            <span
              className="appearance-hero-rarity"
              style={{ '--rarity-color': RARITY_VISUAL[heroPetRarity].color }}
            >
              {RARITY_VISUAL[heroPetRarity].label}
            </span>
          )}
        </p>
        <p className="appearance-hero-description">{presentation.description}</p>
        <div className="appearance-hero-actions">
          <Button
            variant={state.heroPetIsEquipped ? 'secondary' : 'soft'}
            size="sm"
            // Unavailable keeps the key focusable: its press says why.
            {...(canEquip ? { submit: equipKey } : { onClick: onEquipUnavailable })}
            aria-disabled={!canEquip}
          >
            {equipLabel}
          </Button>
        </div>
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
  readonly onUpgrade: () => void;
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
  onUpgrade,
}: AppearanceFooterProps) {
  if (readOnly) {
    return (
      <Button fullWidth onClick={onUpgrade}>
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
