/**
 * The block switch. Every kind of the closed vocabulary renders here; the
 * declared return type makes a kind without a renderer a type error.
 */
import type React from 'react';

import pines from '@/assets/journal/pines.svg';
import { ActionArt } from '@/components/ActionArt';
import { Avatar } from '@/components/avatar/Avatar';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { RolePortrait } from '@/components/RolePortrait';
import { PlacedHeading } from '@/components/SectionHeading';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import { JournalComparison } from '@/features/room/components/JournalComparison';
import { JournalFlag } from '@/features/room/components/JournalFlag';
import {
  JournalDecision,
  JournalSeat,
  JournalTrail,
  JournalTransfer,
} from '@/features/room/components/JournalRows';
import { JournalVerdict } from '@/features/room/components/JournalVerdict';
import { RoomGameSettings } from '@/features/room/components/RoomGameSummary';
import { RoomTallyBar } from '@/features/room/components/RoomTallyBar';
import { TESTIDS } from '@/testids';

import { PublicBallots } from '../../components/PublicBallots';
import { RoomTracks } from '../../components/RoomTracks';
import { WordEntry } from '../../components/WordEntry';
import type {
  ReviewBlock,
  ReviewGroup,
  ReviewPortraitSeat,
  ReviewRosterRow,
  ReviewStamp,
  ReviewTimelineStep,
} from '../types';
import { ReviewInlineLine, ReviewTag, SeatMedal } from './ReviewAtoms';
import { ReviewImageBlock } from './ReviewImageBlock';

type BlockOf<TKind extends ReviewBlock['kind']> = Extract<ReviewBlock, { readonly kind: TKind }>;

function Stamp({ stamp }: { readonly stamp: ReviewStamp }) {
  return (
    <div className="review-stamp" data-tone={stamp.tone}>
      <SeatMedal seat={stamp.seat} size="stamp" tone={stamp.tone} isStamped />
      <div className="review-stamp-body">
        <p className="review-stamp-title">{stamp.title}</p>
        <p className="review-stamp-caption review-toned" data-tone={stamp.tone}>
          {stamp.caption}
        </p>
        {stamp.note !== null && <p className="review-stamp-note">{stamp.note}</p>}
      </div>
    </div>
  );
}

function HeroBlock({
  block,
  illustrated,
  kicker,
}: {
  readonly block: BlockOf<'hero'>;
  readonly illustrated: boolean;
  readonly kicker: string | null;
}) {
  return (
    <div className="review-hero">
      {illustrated && <InkWash src={block.illustration ?? pines} className="review-landscape" />}
      {kicker && (
        <p className="review-kicker" data-tone={block.tone}>
          {kicker}
        </p>
      )}
      <PlacedHeading className="review-headline review-toned" data-tone={block.tone}>
        {block.headline.map((run, index) =>
          run.kind === 'text' ? (
            run.text
          ) : (
            <span key={index} className="review-figure review-toned" data-tone={run.tone}>
              {run.text}
            </span>
          ),
        )}
      </PlacedHeading>
      {block.stamps.length > 0 && (
        <div className="review-stamps">
          {block.stamps.map((stamp) => (
            <Stamp key={stamp.seat} stamp={stamp} />
          ))}
        </div>
      )}
      {block.byline !== null && <p className="review-byline">{block.byline}</p>}
    </div>
  );
}

function Group({ group }: { readonly group: ReviewGroup }) {
  return (
    <div className="review-group">
      <div className="review-group-rail" data-tone={group.railTone} />
      <div className="review-group-inner">
        <div className="review-group-header" data-tone={group.railTone}>
          <p className="review-group-title">{group.title}</p>
          {group.tag !== null && <ReviewTag text={group.tag.text} tone={group.tag.tone} />}
        </div>
        {group.rows.map((row, index) =>
          'decision' in row ? (
            <div key={index}>
              <JournalDecision decision={row.decision} />
              {row.ballots && <PublicBallots votes={row.ballots} />}
            </div>
          ) : (
            <div key={index} data-dimmed={row.isDimmed}>
              <ReviewInlineLine inlines={row.cells} />
            </div>
          ),
        )}
        {group.footnote !== null && (
          <p className="review-footnote">
            {group.cards && (
              <>
                {group.cards.label}
                <span className="review-cards">
                  {group.cards.images.map((src, index) => (
                    <InkWash key={index} src={src} className="journal-card" />
                  ))}
                </span>
              </>
            )}
            {group.footnote}
          </p>
        )}
      </div>
    </div>
  );
}

function RosterRow({ row }: { readonly row: ReviewRosterRow }) {
  return (
    <div
      className="review-roster-row"
      data-out={row.isOut}
      data-testid={TESTIDS.roomReviewRosterRow(row.seat)}
    >
      <SeatMedal seat={row.seat} size="roster" tone={row.seatTone} isStamped={false} />
      {row.avatar && <Avatar userId={row.avatar.seed} avatarUrl={row.avatar.url} size={39} />}
      {row.portrait ? (
        <>
          {row.name !== null && (
            <span className="review-roster-primary">
              {row.name}
              {row.tag && <ReviewTag text={row.tag.text} tone={row.tag.tone} />}
            </span>
          )}
          <span className="review-roster-art">
            <RolePortrait image={row.portrait} size="fill" />
          </span>
          <span className={row.name === null ? 'review-roster-primary' : 'review-roster-role'}>
            {row.role}
          </span>
        </>
      ) : row.name === null ? (
        <span className="review-roster-primary">{row.role}</span>
      ) : (
        <span className="review-roster-identity">
          <span className="review-roster-primary">
            {row.name}
            {row.tag && <ReviewTag text={row.tag.text} tone={row.tag.tone} />}
          </span>
          <span className="review-roster-role">{row.role}</span>
        </span>
      )}
      <span className="review-roster-status review-toned" data-tone={row.statusTone}>
        {row.status}
      </span>
      {row.detail && <span className="review-roster-detail">{row.detail}</span>}
    </div>
  );
}

function TimelineStep({ step }: { readonly step: ReviewTimelineStep }) {
  if (step.comparisons) {
    return (
      <li className="review-comparisons">
        <PlacedHeading className="review-timeline-title">{step.title}</PlacedHeading>
        {step.comparisons.map((model) => (
          <JournalComparison key={model.title} model={model} />
        ))}
      </li>
    );
  }
  const { transfer } = step;
  if (transfer) {
    return (
      <li className="review-transfer">
        <JournalTransfer
          transfer={transfer}
          tone={step.tone}
          testId={TESTIDS.roomReviewTransfer(transfer.from.seat, transfer.to.seat)}
        />
      </li>
    );
  }
  const total = step.counts?.reduce((sum, count) => sum + count, 0);
  const ballot = step.drawing === 'ballot' && step.counts !== undefined;
  return (
    <li
      className="review-timeline-step"
      data-ballot={ballot || undefined}
      data-summary={step.note ? true : undefined}
    >
      {step.illustration && (
        <InkWash
          src={step.illustration}
          className={step.drawing ? 'review-landscape' : 'review-step-badge'}
        />
      )}
      {!ballot && step.drawing && <ActionArt className="review-step-art" name={step.drawing} />}
      {!step.drawing && !step.illustration && (
        <span className="review-timeline-dot" data-tone={step.tone} />
      )}
      <div className="review-timeline-content">
        {step.action && (
          <>
            <ReviewInlineLine inlines={step.action.actor} />
            <ReviewInlineLine inlines={step.action.outcome} />
          </>
        )}
        {!step.action && step.title !== null && (
          <p className="review-timeline-title">
            {ballot && <ActionArt className="review-ballot-art" name="ballot" />}
            {step.title}
          </p>
        )}
        {step.ballots && <PublicBallots votes={step.ballots} />}
        {step.verdicts?.map(({ heading, rows }) => (
          <div key={heading}>
            <strong>{heading}</strong>
            {rows.map((row) => (
              <JournalVerdict key={row.number} {...row} />
            ))}
          </div>
        ))}
        {!step.action &&
          step.lines.map((line, index) => {
            const count = step.counts?.[index];
            if (count === undefined || !total)
              return <ReviewInlineLine key={index} inlines={line} />;
            return (
              <div key={index}>
                <ReviewInlineLine inlines={line} />
                <RoomTallyBar count={count} total={total} />
              </div>
            );
          })}
        {step.note && <small>{step.note}</small>}
      </div>
    </li>
  );
}

function PortraitSeat({ person }: { readonly person: ReviewPortraitSeat }) {
  return (
    <span className="review-person">
      <span className="review-person-art">
        <RolePortrait image={person.portrait} size="fill" />
      </span>
      <span>
        <JournalSeat participant={person} /> {person.label}
      </span>
    </span>
  );
}

export function ReviewBlockView({
  block,
  blockId,
  illustrated,
  kicker,
}: {
  readonly block: ReviewBlock;
  readonly illustrated: boolean;
  readonly kicker: string | null;
  /** Page-unique block identity, `${pageKey}/${index}`. */
  readonly blockId: string;
}): React.ReactElement {
  switch (block.kind) {
    case 'hero':
      return <HeroBlock block={block} illustrated={illustrated} kicker={kicker} />;
    case 'trail':
      return <JournalTrail items={block.items} />;
    case 'encounter':
      return (
        <figure className="review-encounter">
          <div>
            <PortraitSeat person={block.source} />
            <span className="review-person">
              <span className="journal-verdict" data-tone={block.tone}>
                {block.result}
              </span>
              <InkIcon name="next" className="journal-arrow" />
            </span>
            <PortraitSeat person={block.target} />
          </div>
          <figcaption>{block.caption}</figcaption>
        </figure>
      );
    case 'stats':
      return (
        <dl className="review-stats">
          {block.items.map((item) => (
            <div key={item.label} className="review-stat">
              <dt className="review-stat-label">{item.label}</dt>
              <dd className="review-stat-value">
                {item.flag && <JournalFlag tone={item.flag} />}
                {item.illustration && (
                  <InkWash src={item.illustration} className="review-stat-art" />
                )}
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'section':
      return (
        <div className="review-section">
          {block.ordinal && (
            <span className="review-ordinal" aria-hidden>
              {block.ordinal}
            </span>
          )}
          {block.illustration && (
            <InkWash src={block.illustration} className="review-section-art" />
          )}
          <PlacedHeading className="review-section-title">{block.title}</PlacedHeading>
          <span className="review-section-rule" />
        </div>
      );
    case 'divider':
      return <hr className="review-perforation" />;
    case 'groups':
      return (
        <div className="review-groups">
          {block.groups.map((group, index) => (
            <Group key={index} group={group} />
          ))}
        </div>
      );
    case 'configuration':
      return (
        <div className="review-configuration">
          {block.tracks && <RoomTracks tracks={block.tracks} />}
          {block.sections.length > 0 && (
            <BoardInfoContent
              sections={block.sections}
              getPortrait={(id) => {
                const portrait = block.portraits[id];
                if (!portrait) throw new Error(`[FAIL-FAST] Missing review portrait for ${id}`);
                return portrait;
              }}
              onRolePress={null}
              footer={null}
            />
          )}
          <RoomGameSettings settings={block.settings} />
        </div>
      );
    case 'roster':
      return (
        <div className="review-roster" data-columns={block.columns}>
          {block.rows.map((row) => (
            <RosterRow key={row.seat} row={row} />
          ))}
        </div>
      );
    case 'words':
      return (
        <>
          <WordEntry entry={block.entry} />
          {block.outcome && <p>{block.outcome}</p>}
        </>
      );
    case 'facts':
      if (block.layout) {
        const { columns, headings } = block.layout;
        if (columns * headings.length !== block.items.length)
          throw new Error('[FAIL-FAST] Invalid review fact grid');
        return (
          <div className="review-numbered">
            {headings.map((heading, index) => (
              <div key={heading} className="review-numbered-row">
                <span>{heading}</span>
                {block.items.slice(index * columns, (index + 1) * columns).map((item) => (
                  <span
                    key={item.label}
                    className="review-numbered-item review-toned"
                    data-tone={item.tone}
                  >
                    <span className="visually-hidden">{item.label}</span>
                    <strong aria-hidden>{item.number}</strong>
                    {item.value}
                  </span>
                ))}
              </div>
            ))}
          </div>
        );
      }
      return (
        <dl className="review-facts">
          {block.items.map((item) => (
            <div key={item.label} className="review-fact">
              <dt className="review-fact-label">
                {item.illustration && (
                  <InkWash src={item.illustration} className="review-stat-art" />
                )}
                {item.tone ? <ReviewTag text={item.label} tone={item.tone} /> : item.label}
              </dt>
              <dd className="review-fact-value">
                {item.portraits ? (
                  item.portraits.map(({ image, label }) => (
                    <span className="review-fact-person" key={image.roleId}>
                      <span className="review-fact-art">
                        <RolePortrait image={image} size="fill" />
                      </span>
                      {label}
                    </span>
                  ))
                ) : (
                  <>
                    {item.value}
                    {item.counters?.map((counter, index) => (
                      <span key={index} className="review-counter">
                        {counter}
                      </span>
                    ))}
                    {item.suffix}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'timeline':
      return (
        <ol className="review-timeline">
          {block.steps.map((step, index) => (
            <TimelineStep key={index} step={step} />
          ))}
        </ol>
      );
    case 'scoreboard':
      return (
        <div className="review-scoreboard">
          {block.rows.map((row) => (
            <div key={row.seat} className="review-score-row" data-winner={row.rank === 1}>
              <span
                className="review-rank"
                data-tone={row.rank <= (block.highlightThrough ?? 3) ? 'highlight' : 'neutral'}
              >
                {row.rank}
              </span>
              <SeatMedal seat={row.seat} size="inline" tone="neutral" isStamped={false} />
              {row.avatar && (
                <Avatar userId={row.avatar.seed} avatarUrl={row.avatar.url} size={40} />
              )}
              <span className="review-score-player">
                <span className="review-score-name">{row.name}</span>
                {row.detail !== undefined && (
                  <span className="review-score-detail">{row.detail}</span>
                )}
              </span>
              {row.tag !== null && <ReviewTag text={row.tag.text} tone={row.tag.tone} />}
              <span className="review-score-value">{row.scoreText}</span>
            </div>
          ))}
        </div>
      );
    case 'paragraph':
      return (
        <div className="review-captioned">
          {block.caption !== null && <p className="review-caption">{block.caption}</p>}
          <p className="review-paragraph" data-missing={block.isMissing}>
            {block.text}
          </p>
        </div>
      );
    case 'image':
      return <ReviewImageBlock block={block} blockId={blockId} />;
  }
}
