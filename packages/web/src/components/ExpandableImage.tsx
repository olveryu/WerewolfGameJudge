import './ExpandableImage.css';

import { type ReactNode, useState } from 'react';

import { MediaViewer } from '@/components/MediaViewer';
import { Pressable } from '@/components/Pressable';
import IconExpandOutline from '~icons/ion/expand-outline';

/** Test ids of the press target, the fullscreen image and the viewer's close key. */
export interface ExpandableImageTestIds {
  readonly button: string;
  readonly preview: string;
  readonly close: string;
}

/**
 * A picture that opens fullscreen: the whole picture is the press target (it sinks on press and
 * draws the inset focus ring), an expand mark sits in its bottom-right corner, and a press opens
 * `MediaViewer` on `src`. `children` is what the picture shows in place (an image the caller
 * sizes); it fills the box the caller gives this component. `badge` sizes the corner mark: `large`
 * is a touch-target disc for a full-width picture, `small` a small light disc for a thumbnail.
 */
export function ExpandableImage({
  src,
  alt,
  badge,
  testIds,
  children,
}: {
  readonly src: string;
  /** The picture's name: the key reads 「{alt}，全屏查看」, the fullscreen image 「{alt}全屏预览」. */
  readonly alt: string;
  readonly badge: 'large' | 'small';
  readonly testIds: ExpandableImageTestIds;
  readonly children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <span className="expandable-image">
      <Pressable
        pressFeedback="face"
        focusRing="inset"
        fullWidth
        aria-label={`${alt}，全屏查看`}
        data-testid={testIds.button}
        onClick={() => setIsOpen(true)}
      >
        <span className="expandable-image-face">{children}</span>
      </Pressable>
      <span className="expandable-image-badge" data-size={badge} aria-hidden>
        <IconExpandOutline />
      </span>
      <MediaViewer
        open={isOpen}
        onClose={() => setIsOpen(false)}
        src={src}
        alt={`${alt}全屏预览`}
        imageTestId={testIds.preview}
        closeButtonTestId={testIds.close}
      />
    </span>
  );
}
