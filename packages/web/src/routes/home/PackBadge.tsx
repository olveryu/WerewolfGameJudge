import { PackCountBadge } from '@/components/avatar/AccountAvatar';
import { countUnopenedPacks } from '@/features/gacha/model/unopenedPacks';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';

/** Unopened card-pack count on Home (the account avatar and the card-pack tile); hidden until packs are available. */
export function PackBadge() {
  const { data: gachaStatus } = useGachaStatusQuery();
  if (!gachaStatus) return null;
  return <PackCountBadge count={countUnopenedPacks(gachaStatus)} />;
}
