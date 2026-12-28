import './LoginDialog.css';

import { useId, useState, useSyncExternalStore } from 'react';
import { useMatches, useNavigate } from 'react-router';

import { toast } from '@/components/AppToaster';
import { Avatar } from '@/components/avatar/Avatar';
import { pickHandDrawnAvatarUrls } from '@/components/avatar/avatarSources';
import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import { DraftFieldset } from '@/components/DraftFieldset';
import { InkIcon } from '@/components/InkIcon';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { KeySpec, SubmitKey } from '@/components/keyPress';
import { TextField } from '@/components/TextField';
import { useAuthContext } from '@/contexts/AuthContext';
import {
  useForgotPassword,
  useResetPassword,
  useSignInAnonymously,
  useSignInWithEmail,
  useSignOut,
  useSignUpWithEmail,
} from '@/features/auth/authMutations';
import { COLLECTION_PREVIEW_NOTICE, GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import {
  type LoginOutcome,
  type LoginRequest,
  loginRequestStore,
} from '@/features/auth/loginRequests';
import { useWarmAppearancePage } from '@/features/product/appearanceEntryImages';
import { clearRecentRooms } from '@/features/room/services/recentRooms';
import { TESTIDS } from '@/testids';
import { showErrorToast } from '@/utils/alertPresets';
import { getUserFacingMessage } from '@/utils/errorUtils';
import { authLog } from '@/utils/logger';
import { isMiniProgram } from '@/utils/miniProgram';

const STRIP_COUNT = 5;
const STRIP_AVATAR_URLS = pickHandDrawnAvatarUrls(STRIP_COUNT);
const EMAIL_DOMAINS = ['@qq.com', '@163.com', '@gmail.com', '@icloud.com', '@outlook.com'];
const MIN_PASSWORD_LENGTH = 6;

type Step =
  | { kind: 'options' }
  | { kind: 'email'; isSignUp: boolean; email: string; directEntry?: boolean }
  | { kind: 'forgot'; email: string }
  | { kind: 'reset'; email: string };

function initialStep(request: LoginRequest): Step {
  switch (request.startWith ?? 'options') {
    case 'options':
      return { kind: 'options' };
    case 'emailSignIn':
      return { kind: 'email', isSignUp: false, email: '', directEntry: true };
    case 'emailSignUp':
      return { kind: 'email', isSignUp: true, email: '', directEntry: true };
  }
}

/**
 * The app's login dialog, opened through `requestLogin`: method list (email sign-up / sign-in,
 * anonymous), email form, and forgot / reset password. Anonymous login is hidden for guests, inside
 * the mini-program (which logs in through WeChat), and for a request that sets `offerAnonymous`
 * false.
 */
export function LoginDialog() {
  const pending = useSyncExternalStore(loginRequestStore.subscribe, loginRequestStore.getSnapshot);
  if (pending === null) return null;
  return <LoginFlow key={pending.id} request={pending.request} settle={pending.settle} />;
}

type SettleLogin = (outcome: LoginOutcome) => void;

/**
 * The one place a sign-in settles. Only a request that sets `showSuccessOnLogin` toasts 登录成功,
 * whichever method signed in: a sign-in that carries on the caller's action stays silent, the
 * action being the feedback.
 */
function settleSignedIn(request: LoginRequest, settle: SettleLogin): void {
  if (request.showSuccessOnLogin === true) toast.success('登录成功');
  settle('signedIn');
}

function stepTitle(request: LoginRequest, step: Step): string {
  switch (step.kind) {
    case 'options':
      return request.title;
    case 'email':
      if (request.showToggleMode === false && (request.startWith ?? 'options') !== 'options')
        return request.title;
      if (!step.isSignUp) return '邮箱登录';
      return request.intent === 'bind' ? '绑定邮箱' : '注册账号';
    case 'forgot':
      return '忘记密码';
    case 'reset':
      return '重置密码';
  }
}

function LoginFlow({ request, settle }: { request: LoginRequest; settle: SettleLogin }) {
  const [step, setStep] = useState<Step>(() => initialStep(request));
  const [method, setMethod] = useState<'signUp' | 'signIn'>();
  const selectMethod = (choice: 'signUp' | 'signIn') => {
    setMethod(choice);
    setStep({ kind: 'email', isSignUp: choice === 'signUp', email: '' });
  };
  const subtitle =
    step.kind === 'options'
      ? (request.optionsSubtitle ?? request.subtitle)
      : request.intent === 'switch' || request.intent === 'expired'
        ? request.title
        : request.subtitle;
  const navigate = useNavigate();
  // The dialog sits outside the page routes; a room page's code keeps the wardrobe in that room.
  const roomCode = useMatches().at(-1)?.params.roomCode;
  const browseAvatars = () => {
    settle('cancelled');
    void navigate(roomCode === undefined ? '/appearance' : `/appearance/${roomCode}`);
  };
  const content = () => {
    switch (step.kind) {
      case 'options':
        return (
          <LoginOptions
            returnTo={method}
            binding={request.intent === 'bind'}
            emailSignUpKey={{
              onClick: () => selectMethod('signUp'),
            }}
            emailSignInKey={{
              onClick: () => selectMethod('signIn'),
            }}
            offerAnonymous={request.offerAnonymous !== false}
            onBrowseAvatars={browseAvatars}
            onSignedIn={() => settleSignedIn(request, settle)}
            onCancel={() => settle('cancelled')}
          />
        );
      case 'email':
        return (
          <EmailForm
            key={String(step.isSignUp)}
            request={request}
            step={step}
            onStep={setStep}
            settle={settle}
          />
        );
      case 'forgot':
        return <ForgotPasswordForm initialEmail={step.email} onStep={setStep} />;
      case 'reset':
        return <ResetPasswordForm email={step.email} onStep={setStep} />;
    }
  };
  return (
    <DecisionDialog
      logName="LoginDialog"
      open
      onClose={() => settle('cancelled')}
      title={stepTitle(request, step)}
      subtitle={subtitle}
      testId={TESTIDS.loginDialog}
      actions={{ kind: 'form' }}
    >
      {content()}
    </DecisionDialog>
  );
}

interface LoginOptionsProps {
  readonly returnTo?: 'signUp' | 'signIn';
  readonly binding?: boolean;
  /**
   * 邮箱注册 (绑定邮箱 for a guest) and 邮箱登录, each a key of its caller's kind: an open key that
   * moves the dialog to its email step (the login dialog), or a submit key of this list's group
   * whose work opens the login dialog and runs until it settles (the Settings list), so the pressed
   * method is busy and the others held meanwhile.
   */
  readonly emailSignUpKey: KeySpec;
  readonly emailSignInKey: KeySpec;
  /**
   * Whether the caller offers 匿名登录: the dialog follows its request's `offerAnonymous`; the
   * inline Settings list always offers it. Guests and the mini-program never see it either way.
   */
  readonly offerAnonymous: boolean;
  /** Opens the appearance page from the portrait strip. */
  readonly onBrowseAvatars: () => void;
  /** The dialog settles its request; the inline Settings list re-renders from the session. */
  readonly onSignedIn?: () => void;
  /** Renders a cancel button when set (the dialog); the inline Settings list has none. */
  readonly onCancel?: () => void;
}

/** Login method list: email sign-up / sign-in, and anonymous login where the caller offers it. */
export function LoginOptions({
  returnTo,
  binding = false,
  emailSignUpKey,
  emailSignInKey,
  offerAnonymous,
  onBrowseAvatars,
  onSignedIn,
  onCancel,
}: LoginOptionsProps) {
  const { user, loading } = useAuthContext();
  // The portrait strip pushes the appearance page, which opens on images of its own.
  useWarmAppearancePage();
  const signInAnonymously = useSignInAnonymously();
  const isGuest = user?.isAnonymous === true;
  const keys = useKeyGroup('登录方式');
  const signUpCaptionId = useId();
  const signUpHintId = useId();
  const signInCaptionId = useId();
  const anonymousCaptionId = useId();

  const loginAnonymously = async () => {
    try {
      await signInAnonymously.mutateAsync();
      onSignedIn?.();
    } catch (error: unknown) {
      const message = getUserFacingMessage(error);
      authLog.warn('Anonymous login failed', {}, error);
      showErrorToast('登录失败', message);
    }
  };

  const anonymousKey: SubmitKey = {
    key: 'anonymous',
    label: '匿名登录',
    action: loginAnonymously,
  };

  return (
    <KeyGroupProvider group={keys}>
      <div className="login-options">
        <div className="login-strip">
          <div className="login-strip-row" aria-hidden>
            {STRIP_AVATAR_URLS.map((url) => (
              <span key={url} className="login-strip-portrait">
                <Avatar userId={url} avatarUrl={url} size="fill" />
              </span>
            ))}
          </div>
          <p className="ink-aside">{COLLECTION_PREVIEW_NOTICE}</p>
          <Button variant="text" size="sm" onClick={onBrowseAvatars}>
            浏览全部头像 ›
          </Button>
        </div>

        <div className="login-method">
          <Button
            ref={returnTo === 'signUp' ? focusStep : undefined}
            fullWidth
            aria-describedby={binding ? signUpCaptionId : `${signUpCaptionId} ${signUpHintId}`}
            {...emailSignUpKey}
          >
            <InkIcon name="mail" />
            {binding ? '绑定邮箱' : '邮箱注册'}
          </Button>
          <p className="login-method-caption">
            <span id={signUpCaptionId}>
              {binding ? '绑定后可累计成长与战绩' : '注册后可设置昵称和自定义头像'}
            </span>
            {!binding && (
              <span id={signUpHintId} className="login-method-caption-hint">
                <InkIcon name="spark" /> 免验证，输入即注册
              </span>
            )}
          </p>
        </div>

        <div className="login-method">
          <Button
            ref={returnTo === 'signIn' ? focusStep : undefined}
            variant="outline"
            fullWidth
            aria-describedby={signInCaptionId}
            {...emailSignInKey}
          >
            <InkIcon name="mail" />
            邮箱登录
          </Button>
          <p id={signInCaptionId} className="login-method-caption">
            已有账号，回到你的专属形象
          </p>
        </div>

        {offerAnonymous && !isGuest && !isMiniProgram() && (
          <div className="login-method">
            <Button
              variant="outline"
              fullWidth
              aria-describedby={anonymousCaptionId}
              submit={anonymousKey}
              disabled={loading}
              data-testid={TESTIDS.homeAnonLoginButton}
            >
              {keys.lookOf(anonymousKey.key).busy ? (
                '处理中'
              ) : (
                <>
                  <InkIcon name="profile" />
                  匿名登录
                </>
              )}
            </Button>
            <p id={anonymousCaptionId} className="login-method-caption">
              {GUEST_GROWTH_NOTICE}
            </p>
          </div>
        )}

        {onCancel && (
          <div className="login-text-keys">
            <Button variant="text" onClick={onCancel}>
              取消
            </Button>
          </div>
        )}
      </div>
    </KeyGroupProvider>
  );
}

function focusStep(control: HTMLElement | null) {
  control?.focus();
}

function EmailForm({
  request,
  step,
  onStep,
  settle,
}: {
  request: LoginRequest;
  step: Extract<Step, { kind: 'email' }>;
  onStep: (step: Step) => void;
  settle: SettleLogin;
}) {
  const { user, error: authError } = useAuthContext();
  const signIn = useSignInWithEmail();
  const signUp = useSignUpWithEmail();
  const signOut = useSignOut();
  const [email, setEmail] = useState(step.email);
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const { isSignUp } = step;
  const binding = request.intent === 'bind';
  const action = !isSignUp ? '登录' : binding ? '绑定' : '注册';
  const keys = useKeyGroup(`邮箱${action}`);
  const localPart = email.split('@')[0] ?? '';

  const submit = async () => {
    if (!email || !password) {
      toast.notice('请输入邮箱和密码');
      return;
    }
    if (request.signOutFirst) {
      if (user === null) throw new Error('Account switching requires a current user');
      try {
        await signOut.mutateAsync();
        clearRecentRooms(user.id);
      } catch (error: unknown) {
        authLog.warn('Sign-out before switching account failed', {}, error);
        showErrorToast('切换失败', getUserFacingMessage(error));
        return;
      }
    }
    try {
      if (isSignUp) {
        const wasGuest = user?.isAnonymous === true;
        await signUp.mutateAsync({ email, password, displayName: displayName || undefined });
        toast.success(wasGuest ? '绑定成功' : '注册成功');
        settle('signedUp');
      } else {
        await signIn.mutateAsync({ email, password });
        settleSignedIn(request, settle);
      }
    } catch (error: unknown) {
      const message = getUserFacingMessage(error);
      authLog.warn('Email auth failed', {}, error);
      showErrorToast(`${action}失败`, message);
    }
  };

  const submitKey: SubmitKey = { key: 'submit', label: action, action: submit };

  return (
    <KeyGroupProvider group={keys}>
      <form className="login-form" onSubmit={keys.form(submitKey).onSubmit}>
        <DraftFieldset legend={`${action}信息`}>
          <TextField
            ref={step.directEntry ? undefined : focusStep}
            type="email"
            value={email}
            placeholder="邮箱"
            autoComplete="email"
            list="login-email-domains"
            onChange={(event) => setEmail(event.target.value)}
            data-testid={TESTIDS.loginEmailInput}
          />
          <datalist id="login-email-domains">
            {localPart !== '' &&
              !email.includes('@') &&
              EMAIL_DOMAINS.map((domain) => (
                <option key={domain} value={`${localPart}${domain}`} />
              ))}
          </datalist>
          <TextField
            type="password"
            reveal
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="密码"
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            data-testid={TESTIDS.loginPasswordInput}
          />
          {isSignUp && request.hideDisplayName !== true && (
            <TextField
              value={displayName}
              placeholder="昵称（可选）"
              autoComplete="nickname"
              onChange={(event) => setDisplayName(event.target.value)}
              data-testid={TESTIDS.loginDisplayNameInput}
            />
          )}
        </DraftFieldset>
        {authError && <p className="login-error">{authError}</p>}
        <Button type="submit" submit={submitKey} data-testid={TESTIDS.loginEmailSubmit}>
          {keys.lookOf(submitKey.key).busy ? '处理中' : submitKey.label}
        </Button>
        {(request.showToggleMode !== false || !isSignUp) && (
          <div className="login-text-keys">
            {request.showToggleMode !== false && (
              <Button
                variant="text"
                onClick={() => onStep({ kind: 'email', isSignUp: !isSignUp, email })}
              >
                {isSignUp ? '已有账号？去登录' : binding ? '返回绑定邮箱' : '没有账号？去注册'}
              </Button>
            )}
            {!isSignUp && (
              <Button variant="text" onClick={() => onStep({ kind: 'forgot', email })}>
                忘记密码？
              </Button>
            )}
          </div>
        )}
        <Button
          variant="secondary"
          onClick={() =>
            (request.startWith ?? 'options') === 'options'
              ? onStep({ kind: 'options' })
              : settle('cancelled')
          }
        >
          返回
        </Button>
      </form>
    </KeyGroupProvider>
  );
}

function ForgotPasswordForm({
  initialEmail,
  onStep,
}: {
  initialEmail: string;
  onStep: (step: Step) => void;
}) {
  const forgotPassword = useForgotPassword();
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const keys = useKeyGroup('忘记密码');

  const submit = async () => {
    if (!email) {
      toast.notice('请输入邮箱');
      return;
    }
    setError(null);
    try {
      await forgotPassword.mutateAsync(email);
      toast.success('验证码已发送，请查看邮箱');
      onStep({ kind: 'reset', email });
    } catch (caught: unknown) {
      const message = getUserFacingMessage(caught);
      authLog.warn('Forgot password failed', {}, caught);
      setError(message);
    }
  };

  const submitKey: SubmitKey = { key: 'send', label: '发送验证码', action: submit };

  return (
    <KeyGroupProvider group={keys}>
      <form className="login-form" onSubmit={keys.form(submitKey).onSubmit}>
        <p className="login-form-subtitle">输入注册邮箱，我们将发送验证码</p>
        <DraftFieldset legend="注册邮箱">
          <TextField
            ref={focusStep}
            type="email"
            value={email}
            placeholder="邮箱"
            autoComplete="email"
            onChange={(event) => setEmail(event.target.value)}
          />
        </DraftFieldset>
        {error && <p className="login-error">{error}</p>}
        <Button type="submit" submit={submitKey}>
          {keys.lookOf(submitKey.key).busy ? '发送中…' : '发送验证码'}
        </Button>
        <Button
          variant="secondary"
          onClick={() => onStep({ kind: 'email', isSignUp: false, email })}
        >
          返回登录
        </Button>
      </form>
    </KeyGroupProvider>
  );
}

function ResetPasswordForm({ email, onStep }: { email: string; onStep: (step: Step) => void }) {
  const resetPassword = useResetPassword();
  const forgotPassword = useForgotPassword();
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const keys = useKeyGroup('重置密码');

  const submit = async () => {
    if (!code || !newPassword) {
      toast.notice('请输入验证码和新密码');
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      toast.notice('密码至少6位');
      return;
    }
    setError(null);
    try {
      await resetPassword.mutateAsync({ email, code, newPassword });
      toast.success('密码重置成功');
      onStep({ kind: 'email', isSignUp: false, email });
    } catch (caught: unknown) {
      const message = getUserFacingMessage(caught);
      authLog.warn('Reset password failed', {}, caught);
      setError(message);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      await forgotPassword.mutateAsync(email);
      toast.success('验证码已重新发送');
    } catch (caught: unknown) {
      authLog.warn('Resend reset code failed', {}, caught);
      setError(getUserFacingMessage(caught));
    }
  };

  const submitKey: SubmitKey = { key: 'reset', label: '重置密码', action: submit };
  const resendKey: SubmitKey = { key: 'resend', label: '重新发送验证码', action: resend };

  return (
    <KeyGroupProvider group={keys}>
      <form className="login-form" onSubmit={keys.form(submitKey).onSubmit}>
        <p className="login-form-subtitle">{`验证码已发送至 ${email}`}</p>
        <DraftFieldset legend="重置密码">
          <TextField
            ref={focusStep}
            value={code}
            placeholder="6位验证码"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            onChange={(event) => setCode(event.target.value)}
          />
          <TextField
            type="password"
            reveal
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="新密码（至少6位）"
            autoComplete="new-password"
          />
        </DraftFieldset>
        {error && <p className="login-error">{error}</p>}
        <Button type="submit" submit={submitKey}>
          {keys.lookOf(submitKey.key).busy ? '重置中…' : '重置密码'}
        </Button>
        <div className="login-text-keys">
          <Button variant="text" submit={resendKey}>
            没收到？重新发送
          </Button>
        </div>
        <Button
          variant="secondary"
          onClick={() => onStep({ kind: 'email', isSignUp: false, email })}
        >
          返回登录
        </Button>
      </form>
    </KeyGroupProvider>
  );
}
