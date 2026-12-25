import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import type { RoomBgmControlState } from '@/features/room/audio/useRoomBgmControl';
import { TESTIDS } from '@/testids';

/** Host music control backed by the player's actual playback state. */
export function RoomBgmToggle({ bgm }: { readonly bgm: RoomBgmControlState }) {
  return (
    <IconButton
      label={bgm.isBgmPlaying ? '暂停音乐' : '播放音乐'}
      icon={<InkIcon name={bgm.isBgmPlaying ? 'pause' : 'treble'} />}
      onClick={bgm.isBgmPlaying ? bgm.stopBgm : bgm.playBgm}
      data-testid={TESTIDS.bgmToggleButton}
    />
  );
}
