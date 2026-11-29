import { Portal } from '@ark-ui/react/portal';
import { Toaster } from 'sonner';

/**
 * The one toast host, rendered once by each root (the app and the admin console): toasts drop in
 * at the top centre, portalled to the body above every page.
 */
export function AppToaster() {
  return (
    <Portal>
      <Toaster position="top-center" />
    </Portal>
  );
}
