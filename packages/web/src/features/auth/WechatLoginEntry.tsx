import './WechatLoginEntry.css';

import { useEffect, useEffectEvent } from 'react';

import { Button } from '@/components/Button';
import { useKeyGroup } from '@/components/useKeyGroup';
import { handleError } from '@/utils/errorPipeline';
import { authLog } from '@/utils/logger';
import {
  beginAutomaticWechatLoginAttempt,
  clearAutomaticWechatLoginAttempt,
  relaunchWithWechatLogin,
} from '@/utils/miniProgram';

import splashArt from '../../../../../assets/pwa/web/splash-wolf-blue.webp';

/**
 * Automatically starts the native WeChat claim flow when no session can be restored. The button
 * remains available for retries if the automatic attempt cannot complete.
 */
export function WechatLoginEntry() {
  // The automatic attempt and the 进入游戏 key share one group: while either relaunch is in
  // flight the key cannot start a second one.
  const keys = useKeyGroup<'automatic' | 'enter'>('微信登录');
  const automaticAttempt = keys.key('automatic', '微信自动登录', () =>
    relaunchWithWechatLogin().catch((error: unknown) => {
      handleError(error, { label: '微信自动登录', logger: authLog });
    }),
  );
  const enterKey = keys.key('enter', '进入游戏', () => {
    clearAutomaticWechatLoginAttempt();
    return relaunchWithWechatLogin().catch((error: unknown) => {
      handleError(error, { label: '微信登录', logger: authLog });
    });
  });
  const startAutomaticAttempt = useEffectEvent(() => {
    if (!beginAutomaticWechatLoginAttempt()) return;
    automaticAttempt.onClick();
  });
  useEffect(() => {
    startAutomaticAttempt();
  }, []);

  return (
    <main className="night-art">
      <img className="night-art-image" src={splashArt} alt="" />
      <span className="night-art-shade" />
      <div className="night-art-title">
        <h1>狼 人 杀</h1>
        <span className="night-art-divider" />
        <span className="night-art-subtitle">电 子 裁 判</span>
      </div>
      <div className="night-art-bottom">
        <Button {...enterKey}>进入游戏</Button>
        <p className="wechat-entry-hint">首次使用需要初始化，请稍等</p>
      </div>
    </main>
  );
}
