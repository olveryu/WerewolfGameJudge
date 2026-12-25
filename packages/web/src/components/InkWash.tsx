import { assetLog } from '@/utils/logger';

/** A wordless illustration. The owning screen supplies its asset and all readable content. */
export function InkWash({ src, className }: { readonly src: string; readonly className?: string }) {
  return (
    <img
      crossOrigin="anonymous"
      src={src}
      className={className}
      alt=""
      aria-hidden
      decoding="async"
      loading="lazy"
      draggable={false}
      onError={() => assetLog.warn('Journal illustration failed to load', { url: src })}
    />
  );
}
