/**
 * BoardStrategyContent — one preset board's strategy guide, read top-down: the board in one play
 * line; one headline per side, each opening that side's points; then 「更多」, which folds the
 * first-night decisions, the common pitfalls and the board's role rules (rendered from each role's
 * own copy, the one rule source). Each shared fold names its side in that faction's ink.
 */
import './BoardStrategy.css';

import {
  Faction,
  getPresetBoard,
  getRoleCard,
  isWolfRole,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import forest from '@/assets/game-art/werewolf.webp';
import book from '@/assets/journal/book.webp';
import { Disclosure, type DisclosureTone } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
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

function strategyHeader(label: string, gist: string, tone: DisclosureTone, role?: RoleId) {
  return function header(open: boolean) {
    return (
      <span className="board-strategy-side" data-side={tone} data-open={open}>
        {role ? (
          <RolePortrait image={getRolePortrait(role)} size="lg" />
        ) : (
          <InkWash src={book} className="board-strategy-book" />
        )}
        <span className="board-strategy-summary">
          <strong>{label}</strong>
          {gist}
        </span>
        <InkIcon name={open ? 'up' : 'down'} />
      </span>
    );
  };
}

function StrategyList({
  items,
  tone = 'good',
}: {
  readonly items: readonly StrategyLine[];
  readonly tone?: DisclosureTone;
}) {
  return (
    <ol className="board-strategy-points" data-side={tone} role="list">
      {items.map((item, index) => (
        <li key={item.text}>
          <span className="board-strategy-number" aria-hidden>
            {index + 1}
          </span>
          <span>
            <StrategyCopy line={item} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function BoardStrategyContent({
  boardName,
  onExpand,
}: {
  readonly boardName: PresetName;
  readonly onExpand?: () => void;
}) {
  const data = BOARD_STRATEGY[boardName];
  const [openSections, setOpenSections] = useState<Readonly<Record<string, boolean>>>({});
  function section(key: string) {
    return {
      open: openSections[key] === true,
      onOpenChange(open: boolean) {
        setOpenSections((current) => ({ ...current, [key]: open }));
        if (open) onExpand?.();
      },
    };
  }
  const roles = [...new Set(getPresetBoard(boardName).roles)];
  const leadRoles = new Map([
    ['good', roles.find((role) => !isWolfRole(role) && getRoleCard(role).faction === Faction.God)],
    ['wolf', roles.find(isWolfRole)],
  ]);
  return (
    <div className="board-strategy">
      <div className="board-strategy-cover">
        <InkWash src={forest} className="board-strategy-forest" />
        <div className="board-strategy-meta-row">
          <span className="board-strategy-meta-chip">难度 {data.difficulty}/5</span>
          <span className="board-strategy-meta-chip">{data.recommendLevel}</span>
          {data.tags.map((tag) => (
            <span key={tag} className="board-strategy-tag">
              {tag}
            </span>
          ))}
        </div>

        <div className="board-strategy-lead">
          <div>
            <PlacedHeading className="board-strategy-title">对局要点</PlacedHeading>
            <p className="board-strategy-one-line">
              <StrategyCopy line={data.oneLine} />
            </p>
          </div>
        </div>
      </div>

      <div className="board-strategy-folds" role="group" aria-label="各方要点">
        {buildSides(data).map((side) => (
          <Disclosure
            key={side.key}
            variant="header"
            customMarker
            {...section(side.key)}
            testId={null}
            name={null}
            header={strategyHeader(
              side.label,
              side.headline.text,
              side.tone,
              leadRoles.get(side.key),
            )}
          >
            <StrategyList items={side.items} tone={side.tone} />
          </Disclosure>
        ))}
        <Disclosure
          variant="header"
          customMarker
          {...section('more')}
          testId={null}
          name={null}
          header={strategyHeader('更多', '首夜关键决策 · 常见翻车 · 本板角色规则', 'neutral')}
        >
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
                      <dt>
                        <span className="board-strategy-portrait">
                          <RolePortrait image={getRolePortrait(id)} size="fill" />
                        </span>
                        {card.displayName}
                      </dt>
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
