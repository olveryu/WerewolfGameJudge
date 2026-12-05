/**
 * BoardStrategyContent — accordion content for one preset board's strategy guide.
 *
 * Shows the core gameplay description, the board's role rules (rendered from each role's own copy,
 * the one rule source), the collapsible strategy sections (good faction / wolf faction / third
 * party or one role / first night / pitfalls) and the qualitative overview.
 */
import './BoardStrategy.css';

import {
  getPresetBoard,
  getRoleCard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import IconChevronDown from '~icons/ion/chevron-down';
import IconChevronUp from '~icons/ion/chevron-up';

import { BOARD_STRATEGY, type BoardStrategy, type ExtraStrategy } from './boardStrategyData';

/** Base cards every player knows; the rule section lists the board's other roles. */
const BASE_ROLE_IDS: ReadonlySet<RoleId> = new Set<RoleId>(['wolf', 'villager']);

/** Section colour bar: the faction it speaks for, or the tone of a supporting section. */
type StrategyAccent = 'villager' | 'wolf' | 'third' | 'warning' | 'muted';

interface StrategySection {
  readonly key: string;
  readonly title: string;
  readonly accent: StrategyAccent;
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

function buildExtraSection(extra: ExtraStrategy): StrategySection {
  const title =
    extra.kind === 'thirdParty' ? '第三方策略' : `${getRoleCard(extra.roleId).displayName}策略`;
  return { key: 'extra', title, accent: 'third', items: extra.items.map((line) => line.text) };
}

function buildSections(boardName: PresetName, data: BoardStrategy): StrategySection[] {
  const sections: StrategySection[] = [
    {
      key: 'roles',
      title: '本板角色规则',
      accent: 'muted',
      items: buildRoleRules(getPresetBoard(boardName).roles),
    },
    {
      key: 'good',
      title: '好人方策略',
      accent: 'villager',
      items: data.goodStrategy.map((line) => line.text),
    },
    {
      key: 'wolf',
      title: '狼人方策略',
      accent: 'wolf',
      items: data.wolfStrategy.map((line) => line.text),
    },
  ];
  if (data.extraStrategy !== undefined) sections.push(buildExtraSection(data.extraStrategy));
  sections.push(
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
  );
  return sections;
}

export function BoardStrategyContent({ boardName }: { readonly boardName: PresetName }) {
  const data = BOARD_STRATEGY[boardName];
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(new Set());

  const toggleSection = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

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

      <section className="board-strategy-summary">
        <h3 className="board-strategy-section-title">核心博弈</h3>
        <p className="board-strategy-summary-text">{data.summary.text}</p>
      </section>

      {buildSections(boardName, data).map((section) => {
        const isExpanded = expandedKeys.has(section.key);
        const bodyId = `board-strategy-${section.key}`;
        return (
          <section key={section.key} data-accent={section.accent}>
            <Button
              variant="ghost"
              fullWidth
              aria-expanded={isExpanded}
              aria-controls={bodyId}
              onClick={() => toggleSection(section.key)}
            >
              <span className="board-strategy-accent" aria-hidden />
              <span className="board-strategy-accordion-title">{section.title}</span>
              {isExpanded ? <IconChevronUp aria-hidden /> : <IconChevronDown aria-hidden />}
            </Button>
            {isExpanded && (
              <ul id={bodyId} className="board-strategy-accordion-body">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <div className="board-strategy-meta-analysis">
        <span className="board-strategy-meta-label">主流</span>
        <p className="board-strategy-meta-value">{data.overview.text}</p>
      </div>
    </div>
  );
}
