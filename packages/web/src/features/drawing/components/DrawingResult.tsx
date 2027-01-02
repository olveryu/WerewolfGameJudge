import './DrawingResult.css';

import { useState } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { Disclosure } from '@/components/Disclosure';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { formatRankingNumber } from '@/features/room/model/rankByScore';

import type { DrawingFake, DrawingResult as Result } from '../model/drawingResult';
import { Brush, Buoy, Fish, FishingBoat, Medal, PodiumStep } from './DrawingResultArt';

type Order = Extract<Result, { kind: 'order' }>;
type Ballot = Extract<Result, { kind: 'ballot' }>;

function GuessOrder({ result, live }: { readonly result: Order; readonly live: boolean }) {
  const { correct, zeroed } = result;
  const rest = correct.slice(3);
  const remainder = rest.length > 0 && (
    <ol
      className="drawing-order-rest"
      start={4}
      role="list"
      aria-label={`猜中顺序 · 第 4 至 ${correct.length} 位`}
    >
      {rest.map((person, index) => (
        <li key={person.seat}>
          <span>{index + 4}</span>
          <bdi>{person.displayName}</bdi>
          <strong>+{person.points}</strong>
        </li>
      ))}
    </ol>
  );
  return (
    <>
      <div className="drawing-order-summary" data-zeroed={zeroed !== null || undefined}>
        {zeroed ??
          `${correct.length ? `${correct.length} 人猜中` : '无人猜中'} · 画手 +${result.artistPoints}`}
      </div>
      {correct.length > 0 && (
        <ol className="drawing-podium" aria-label="猜中顺序" role="list">
          {correct.slice(0, 3).map(({ seat, displayName, avatar, points }, index) => (
            <li key={seat}>
              <Medal place={index + 1} />
              <div className="drawing-step">
                <PodiumStep place={index + 1} />
                <span className="visually-hidden">第 {index + 1} 位猜中</span>
                <span>
                  <Avatar userId={avatar.seed} avatarUrl={avatar.url} size={20} />
                  <bdi>{displayName}</bdi>
                </span>
                <strong>+{points}</strong>
              </div>
            </li>
          ))}
        </ol>
      )}
      {live && remainder ? (
        <Disclosure
          variant="header"
          name={null}
          testId={null}
          customMarker
          header={(open) => (
            <span className="drawing-order-toggle">
              {open ? '收起名单' : `查看其余 ${rest.length} 人的猜中顺序`}
              <InkIcon name={open ? 'up' : 'down'} />
            </span>
          )}
          defaultOpen={false}
        >
          {remainder}
        </Disclosure>
      ) : (
        remainder
      )}
    </>
  );
}

function FakeAnswers({ answers }: { readonly answers: readonly DrawingFake[] }) {
  return (
    <ol className="drawing-fakes" role="list" aria-label="假答案">
      {answers.map((fake, index) => (
        <li key={fake.id}>
          <Buoy index={index + 1} />
          <div className="drawing-fake-answer">
            <strong>{fake.text}</strong>
            <span>
              <Fish />
              {fake.fooled.length} 人上当
            </span>
            <b>
              <span className="visually-hidden">骗分</span>+{formatRankingNumber(fake.points)}
            </b>
          </div>
          <div className="drawing-author">
            <Brush />
            <span className="visually-hidden">作者</span>
            {fake.authors.map((author) => author.displayName).join('、')}
            {fake.authors.length > 1 ? '（每人）' : ''}
          </div>
          <div className="drawing-fooled">
            <span className="visually-hidden">骗到</span>
            {fake.fooled.map((person) => (
              <span key={person.seat}>
                <Fish />
                <bdi>{person.displayName}</bdi>
              </span>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

function BallotResult({ result, live }: { readonly result: Ballot; readonly live: boolean }) {
  const { correct, picked, unpicked } = result;
  const [open, setOpen] = useState(false);
  const more = live && picked.length > 2;
  return (
    <>
      <div className="drawing-correct">
        {correct.length === 0
          ? '无人猜中真题'
          : correct.map((person) => (
              <span key={person.seat}>
                <bdi>{person.displayName}</bdi> 猜中 +{formatRankingNumber(result.base)}
                {person.direct > 0 && ` · 神猜 +${formatRankingNumber(person.direct)}`}
                {person.bonus > 0 && ` · 连猜 +${formatRankingNumber(person.bonus)}`}
              </span>
            ))}
      </div>
      {picked.length > 0 && (
        <>
          <div className="drawing-fakes-title">
            <Fish />
            <strong>假答案</strong>
            <span>每骗到 1 人 +{formatRankingNumber(result.perVote)}</span>
          </div>
          <FakeAnswers answers={more ? picked.slice(0, 2) : picked} />
          {more && (
            <>
              <Pressable fullWidth onClick={() => setOpen(true)}>
                <span className="drawing-more">查看全部 {picked.length} 条得票假答案 →</span>
              </Pressable>
              <InfoSheet
                open={open}
                height="expandable"
                onClose={() => setOpen(false)}
                title="全部假答案"
                header={{ description: null, closeLabel: '关闭全部假答案' }}
              >
                <div className="drawing-ballot-book">
                  <FishingBoat />
                  <strong>
                    {result.word}
                    <small>{picked.length} 条得票假答案</small>
                  </strong>
                  <Fish />
                </div>
                <FakeAnswers answers={picked} />
              </InfoSheet>
            </>
          )}
        </>
      )}
      {unpicked.length > 0 && (
        <div className="drawing-unpicked">{unpicked.length} 条假答案没人选</div>
      )}
      {unpicked.map((fake) => (
        <div className="drawing-unpicked" key={fake.id}>
          {fake.text} · {fake.authors.map((author) => author.displayName).join('、')} · 0 分
        </div>
      ))}
    </>
  );
}

/** Live reveals fold the long tail; the same public facts print in full. */
export function DrawingResult({
  result,
  live = false,
}: {
  readonly result: Result;
  readonly live?: boolean;
}) {
  return (
    <article className="drawing-result">
      <div className="drawing-truth">
        <Brush />
        {result.kind === 'ballot' && <b>真题</b>}
        <strong>{result.word}</strong>
        {result.kind === 'ballot' && <span>画手 +{formatRankingNumber(result.artistPoints)}</span>}
      </div>
      {result.kind === 'order' ? (
        <GuessOrder result={result} live={live} />
      ) : (
        <BallotResult result={result} live={live} />
      )}
    </article>
  );
}
