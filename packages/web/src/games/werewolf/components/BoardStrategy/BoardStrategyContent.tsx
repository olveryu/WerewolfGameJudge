/**
 * BoardStrategyContent — one preset board's strategy guide, read top-down: the board in one play
 * line; one headline per side, each opening that side's points; then 「更多」, which folds the
 * first-night decisions, the common pitfalls and the board's role rules (rendered from each role's
 * own copy, the one rule source). Each shared fold names its side in that faction's ink.
 */
import './BoardStrategy.css';

import {
  getPresetBoard,
  getRoleCard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import { Disclosure, type DisclosureTone } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { RolePortrait } from '@/components/RolePortrait';
import { PlacedHeading } from '@/components/SectionHeading';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';

import {
  BOARD_STRATEGY,
  type BoardStrategy,
  type ExtraStrategy,
  type StrategyLine,
} from './boardStrategyData';

/** Base cards every player knows; the rule section lists the board's other roles. */
const BASE_ROLE_IDS: ReadonlySet<RoleId> = new Set<RoleId>(['wolf', 'villager']);

interface SideSection {
  readonly key: string;
  readonly label: string;
  readonly tone: DisclosureTone;
  readonly headline: StrategyLine;
  readonly items: readonly StrategyLine[];
}

function buildExtraSide(extra: ExtraStrategy): SideSection {
  const label = extra.kind === 'thirdParty' ? '第三方' : getRoleCard(extra.roleId).displayName;
  return { key: 'extra', label, tone: 'third', headline: extra.headline, items: extra.items };
}

function buildSides(data: BoardStrategy): readonly SideSection[] {
  return [
    {
      key: 'good',
      label: '好人',
      tone: 'good',
      headline: data.goodHeadline,
      items: data.goodStrategy,
    },
    {
      key: 'wolf',
      label: '狼人',
      tone: 'evil',
      headline: data.wolfHeadline,
      items: data.wolfStrategy,
    },
    ...(data.extraStrategy === undefined ? [] : [buildExtraSide(data.extraStrategy)]),
  ];
}

/** Mark only the first authored role reference, even when the same role is mentioned again. */
function StrategyCopy({ line }: { readonly line: StrategyLine }) {
  const role = line.roleIds[0];
  if (role === undefined) return line.text;
  const before = line.literals[0];
  if (before === undefined) throw new Error('[FAIL-FAST] Missing strategy prefix');
  const name = getRoleCard(role).displayName;
  return (
    <>
      {before}
      <strong className="ink-focus">{name}</strong>
      {line.text.slice(before.length + name.length)}
    </>
  );
}

function StrategyList({ items }: { readonly items: readonly StrategyLine[] }) {
  return (
    <ul className="ink-ticks" role="list">
      {items.map((item) => (
        <li key={item.text}>
          <span>
            <StrategyCopy line={item} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function BoardStrategyContent({ boardName }: { readonly boardName: PresetName }) {
  const data = BOARD_STRATEGY[boardName];
  const roles = [...new Set(getPresetBoard(boardName).roles)];
  const leadRoles = [
    ...new Set([
      ...data.oneLine.roleIds,
      ...roles.filter((role) => role === 'wolf'),
      ...data.goodHeadline.roleIds,
      ...data.wolfHeadline.roleIds,
    ]),
  ].slice(0, 2);
  return (
    <div className="board-strategy">
      <div className="board-strategy-meta-row">
        <span className="board-strategy-meta-chip">难度 {data.difficulty}/5</span>
        <span className="board-strategy-meta-chip">{data.recommendLevel}</span>
        {data.tags.map((tag) => (
          <span key={tag} className="board-strategy-tag">
            {tag}
          </span>
        ))}
      </div>

      <div className="ink-note board-strategy-lead">
        <div>
          <PlacedHeading className="ink-underline board-strategy-title">对局要点</PlacedHeading>
          <p className="board-strategy-one-line">
            <StrategyCopy line={data.oneLine} />
          </p>
        </div>
        {leadRoles.length > 0 && (
          <div className="board-strategy-portraits">
            {leadRoles.map((role) => (
              <RolePortrait key={role} image={getRolePortrait(role)} size="lg" />
            ))}
          </div>
        )}
      </div>

      <div className="board-strategy-folds" role="group" aria-label="各方要点">
        {buildSides(data).map((side) => (
          <Disclosure
            key={side.key}
            variant="ruled"
            label={side.label}
            gist={side.headline.text}
            tone={side.tone}
          >
            <StrategyList items={side.items} />
          </Disclosure>
        ))}
        <Disclosure variant="ruled" label="更多" gist={null} tone="neutral">
          <section className="board-strategy-more">
            <PlacedHeading className="board-strategy-more-title">
              <InkIcon name="moon" />
              首夜关键决策
            </PlacedHeading>
            <StrategyList items={data.firstNight} />
          </section>
          <section className="board-strategy-more ink-aside">
            <PlacedHeading className="board-strategy-more-title">
              <InkIcon name="alert" />
              常见翻车
            </PlacedHeading>
            <ul className="board-strategy-pitfalls">
              {data.pitfalls.map((line) => (
                <li key={line.text}>
                  <StrategyCopy line={line} />
                </li>
              ))}
            </ul>
          </section>
          <section className="board-strategy-more">
            <PlacedHeading className="board-strategy-more-title">
              <InkIcon name="book" />
              本板角色规则
            </PlacedHeading>
            <dl className="board-strategy-roles">
              {roles
                .filter((id) => !BASE_ROLE_IDS.has(id))
                .map((id) => {
                  const card = getRoleCard(id);
                  return (
                    <div key={id}>
                      <dt className="ink-circle">{card.displayName}</dt>
                      <dd>{card.description}</dd>
                    </div>
                  );
                })}
            </dl>
          </section>
        </Disclosure>
      </div>
    </div>
  );
}
