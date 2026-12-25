import { getResponse } from 'msw';

import { writeAdminCredential } from '@/features/admin/services/adminCredentialStore';
import { ADMIN_MOCK_PASSWORD, adminMockHandlers } from '@/mocks/adminMock/handlers';

/** Resolve the existing local admin fixtures in this frame only, without a service worker. */
export function installAdminPreview(login: boolean) {
  if (!login) writeAdminCredential(ADMIN_MOCK_PASSWORD);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const response = await getResponse(adminMockHandlers, request);
    if (!response) throw new Error(`未登记的离线请求：${new URL(request.url).pathname}`);
    return response;
  };
}
