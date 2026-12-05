import { AccountPackBadge } from '@/components/avatar/AccountAvatar';
import { countUnopenedPacks } from '@/features/gacha/model/unopenedPacks';
import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';

/** Unopened card-pack count over the Home account avatar; hidden until packs are available. */
export function PackBadge() {
  const { data: gachaStatus } = useGachaStatusQuery();
  if (!gachaStatus) return null;
  return <AccountPackBadge count={countUnopenedPacks(gachaStatus)} />;
}
