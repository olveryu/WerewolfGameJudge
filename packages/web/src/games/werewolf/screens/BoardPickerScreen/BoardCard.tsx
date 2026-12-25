/**
 * BoardCard — single board card: a fold (the shared Disclosure, header variant) whose head shows the
 * name, the player count, the faction stats and, folded, the key role chips (KeyRoleRow). The list keeps which
 * card is open (one at a time), so the open card survives a category switch that unmounts it.
 */
import '@/games/werewolf/components/faction.css';
import './BoardCard.css';

import {
  getPlayerCount,
  type PresetBoard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import pines from '@/assets/journal/pines.svg';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { RolePortrait } from '@/components/RolePortrait';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import { createWerewolfBoardInfoSections } from '@/games/werewolf/boardRoles';
import { FactionStatBadges } from '@/games/werewolf/components/FactionStatBadges';
import { getKeyRoles } from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import { TESTIDS } from '@/testids';

import { KeyRoleRow } from './KeyRoleRow';

interface BoardCardProps {
  readonly template: PresetBoard;
  readonly isOpen: boolean;
  /** The reader opened or closed this card. */
  readonly onOpenChange: (name: PresetName, open: boolean) => void;
  /** Omitted in the guide, which only browses boards: no select button. */
  readonly onSelect?: (name: PresetName) => void;
  readonly onRolePress: (roleId: RoleId) => void;
  readonly onStrategyPress: (name: PresetName) => void;
}

/** Board card component. */
export function BoardCard({
  template,
  isOpen,
  onOpenChange,
  onSelect,
  onRolePress,
  onStrategyPress,
}: BoardCardProps) {
  const [firstKeyRole, ...otherKeyRoles] = getKeyRoles(template.roles, Number.POSITIVE_INFINITY);
  const specialCount = template.roles.filter((r) => r !== 'wolf' && r !== 'villager').length;

  return (
    <article className="board-card" data-expanded={isOpen}>
      <Disclosure
        variant="header"
        customMarker
        open={isOpen}
        onOpenChange={(open) => onOpenChange(template.name, open)}
        name={null}
        testId={TESTIDS.boardCardHeader(template.name)}
        header={(headOpen) => (
          <span className={`board-card-header ink-scene${headOpen ? ' board-paper' : ''}`}>
            {headOpen && <InkWash src={pines} className="ink-landscape" />}
            {firstKeyRole && (
              <span className="board-card-art">
                <RolePortrait
                  image={getRolePortrait(firstKeyRole.roleId)}
                  size="fill"
                  loading="lazy"
                />
              </span>
            )}
            <span className="board-card-details">
              <span className="board-card-title-row">
                <span className="board-card-title">{template.name}</span>
                <span className="board-card-fold">
                  {headOpen ? '收起' : '展开'}
                  <InkIcon name="down" />
                </span>
              </span>
              <span className="board-card-stats">
                <span>{getPlayerCount(template.roles)}人</span>
                <FactionStatBadges roles={template.roles} />
              </span>
              {!headOpen && firstKeyRole !== undefined && (
                <KeyRoleRow
                  keyRoles={[firstKeyRole, ...otherKeyRoles]}
                  specialCount={specialCount}
                />
              )}
            </span>
          </span>
        )}
      >
        <div className="board-card-expanded">
          <hr className="board-card-divider" />
          <BoardInfoContent
            sections={createWerewolfBoardInfoSections(template.roles)}
            footer={null}
            onRolePress={onRolePress}
            brush
          />
        </div>
        <div className="board-card-actions" data-layout={onSelect === undefined ? 'guide' : 'pair'}>
          <Button
            variant={onSelect === undefined ? 'primary' : 'secondary'}
            data-testid={TESTIDS.boardCardStrategyButton(template.name)}
            onClick={() => onStrategyPress(template.name)}
          >
            <InkIcon name="book" /> 查看攻略
          </Button>
          {onSelect !== undefined && (
            <Button
              variant="primary"
              data-testid={TESTIDS.boardCardSelectButton(template.name)}
              onClick={() => onSelect(template.name)}
            >
              以此为基础
            </Button>
          )}
        </div>
      </Disclosure>
    </article>
  );
}
