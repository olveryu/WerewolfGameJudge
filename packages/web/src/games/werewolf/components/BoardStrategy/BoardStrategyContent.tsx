/**
 * BoardStrategyContent — one preset board's strategy guide, read top-down: the board in one play
 * line; one headline per side, each opening that side's points; then 「更多」, which folds the
 * first-night decisions, the common pitfalls and the board's role rules (rendered from each role's
 * own copy, the one rule source). Every fold is the shared `Disclosure`; each side keeps its colour
 * bar (the faction it speaks for).
 */
import './BoardStrategy.css';

import {
  getPresetBoard,
  getRoleCard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import { Disclosure, type DisclosureTone } from '@/components/Disclosure';
import { PlacedHeading } from '@/components/SectionHeading';

import {
  BOARD_STRATEGY,
  type BoardStrategy,
  type ExtraStrategy,
  type StrategyLine,
} from './boardStrategyData';

/** Base cards every player knows; the rule section lists the board's other roles. */
const BASE_ROLE_IDS: ReadonlySet<RoleId> = new Set<RoleId>(['wolf', 'villager']);

/** Colour bar of a section under 「更多」: a warning, or a supporting tone. */
type MoreAccent = 'warning' | 'muted';

interface SideSection {
  readonly key: string;
  readonly label: string;
  readonly tone: DisclosureTone;
  readonly headline: StrategyLine;
  readonly items: readonly StrategyLine[];
}

interface MoreSection {
  readonly key: string;
  readonly title: string;
  readonly accent: MoreAccent;
  readonly items: readonly string[];
}

/** Each special role of the board once, in board order, with its own rule copy. */
function buildRoleRules(roles: readonly RoleId[]): readonly string[] {
  return [...new Set(roles)]
    .filter((roleId) => !BASE_ROLE_IDS.has(roleId))
    .map((roleId) => {
      const card = getRoleCard(roleId);
      return `${card.displayName}：${card.description}`;
    });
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

function buildMore(boardName: PresetName, data: BoardStrategy): readonly MoreSection[] {
  return [
    {
      key: 'firstNight',
      title: '首夜关键决策',
      accent: 'warning',
      items: data.firstNight.map((line) => line.text),
    },
    {
      key: 'pitfalls',
      title: '常见翻车',
      accent: 'muted',
      items: data.pitfalls.map((line) => line.text),
    },
    {
      key: 'roles',
      title: '本板角色规则',
      accent: 'muted',
      items: buildRoleRules(getPresetBoard(boardName).roles),
    },
  ];
}

function StrategyList({ items }: { readonly items: readonly string[] }) {
  return (
    <ul className="board-strategy-list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function BoardStrategyContent({ boardName }: { readonly boardName: PresetName }) {
  const data = BOARD_STRATEGY[boardName];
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

      <p className="board-strategy-one-line">{data.oneLine.text}</p>

      <div className="board-strategy-folds" role="group" aria-label="各方要点">
        {buildSides(data).map((side) => (
          <Disclosure
            key={side.key}
            variant="ruled"
            label={side.label}
            gist={side.headline.text}
            tone={side.tone}
          >
            <StrategyList items={side.items.map((line) => line.text)} />
          </Disclosure>
        ))}
        <Disclosure variant="ruled" label="更多" gist={null} tone="neutral">
          {buildMore(boardName, data).map((section) => (
            <section key={section.key} className="board-strategy-more" data-accent={section.accent}>
              <PlacedHeading className="board-strategy-more-title">
                <span className="board-strategy-accent" aria-hidden />
                {section.title}
              </PlacedHeading>
              <StrategyList items={section.items} />
            </section>
          ))}
        </Disclosure>
      </div>
    </div>
  );
}
