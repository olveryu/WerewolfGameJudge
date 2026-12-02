import './WechatLoginEntry.css';

import { useEffect } from 'react';

import { Button } from '@/components/Button';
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
  useEffect(() => {
    if (!beginAutomaticWechatLoginAttempt()) return;

    void relaunchWithWechatLogin().catch((error: unknown) => {
      handleError(error, { label: '微信自动登录', logger: authLog });
    });
  }, []);

  const retryLogin = () => {
    clearAutomaticWechatLoginAttempt();
    void relaunchWithWechatLogin().catch((error: unknown) => {
      handleError(error, { label: '微信登录', logger: authLog });
    });
  };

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
        <Button onClick={retryLogin}>进入游戏</Button>
        <p className="wechat-entry-hint">首次使用需要初始化，请稍等</p>
      </div>
    </main>
  );
}
