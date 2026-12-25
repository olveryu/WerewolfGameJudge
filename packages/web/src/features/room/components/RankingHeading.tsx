import './RankingHeading.css';

import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';

export function RankingHeading({ art, title }: { readonly art: string; readonly title: string }) {
  return (
    <PlacedHeading className="ranking-heading">
      <InkWash src={art} />
      {title}
    </PlacedHeading>
  );
}
