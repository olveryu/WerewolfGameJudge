import appIconUrl from '../../../../assets/pwa/icon-192.png';

/**
 * The app icon (the brand mark, the loading screen's icon, the share card's QR logo): the one
 * image element that loads this asset. Decorative (`alt=""`): text beside it always names the app.
 * Loaded in CORS mode like every image (eslint.config.mjs `IMAGE_LOAD_SELECTORS`).
 */
export function AppIcon({
  className,
  onLoad,
}: {
  readonly className: string;
  /** Called once the icon has loaded (the share card captures only after it). */
  readonly onLoad?: () => void;
}) {
  return (
    <img className={className} src={appIconUrl} alt="" crossOrigin="anonymous" onLoad={onLoad} />
  );
}
