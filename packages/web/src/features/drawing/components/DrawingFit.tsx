import './drawingFit.css';

import type { ReactNode } from 'react';

/** Fits one whole sheet, including any effects anchored to the drawing, into the task body. */
export function DrawingFit({
  children,
  reference,
}: {
  readonly children: ReactNode;
  readonly reference?: boolean;
}) {
  return (
    <div className="drawing-fit-box" data-reference={reference}>
      <div className="drawing-fit">{children}</div>
    </div>
  );
}
