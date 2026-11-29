import { QueryClientProvider } from '@tanstack/react-query';

import { queryClient } from '@/app/queryClient';
import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { AdminPage } from '@/routes/admin/AdminPage';

/** Keep the standalone admin portal accessible without player authentication or D1. */
export function AdminRoot() {
  return (
    <QueryClientProvider client={queryClient}>
      <AdminPage />
      <AlertHostSlot />
      <AppToaster />
    </QueryClientProvider>
  );
}
