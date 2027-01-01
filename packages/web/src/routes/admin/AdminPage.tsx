/** Password-gated layout for the independent admin workspace. */
import './admin.css';
import './AdminPage.css';
import '@/components/PaperboardPanel.css';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { InkIcon } from '@/components/InkIcon';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { PlacedHeading } from '@/components/SectionHeading';
import { TextField } from '@/components/TextField';
import { verifyAdminPassword } from '@/features/admin/services/adminAuth';
import {
  ADMIN_SESSION_EXPIRED_EVENT,
  clearAdminCredential,
  readAdminCredential,
  writeAdminCredential,
} from '@/features/admin/services/adminCredentialStore';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { ScreenHeader } from '../../components/ScreenHeader';
import { AdminShell } from './AdminShell';

const adminLog = log.extend('Admin');

/** Verify cached credentials before mounting any data-bearing child route. */
export function AdminPage() {
  const localMockMode = import.meta.env.DEV && import.meta.env.MODE === 'admin-mock';
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const scrollContainer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The console scrolls independently of the document. Keep filters in place within a page.
    if (scrollContainer.current) scrollContainer.current.scrollTop = 0;
  }, [location.pathname]);
  const [hasEntryHistory] = useState(() => location.key !== 'default');
  const goBack = () => {
    if (hasEntryHistory) void navigate(-1);
    else void navigate('/', { replace: true });
  };
  const [cached] = useState(readAdminCredential);
  const [authenticated, setAuthenticated] = useState(false);
  // The cached credential is verified on mount, by no key; it holds the login form meanwhile.
  const [verifyingCached, setVerifyingCached] = useState(cached !== null);
  const keys = useKeyGroup('管理后台登录', { heldBy: verifyingCached });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (cached === null) return;
    void verifyAdminPassword(cached)
      .then((valid) => {
        if (!active) return;
        if (valid) setAuthenticated(true);
        else clearAdminCredential();
      })
      .catch((cause: unknown) => {
        if (!active) return;
        handleError(cause, { label: '验证管理员身份', logger: adminLog, feedback: false });
        setError('验证失败，请重新输入密码重试');
      })
      .finally(() => {
        if (active) setVerifyingCached(false);
      });
    return () => {
      active = false;
    };
  }, [cached]);

  useEffect(() => {
    function expired() {
      setAuthenticated(false);
      setPassword('');
      setError('管理员身份已失效，请重新登录');
      void client.cancelQueries({ queryKey: ['admin'] });
      client.removeQueries({ queryKey: ['admin'] });
    }
    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, expired);
  }, [client]);

  async function submit() {
    setError(null);
    try {
      const credential = password.trim();
      if (await verifyAdminPassword(credential)) {
        writeAdminCredential(credential);
        setAuthenticated(true);
        setPassword('');
      } else setError('密码错误，请重试');
    } catch (cause: unknown) {
      handleError(cause, { label: '验证管理员身份', logger: adminLog, feedback: false });
      setError('无法验证管理员身份，请重试');
    }
  }
  const loginKey: SubmitKey = { key: 'login', label: '进入工作台', action: submit };
  // The page's one piece of work: this key's check, or the cached password's (`heldBy`).
  const verifying = keys.holds('any');

  return (
    <div className="admin-console" ref={scrollContainer}>
      {authenticated ? (
        <AdminShell onBack={goBack} />
      ) : (
        <>
          <ScreenHeader title="管理后台" onBack={goBack} tone="admin" />
          <KeyGroupProvider group={keys}>
            <main className="admin-login" data-testid={TESTIDS.adminLoginScreen}>
              <form className="ink-card admin-login-panel" onSubmit={keys.form(loginKey).onSubmit}>
                <span className="admin-login-lock">
                  <InkIcon name="lock" />
                </span>
                <PlacedHeading className="admin-page-title">管理员登录</PlacedHeading>
                {localMockMode && (
                  <p className="admin-mock-banner" role="status">
                    本地模拟模式 · 密码 local-admin · 数据不会写入真实服务
                  </p>
                )}
                <DraftFieldset legend="管理密码">
                  <label htmlFor="admin-password">管理密码</label>
                  <TextField
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </DraftFieldset>
                {error !== null && (
                  <p role="alert" className="admin-error">
                    {error}
                  </p>
                )}
                <Button type="submit" fullWidth submit={loginKey} disabled={!password.trim()}>
                  {verifying ? '正在验证…' : '进入工作台'}
                </Button>
              </form>
            </main>
          </KeyGroupProvider>
        </>
      )}
    </div>
  );
}
