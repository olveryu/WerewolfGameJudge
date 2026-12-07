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

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { FactionRoleList, FactionStatBadges } from '@/games/werewolf/components/FactionRoleList';
import { getKeyRoles } from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import { TESTIDS } from '@/testids';
import IconBookOutline from '~icons/ion/book-outline';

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
        open={isOpen}
        onOpenChange={(open) => onOpenChange(template.name, open)}
        name={null}
        testId={TESTIDS.boardCardHeader(template.name)}
        header={(headOpen) => (
          <span className="board-card-header">
            <span className="board-card-title-row">
              <span className="board-card-title">{template.name}</span>
              <span className="board-card-players">{getPlayerCount(template.roles)}人</span>
            </span>
            <FactionStatBadges roles={template.roles} />
            {!headOpen && firstKeyRole !== undefined && (
              <KeyRoleRow keyRoles={[firstKeyRole, ...otherKeyRoles]} specialCount={specialCount} />
            )}
          </span>
        )}
      >
        <div className="board-card-expanded">
          <hr className="board-card-divider" />
          <FactionRoleList
            roles={template.roles}
            showStats={false}
            onRolePress={onRolePress}
            showChevrons
          />
          <div
            className="board-card-actions"
            data-layout={onSelect === undefined ? 'guide' : 'pair'}
          >
            <Button
              variant={onSelect === undefined ? 'primary' : 'secondary'}
              size="sm"
              data-testid={TESTIDS.boardCardStrategyButton(template.name)}
              onClick={() => onStrategyPress(template.name)}
            >
              <IconBookOutline aria-hidden />
              查看攻略
            </Button>
            {onSelect !== undefined && (
              <Button
                variant="primary"
                size="sm"
                data-testid={TESTIDS.boardCardSelectButton(template.name)}
                onClick={() => onSelect(template.name)}
              >
                以此为基础
              </Button>
            )}
          </div>
        </div>
      </Disclosure>
    </article>
  );
}
