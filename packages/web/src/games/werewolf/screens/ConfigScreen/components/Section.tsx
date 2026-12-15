/** Section — titled role group holding the RoleChip list. */
import type { ReactNode } from 'react';

import { PlacedHeading } from '@/components/SectionHeading';

export function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="config-section">
      <PlacedHeading className="config-section-title">{title}</PlacedHeading>
      <div className="config-section-chips">{children}</div>
    </section>
  );
}
