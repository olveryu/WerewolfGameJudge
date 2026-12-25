/**
 * GameRules — the one rules layout of every game (the guide page and the room's rules dialog render
 * the same thing). A game hands over a `GameRulesDoc` built with `defineGameRules` (data only;
 * nothing here is game-specific):
 *
 * - the hero: the game's cover (on the page only; a room already shows its game), the heading and
 *   the key numbers;
 * - 快速上手: the goal, the round as a four-stage loop, one card per seat at the table (目标 / 要做 /
 *   知道 …) and the product notices;
 * - 完整规则: every rule section in full.
 *
 * A game without rounds or a winner (the party toolbox) has `quickStart: null`: only the hero and
 * the full rules, no tabs. Inside a room a game may add its own section (this room's board and
 * house rules) as the first tab, 本局.
 */
import './GameRules.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { useState } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import type { IoniconName } from '@/components/icons/IonIcon';
import { InkIcon, type InkIconName } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { type ReadingFacts, ReadingRows } from '@/components/ReadingRows';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

/** Game documents name the subject. A new subject must have artwork before it can ship. */
const RULE_MARKS = {
  'albums-outline': 'papers',
  'book-outline': 'book',
  'brush-outline': 'brush',
  'chatbubble-ellipses-outline': 'chat',
  'chatbubble-outline': 'chat',
  'chatbubbles-outline': 'chat',
  'checkbox-outline': 'check',
  'checkmark-circle-outline': 'check',
  'cloud-offline-outline': 'offline',
  'create-outline': 'pen',
  'document-outline': 'papers',
  'document-text-outline': 'papers',
  'eye-outline': 'eye',
  'flag-outline': 'flag',
  'flash-outline': 'lightning',
  'flask-outline': 'flask',
  'game-controller-outline': 'game',
  'gift-outline': 'gift',
  'hand-left-outline': 'select',
  'help-circle-outline': 'question',
  'images-outline': 'picture',
  'information-circle-outline': 'info',
  'layers-outline': 'papers',
  'locate-outline': 'target',
  'lock-closed-outline': 'lock',
  'moon-outline': 'moon',
  'people-outline': 'group',
  'person-outline': 'profile',
  'person-remove-outline': 'remove',
  'play-outline': 'play',
  'refresh-outline': 'loop',
  'ribbon-outline': 'medal',
  'search-outline': 'search',
  'shield-checkmark-outline': 'shield',
  'sparkles-outline': 'spark',
  'stop-circle-outline': 'stop',
  'sunny-outline': 'sun',
  'swap-horizontal-outline': 'swap',
  'text-outline': 'text',
  'timer-outline': 'time',
  'trophy-outline': 'trophy',
  'volume-high-outline': 'voice',
  'warning-outline': 'alert',
  'water-outline': 'drop',
} as const satisfies Partial<Record<IoniconName, InkIconName>>;
type RuleMark = keyof typeof RULE_MARKS;

/** A key number of the game (players, rounds). Values come from engine constants. */
export interface RuleFact {
  readonly label: string;
  readonly value: string;
}

/** Authors split a sentence at its one key phrase; the punctuation belongs to the surrounding text. */
type RuleText =
  string | { readonly before?: string; readonly focus: string; readonly after?: string };

function RuleCopy({ text }: { readonly text: RuleText }) {
  if (typeof text === 'string') return text;
  return (
    <>
      {text.before}
      <strong className="ink-focus">{text.focus}</strong>
      {text.after}
    </>
  );
}

interface ExamplePlayer {
  readonly seat: number;
  readonly name: string;
  readonly avatarUrl: string;
}

interface ScoringExample {
  readonly illustration: string;
  readonly ballot: string;
  readonly title: string;
  readonly subject: string;
  readonly creator: ExamplePlayer;
  readonly creatorLabel: string;
  readonly cases: readonly {
    readonly voter: ExamplePlayer;
    readonly choice: string;
    readonly label: string;
    readonly correct: boolean;
    readonly recipient: ExamplePlayer;
    readonly credit: string;
    readonly points: string;
  }[];
  readonly bonusTitle: string;
  readonly bonuses: ReadingFacts;
}

function ExampleName({ player }: { readonly player: ExamplePlayer }) {
  return (
    <span className="game-rules-example-name">
      <Avatar
        userId={`example-${player.seat}`}
        avatarUrl={player.avatarUrl}
        size={31}
        loading="lazy"
      />
      <b>{player.seat + 1}</b>
      {player.name}
    </span>
  );
}

function ScoreExample({ example }: { readonly example: ScoringExample }) {
  return (
    <div className="game-rules-example">
      <div className="game-rules-example-subject">
        <InkWash src={example.illustration} />
        <div>
          {example.title}
          <strong>{example.subject}</strong>
          <div>
            <ExampleName player={example.creator} />
            {example.creatorLabel}
          </div>
        </div>
      </div>
      {example.cases.map((item) => (
        <div className="game-rules-example-case" key={item.choice} data-correct={item.correct}>
          <ExampleName player={item.voter} />
          <InkWash src={example.ballot} />
          <span className="game-rules-example-choice">
            <b>{item.label}</b>
            {item.choice}
          </span>
          <ExampleName player={item.recipient} />
          <span className="game-rules-example-credit">
            {item.credit}
            <strong>{item.points}</strong>
          </span>
        </div>
      ))}
      <strong>{example.bonusTitle}</strong>
      <div className="game-rules-example-bonuses">
        {example.bonuses.map(([label, points], index) => (
          <span key={label}>
            <b style={{ '--step': index }}>{points}</b>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** One rule: a decorative icon, a bold name and its full text. */
export interface RuleItem {
  readonly icon: RuleMark;
  readonly title: string;
  readonly description:
    | RuleText
    | { readonly rows: ReadingFacts; readonly example?: ScoringExample }
    | { readonly steps: readonly string[] }
    | { readonly track: readonly string[]; readonly note?: string }
    | { readonly ticks: readonly string[] };
}

function RuleDescription({ content }: { readonly content: RuleItem['description'] }) {
  if (typeof content === 'string' || 'focus' in content) {
    return (
      <p className="game-rules-item-description">
        <RuleCopy text={content} />
      </p>
    );
  }
  if ('rows' in content)
    return (
      <>
        {content.example && <ScoreExample example={content.example} />}
        <ReadingRows rows={content.rows} />
      </>
    );
  if ('track' in content)
    return (
      <>
        <ol className="game-rules-track" role="list">
          {content.track.map((label, index) => (
            <li key={index}>
              <span className="ink-number">{index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        {content.note && <p className="game-rules-item-description">{content.note}</p>}
      </>
    );
  if ('steps' in content)
    return (
      <ol className="ink-steps">
        {content.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    );
  return (
    <ul className="ink-ticks" role="list">
      {content.ticks.map((tick) => (
        <li key={tick}>{tick}</li>
      ))}
    </ul>
  );
}

/** Rules grouped under one heading. */
export interface RuleSection {
  readonly title: string;
  /** Never empty (checked by `defineGameRules`); a list because some are derived from data. */
  readonly items: readonly RuleItem[];
}

/** Room guides read the same public settings as the configuration panel. */
export function roomSettingsRules(settings: readonly RuleFact[]): RuleSection {
  return {
    title: '本局规则',
    items: [
      {
        icon: 'layers-outline',
        title: '本局设置',
        description: { rows: settings.map(({ label, value }) => [label, value] as const) },
      },
    ],
  };
}

/**
 * One stage of the round: an icon, a short name and a shorter note. The note is written as its
 * phrases, each kept whole on its line, so a narrow cell wraps between phrases rather than between
 * any two characters (CJK text breaks anywhere otherwise). A phrase wider than the cell would still
 * break inside, so `defineGameRules` caps each phrase at `FLOW_PHRASE_MAX_EM`.
 */
export interface FlowNode {
  readonly icon: RuleMark;
  readonly title: string;
  readonly note: readonly [string, ...string[]];
}

/** Four stages in reading order, followed by what repeats. */
export interface RuleFlow {
  readonly nodes: readonly [FlowNode, FlowNode, FlowNode, FlowNode];
  /** Index of the stage the loop goes back to. */
  readonly loopFrom: 0 | 1 | 2 | 3;
  /**
   * What repeats, written as its phrases like a stage note: a wrapped line breaks between phrases,
   * never inside a word. The line spans the stages it repeats, so it is not capped like a note; a
   * phrase wider than the line wraps inside itself.
   */
  readonly loop: readonly [string, ...string[]];
}

const ROW_ICONS = {
  goal: null,
  action: 'check',
  knowledge: 'eye',
  skill: 'lightning',
  caution: 'alert',
  condition: 'info',
} as const satisfies Record<string, InkIconName | null>;

type PerspectiveRow = readonly [kind: keyof typeof ROW_ICONS, label: string, text: RuleText];

/** One seat at the table: its art (a role portrait, or an icon), its name and its rows. */
export interface RulePerspective {
  readonly title: string;
  readonly art: RolePortraitImage | RuleMark;
  readonly rows: readonly [PerspectiveRow, ...PerspectiveRow[]];
}

/** The 快速上手 tab: the loop and one card per seat. */
export interface RulesQuickStart {
  readonly flow: RuleFlow;
  readonly perspectives: readonly [RulePerspective, ...RulePerspective[]];
}

/** A game's rules as data. Every field is required; `defineGameRules` checks what types cannot. */
export interface GameRulesDoc {
  readonly gameType: GameType;
  /** The page and dialog title (「你画我猜玩法」). */
  readonly title: string;
  readonly heading: string;
  /** What the game is, in a sentence or two: the goal over the loop. */
  readonly intro: string;
  readonly facts: readonly [RuleFact, ...RuleFact[]];
  /** `null` for a game without rounds or a winner: no 快速上手 tab. */
  readonly quickStart: RulesQuickStart | null;
  readonly sections: readonly [RuleSection, ...RuleSection[]];
  /** What the app does not do (product boundary); empty when there is nothing to say. */
  readonly notices: readonly string[];
}

/** Where the rules are read: their own page (with the cover) or a room's panel (without). */
export type GameRulesPlacement = 'page' | 'room';

/** Keep stage captions and titles brief even when the flow reflows into a vertical list. */
const FLOW_PHRASE_MAX_EM = 4;
const FLOW_TITLE_MAX_EM = 3;
/** A digit or a space: at most 0.6em in the sans face, in tenths so the sum stays exact. */
const DIGIT_OR_SPACE = /[0-9 ]/;
const DIGIT_OR_SPACE_TENTHS = 6;

function phraseEm(phrase: string): number {
  let tenths = 0;
  for (const character of phrase) {
    // Anything else (CJK, a Latin capital at about 0.9em) is counted as a full em.
    tenths += DIGIT_OR_SPACE.test(character) ? DIGIT_OR_SPACE_TENTHS : 10;
  }
  return tenths / 10;
}

function fail(gameType: GameType, problem: string): never {
  throw new Error(`[FAIL-FAST] game rules of ${gameType}: ${problem}`);
}

function requireUnique(gameType: GameType, what: string, keys: readonly string[]): void {
  const duplicate = keys.find((key, index) => keys.indexOf(key) !== index);
  if (duplicate !== undefined) fail(gameType, `duplicate ${what} 「${duplicate}」`);
}

function requireText(gameType: GameType, what: string, text: string): void {
  if (text.trim() === '') fail(gameType, `empty ${what}`);
}

/**
 * Checks a game's rules where they are declared (module load), so a broken doc stops the build and
 * every test that imports it: every text the layout draws is non-empty, the keys it renders by are
 * unique, and every flow stage title and note phrase fits a stage cell.
 */
export function defineGameRules<const Doc extends GameRulesDoc>(doc: Doc): Doc {
  const { gameType } = doc;
  const text = (what: string, value: string) => requireText(gameType, what, value);
  const copy = (what: string, value: RuleText) => {
    if (typeof value === 'string') text(what, value);
    else text(`focus in ${what}`, value.focus);
  };
  text('title', doc.title);
  text('heading', doc.heading);
  text('intro', doc.intro);
  for (const fact of doc.facts) {
    text('fact label', fact.label);
    text(`value of fact 「${fact.label}」`, fact.value);
  }
  requireUnique(
    gameType,
    'fact',
    doc.facts.map((fact) => fact.label),
  );
  for (const section of doc.sections) {
    text('section title', section.title);
    if (section.items.length === 0) fail(gameType, `no rule in 「${section.title}」`);
    for (const item of section.items) {
      text(`rule title in 「${section.title}」`, item.title);
      const detail = item.description;
      const name = `rule 「${item.title}」`;
      if (typeof detail === 'string' || 'focus' in detail) copy(name, detail);
      else {
        const entries =
          'rows' in detail
            ? detail.rows.map(([label, value]) => {
                text(name, value);
                return label;
              })
            : 'steps' in detail
              ? detail.steps
              : 'ticks' in detail
                ? detail.ticks
                : detail.track;
        if (!entries.length) fail(gameType, `empty ${name}`);
        for (const entry of entries) text(name, entry);
        if ('track' in detail) {
          if (detail.note !== undefined) text(name, detail.note);
        } else requireUnique(gameType, name, entries);
      }
    }
    requireUnique(
      gameType,
      `rule in 「${section.title}」`,
      section.items.map((item) => item.title),
    );
  }
  requireUnique(
    gameType,
    'section',
    doc.sections.map((section) => section.title),
  );
  for (const notice of doc.notices) text('notice', notice);
  requireUnique(gameType, 'notice', doc.notices);
  if (doc.quickStart !== null) {
    const { flow, perspectives } = doc.quickStart;
    for (const node of flow.nodes) {
      text('flow stage title', node.title);
      const titleEm = phraseEm(node.title);
      if (titleEm > FLOW_TITLE_MAX_EM) {
        fail(
          gameType,
          `flow stage title 「${node.title}」 is ${titleEm}em, wider than a stage cell (${FLOW_TITLE_MAX_EM}em); shorten it`,
        );
      }
      for (const phrase of node.note) {
        text(`note phrase of flow stage 「${node.title}」`, phrase);
        const em = phraseEm(phrase);
        if (em > FLOW_PHRASE_MAX_EM) {
          fail(
            gameType,
            `note phrase 「${phrase}」 of flow stage 「${node.title}」 is ${em}em, wider than a stage cell (${FLOW_PHRASE_MAX_EM}em); split it into phrases`,
          );
        }
      }
      requireUnique(gameType, `note phrase of flow stage 「${node.title}」`, node.note);
    }
    requireUnique(
      gameType,
      'flow stage',
      flow.nodes.map((node) => node.title),
    );
    for (const phrase of flow.loop) text('flow loop phrase', phrase);
    requireUnique(gameType, 'flow loop phrase', flow.loop);
    for (const seat of perspectives) {
      text('perspective title', seat.title);
      for (const [, label, row] of seat.rows) {
        text(`row label of 「${seat.title}」`, label);
        copy(`row 「${label}」 of 「${seat.title}」`, row);
      }
      requireUnique(
        gameType,
        `row of 「${seat.title}」`,
        seat.rows.map(([, label]) => label),
      );
    }
    requireUnique(
      gameType,
      'perspective',
      perspectives.map((seat) => seat.title),
    );
  }
  return doc;
}

export function GameRules({
  doc,
  placement,
  room,
}: {
  readonly doc: GameRulesDoc;
  readonly placement: GameRulesPlacement;
  /** This room's own rules (board, house rules), the first tab 本局; `null` everywhere else. */
  readonly room: RuleSection | null;
}) {
  return (
    <div
      className="game-rules"
      data-testid={TESTIDS.gameGuideScreenRoot(doc.gameType)}
      data-placement={placement}
    >
      <RulesHero doc={doc} placement={placement} />
      {/* The rules' parts sit under the rules' own heading, one level down from where it is placed. */}
      <NestedHeadings>
        {doc.quickStart === null && room === null ? (
          <>
            <p className="ink-note">{doc.intro}</p>
            <RulesSections sections={doc.sections} />
            <RulesNotices notices={doc.notices} />
          </>
        ) : (
          <RulesTabs doc={doc} quickStart={doc.quickStart} room={room} />
        )}
      </NestedHeadings>
    </div>
  );
}

function logCoverFailure(gameType: GameType, url: string): void {
  assetLog.warn('规则页封面加载失败', { gameType, url });
}

function RulesHero({
  doc,
  placement,
}: {
  readonly doc: GameRulesDoc;
  readonly placement: GameRulesPlacement;
}) {
  const { gameType } = doc;
  const cover = placement === 'page' ? gameGuideCover(gameType) : null;
  return (
    <header className="game-rules-hero">
      {cover !== null && (
        <img
          crossOrigin="anonymous"
          className="game-rules-cover"
          src={cover}
          alt=""
          fetchPriority="high"
          width={960}
          height={320}
          onError={() => logCoverFailure(gameType, cover)}
        />
      )}
      <PlacedHeading className="game-rules-heading" data-testid={TESTIDS.gameGuideHeading}>
        {doc.heading}
      </PlacedHeading>
      <ul className="game-rules-facts" aria-label="关键数字">
        {doc.facts.map((fact) => (
          <li key={fact.label}>
            <span className="game-rules-fact-label">{fact.label}</span>
            <span className="game-rules-fact-value">{fact.value}</span>
          </li>
        ))}
      </ul>
    </header>
  );
}

/** Setup and the public reference show the same stages without the guide's detail. */
export function GameFlowStrip({ flow }: { readonly flow: RuleFlow }) {
  return (
    <div className="game-rules-strip">
      <div className="game-rules-flow">
        <FlowStages flow={flow} compact />
      </div>
    </div>
  );
}

function FlowStages({
  flow,
  compact = false,
}: {
  readonly flow: RuleFlow;
  readonly compact?: boolean;
}) {
  return (
    <ol role="list" aria-label="游戏流程">
      {flow.nodes.map((node, index) => (
        <li key={node.title} className="game-rules-flow-cell">
          {index > 0 && (
            <span className="game-rules-flow-arrow" aria-hidden>
              <InkIcon name="next" />
            </span>
          )}
          <span className="game-rules-flow-node">
            <InkIcon name={RULE_MARKS[node.icon]} className="game-rules-flow-art" />
            <span className="game-rules-flow-title">{node.title}</span>
            {!compact && (
              <span className="game-rules-flow-note">
                <FlowPhrases phrases={node.note} />
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The round as a loop: stage tiles joined by arrows, the loop drawn under the stages it repeats. */
function RulesFlow({ intro, flow }: { readonly intro: string; readonly flow: RuleFlow }) {
  return (
    <section className="game-rules-glance">
      <PlacedHeading className="ink-note game-rules-goal">{intro}</PlacedHeading>
      <RuleChapter number={1} title="流程速览" />
      <div className="game-rules-flow" data-testid={TESTIDS.gameRulesFlow}>
        <FlowStages flow={flow} />
        <p className="game-rules-flow-loop" data-loop-from={flow.loopFrom}>
          <InkIcon name="loop" className="game-rules-flow-loop-icon" />
          <span className="game-rules-return">回到{flow.nodes[flow.loopFrom].title} · </span>
          <FlowPhrases phrases={flow.loop} />
        </p>
      </div>
    </section>
  );
}

/**
 * Keep phrases together when they fit. `defineGameRules` keeps them unique, so a phrase is its key.
 */
function FlowPhrases({ phrases }: { readonly phrases: readonly string[] }) {
  return phrases.map((phrase) => (
    <span key={phrase} className="game-rules-flow-phrase">
      {phrase}
    </span>
  ));
}

/** Below the hero, under the first screen on the page: lazy, so the page push does not wait on it. */
function PerspectiveArt({ art }: { readonly art: RulePerspective['art'] }) {
  return (
    <span className="game-rules-perspective-art" aria-hidden>
      {typeof art === 'string' ? (
        <InkIcon name={RULE_MARKS[art]} />
      ) : (
        <RolePortrait image={art} size="lg" loading="lazy" />
      )}
    </span>
  );
}

function RulesPerspectives({
  perspectives,
}: {
  readonly perspectives: RulesQuickStart['perspectives'];
}) {
  return (
    <ul className="game-rules-perspectives">
      {perspectives.map((seat) => (
        <li key={seat.title} className="game-rules-perspective">
          <PerspectiveArt art={seat.art} />
          <div className="game-rules-perspective-body">
            <PlacedHeading className="game-rules-perspective-title ink-underline">
              {seat.title}
            </PlacedHeading>
            <dl className="game-rules-perspective-rows">
              {seat.rows.map(([kind, label, text]) => {
                const icon = ROW_ICONS[kind];
                return (
                  <div key={label} className="game-rules-perspective-row" data-kind={kind}>
                    <dt className={kind === 'goal' ? 'ink-circle' : undefined}>
                      {icon !== null && <InkIcon name={icon} />}
                      {label}
                    </dt>
                    <dd>
                      <RuleCopy text={text} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        </li>
      ))}
    </ul>
  );
}

function RulesNotices({ notices }: { readonly notices: readonly string[] }) {
  return notices.map((notice) => (
    <p key={notice} className="game-rules-notice ink-aside">
      <InkIcon name="info" className="game-rules-notice-icon" />
      <span>{notice}</span>
    </p>
  ));
}

function RuleChapter({
  number,
  title,
  testId,
}: {
  readonly number: number;
  readonly title: string;
  readonly testId?: string;
}) {
  return (
    <div className="game-rules-chapter">
      <span className="ink-number" aria-hidden>
        {number}
      </span>
      <PlacedHeading className="game-rules-section-title" data-testid={testId}>
        {title}
      </PlacedHeading>
    </div>
  );
}

function RulesSections({ sections }: { readonly sections: readonly RuleSection[] }) {
  return sections.map((section, index) => (
    <section key={section.title} className="game-rules-section">
      <RuleChapter
        number={index + 1}
        title={section.title}
        testId={TESTIDS.gameGuideSectionTitle}
      />
      <ul className="game-rules-items">
        {section.items.map((item) => (
          <li
            key={item.title}
            className="game-rules-item"
            data-example={
              typeof item.description !== 'string' &&
              'rows' in item.description &&
              item.description.example
                ? true
                : undefined
            }
          >
            <span className="game-rules-item-icon" aria-hidden>
              <InkIcon name={RULE_MARKS[item.icon]} />
            </span>
            <div className="game-rules-item-text">
              <p className="game-rules-item-title ink-underline">{item.title}</p>
              <RuleDescription content={item.description} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  ));
}

type RulesTab = 'room' | 'play' | 'full';

function tabItem(value: RulesTab, label: string) {
  return { value, label, testId: TESTIDS.gameRulesTab(value) };
}

/** 本局 (a room with its own rules) · 快速上手 (a game with rounds) · 完整规则. */
function RulesTabs({
  doc,
  quickStart,
  room,
}: {
  readonly doc: GameRulesDoc;
  readonly quickStart: RulesQuickStart | null;
  readonly room: RuleSection | null;
}) {
  const items = [
    ...(room === null ? [] : [tabItem('room', '本局')]),
    ...(quickStart === null ? [] : [tabItem('play', '快速上手')]),
    tabItem('full', '完整规则'),
  ];
  const [tab, setTab] = useState<string>(
    room !== null ? 'room' : quickStart !== null ? 'play' : 'full',
  );
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabList label="规则" variant="segmented" scope="section" items={items} />
      {room !== null && (
        <TabPanel value="room">
          <div className="game-rules-tab">
            <RulesSections sections={[room]} />
          </div>
        </TabPanel>
      )}
      {quickStart !== null && (
        <TabPanel value="play">
          <div className="game-rules-tab">
            <RulesFlow intro={doc.intro} flow={quickStart.flow} />
            <RuleChapter number={2} title="不同身份怎么做" />
            <RulesPerspectives perspectives={quickStart.perspectives} />
            <RulesNotices notices={doc.notices} />
          </div>
        </TabPanel>
      )}
      <TabPanel value="full">
        <div className="game-rules-tab">
          {quickStart === null && <p className="ink-note">{doc.intro}</p>}
          <RulesSections sections={doc.sections} />
          <RulesNotices notices={doc.notices} />
        </div>
      </TabPanel>
    </Tabs>
  );
}
