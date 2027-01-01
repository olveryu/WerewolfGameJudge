import './PublicBallots.css';

import { Avatar } from '@/components/avatar/Avatar';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';

import type { RoomRankingAvatar } from '../model/rankingAvatar';

export interface PublicBallot {
  readonly seat: number;
  readonly avatar: RoomRankingAvatar;
  readonly approved: boolean;
  readonly image?: string;
}

/** Only revealed individual votes belong here; disclosure stays with the game. */
export function PublicBallots({
  votes,
  prefix,
}: {
  readonly votes: readonly PublicBallot[];
  readonly prefix?: string;
}) {
  return (
    <ul className="public-ballots" aria-label="逐人投票">
      {votes.map(({ seat, avatar, approved, image }) => (
        <li
          key={seat}
          aria-label={`${seat + 1}号，${approved ? '赞成' : '反对'}`}
          data-approved={approved}
          data-testid={prefix && `${prefix}-ballot-seat-${seat + 1}`}
        >
          <Avatar userId={avatar.seed} avatarUrl={avatar.url} size={33} />
          {seat + 1} 号
          {image ? (
            <InkWash src={image} className="journal-count-art" />
          ) : (
            <InkIcon name={approved ? 'check' : 'close'} />
          )}
        </li>
      ))}
    </ul>
  );
}
