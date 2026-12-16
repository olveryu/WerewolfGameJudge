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
import '@/components/PaperboardPanel.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { useState } from 'react';

import { Badge } from '@/components/Badge';
import { IconMedallion } from '@/components/IconMedallion';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';
import IconInformationCircleOutline from '~icons/ion/information-circle-outline';

/** A key number of the game (players, rounds). Values come from engine constants. */
export interface RuleFact {
  readonly label: string;
  readonly value: string;
}

/** One rule: a decorative icon, a bold name and its full text. */
export interface RuleItem {
  readonly icon: IoniconName;
  readonly title: string;
  readonly description: string;
}

/** Rules grouped under one heading. */
export interface RuleSection {
  readonly title: string;
  /** Never empty (checked by `defineGameRules`); a list because some are derived from data. */
  readonly items: readonly RuleItem[];
}

/**
 * One stage of the round: an icon, a short name and a shorter note. The note is written as its
 * phrases, each kept whole on its line, so a narrow cell wraps between phrases rather than between
 * any two characters (CJK text breaks anywhere otherwise). A phrase wider than the cell would still
 * break inside, so `defineGameRules` caps each phrase at `FLOW_PHRASE_MAX_EM`.
 */
export interface FlowNode {
  readonly icon: IoniconName;
  readonly title: string;
  readonly note: readonly [string, ...string[]];
}

/** The round as a loop: four stages left to right, and what repeats under them. */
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

/** One seat at the table: its art (a role portrait, or an icon), its name and its rows. */
export interface RulePerspective {
  readonly title: string;
  readonly art: RolePortraitImage | IoniconName;
  /** [label, text] pairs: 目标 / 要做 / 知道 / 得分 / 可以 … */
  readonly rows: readonly [readonly [string, string], ...(readonly [string, string])[]];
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
  /**
   * The game's cover art (`@/assets/game-art/<game>.webp`), the same file as its home card's
   * `artUrl`; `null` only while a new game has no cover yet (its home card has no art either).
   */
  readonly cover: string | null;
  readonly facts: readonly [RuleFact, ...RuleFact[]];
  /** `null` for a game without rounds or a winner: no 快速上手 tab. */
  readonly quickStart: RulesQuickStart | null;
  readonly sections: readonly [RuleSection, ...RuleSection[]];
  /** What the app does not do (product boundary); empty when there is nothing to say. */
  readonly notices: readonly string[];
}

/** Where the rules are read: their own page (with the cover) or a room's panel (without). */
export type GameRulesPlacement = 'page' | 'room';

/**
 * The widest a flow note phrase may be, in caption ems. The note line is at least this wide
 * (GameRules.css `.game-rules-flow-note`, given it as `--game-rules-phrase-max`), so a phrase within
 * it never breaks; in a cell narrower than the line, the line takes the cell's tight side paddings.
 * Below 600px a room's rules panel is a sheet that spans the viewport, so the narrowest cell is that
 * sheet at a 360px viewport: 56px on the e2e/visual baseline werewolf-room-rules-quickstart-360
 * (63px at 390px on werewolf-room-rules-quickstart; 66px on the rules page at 390px,
 * secrethitler-rules-quickstart). Inside the node's side paddings (2 × --space-tight, 8px) that
 * leaves 48px, which holds four 12px CJK characters.
 */
const FLOW_PHRASE_MAX_EM = 4;
/**
 * A stage title is one line in the title face (16px): three characters are the same 48px, so it
 * stays on one line in the same narrowest cell (`.game-rules-flow-title` does not wrap).
 */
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
      text(`rule 「${item.title}」`, item.description);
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
      for (const [label, row] of seat.rows) {
        text(`row label of 「${seat.title}」`, label);
        text(`row 「${label}」 of 「${seat.title}」`, row);
      }
      requireUnique(
        gameType,
        `row of 「${seat.title}」`,
        seat.rows.map(([label]) => label),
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
            <p className="game-rules-intro">{doc.intro}</p>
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
  const { cover, gameType } = doc;
  return (
    <header className="game-rules-hero">
      {placement === 'page' && cover !== null && (
        <img
          crossOrigin="anonymous"
          className="game-rules-cover"
          src={cover}
          alt=""
          fetchPriority="high"
          width={960}
          height={640}
          onError={() => logCoverFailure(gameType, cover)}
        />
      )}
      <PlacedHeading className="game-rules-heading" data-testid={TESTIDS.gameGuideHeading}>
        {doc.heading}
      </PlacedHeading>
      <ul className="game-rules-facts" aria-label="关键数字">
        {doc.facts.map((fact) => (
          <li key={fact.label}>
            <Badge tone="muted" size="md">
              <span className="game-rules-fact-label">{fact.label}</span>
              <span className="game-rules-fact-value">{fact.value}</span>
            </Badge>
          </li>
        ))}
      </ul>
    </header>
  );
}

/** The round as a loop: stage tiles joined by arrows, the loop drawn under the stages it repeats. */
function RulesFlow({ intro, flow }: { readonly intro: string; readonly flow: RuleFlow }) {
  return (
    <section className="game-rules-glance">
      <PlacedHeading className="game-rules-goal">{intro}</PlacedHeading>
      <div
        className="game-rules-flow"
        data-testid={TESTIDS.gameRulesFlow}
        style={{ '--game-rules-phrase-max': `${FLOW_PHRASE_MAX_EM}em` }}
      >
        <ol>
          {flow.nodes.map((node, index) => (
            <li key={node.title} className="game-rules-flow-cell">
              {index > 0 && (
                <span className="game-rules-flow-arrow" aria-hidden>
                  <IonIcon name="arrow-forward-outline" />
                </span>
              )}
              <span className="game-rules-flow-node">
                <IconMedallion>
                  <IonIcon name={node.icon} />
                </IconMedallion>
                <span className="game-rules-flow-title">{node.title}</span>
                <span className="game-rules-flow-note">
                  <FlowPhrases phrases={node.note} />
                </span>
              </span>
            </li>
          ))}
        </ol>
        <p className="game-rules-flow-loop" data-loop-from={flow.loopFrom}>
          <IonIcon name="repeat-outline" className="game-rules-flow-loop-icon" aria-hidden />
          <FlowPhrases phrases={flow.loop} />
        </p>
      </div>
    </section>
  );
}

/**
 * A stage note or the loop line, written as its phrases: each phrase is one unbreakable box, so the
 * line wraps only between phrases. `defineGameRules` keeps the phrases unique, so a phrase is its key.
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
        <IonIcon name={art} />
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
        <li key={seat.title} className="game-rules-perspective paperboard-panel">
          <PerspectiveArt art={seat.art} />
          <div className="game-rules-perspective-body">
            <PlacedHeading className="game-rules-perspective-title">{seat.title}</PlacedHeading>
            <dl className="game-rules-perspective-rows">
              {seat.rows.map(([label, text]) => (
                <div key={label} className="game-rules-perspective-row">
                  <dt>{label}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </li>
      ))}
    </ul>
  );
}

function RulesNotices({ notices }: { readonly notices: readonly string[] }) {
  return notices.map((notice) => (
    <p key={notice} className="game-rules-notice">
      <IconInformationCircleOutline className="game-rules-notice-icon" aria-hidden />
      <span>{notice}</span>
    </p>
  ));
}

function RulesSections({ sections }: { readonly sections: readonly RuleSection[] }) {
  return sections.map((section) => (
    <section key={section.title} className="game-rules-section">
      <PlacedHeading
        className="game-rules-section-title"
        data-testid={TESTIDS.gameGuideSectionTitle}
      >
        {section.title}
      </PlacedHeading>
      <ul className="game-rules-items">
        {section.items.map((item) => (
          <li key={item.title} className="game-rules-item">
            <span className="game-rules-item-icon" aria-hidden>
              <IonIcon name={item.icon} />
            </span>
            <div className="game-rules-item-text">
              <p className="game-rules-item-title">{item.title}</p>
              <p className="game-rules-item-description">{item.description}</p>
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
            <RulesPerspectives perspectives={quickStart.perspectives} />
            <RulesNotices notices={doc.notices} />
          </div>
        </TabPanel>
      )}
      <TabPanel value="full">
        <div className="game-rules-tab">
          {quickStart === null && <p className="game-rules-intro">{doc.intro}</p>}
          <RulesSections sections={doc.sections} />
          {quickStart === null && <RulesNotices notices={doc.notices} />}
        </div>
      </TabPanel>
    </Tabs>
  );
}
