/** Product background-music metadata and static asset registry. */

import bgmBathroomDance from '../../../../../../assets/bgm/bathroom_dance.m4a';
import bathroomDanceMp3 from '../../../../../../assets/bgm/bathroom_dance.mp3';
import bgmCallMeJoker from '../../../../../../assets/bgm/call_me_joker.m4a';
import callMeJokerMp3 from '../../../../../../assets/bgm/call_me_joker.mp3';
import bgmDefeatedClown from '../../../../../../assets/bgm/defeated_clown.m4a';
import defeatedClownMp3 from '../../../../../../assets/bgm/defeated_clown.mp3';
import bgmFinale from '../../../../../../assets/bgm/finale.m4a';
import finaleMp3 from '../../../../../../assets/bgm/finale.mp3';
import bgmGustave from '../../../../../../assets/bgm/gustave.m4a';
import gustaveMp3 from '../../../../../../assets/bgm/gustave.mp3';
import bgmLumiereALaube from '../../../../../../assets/bgm/lumiere_a_laube.m4a';
import lumiereALaubeMp3 from '../../../../../../assets/bgm/lumiere_a_laube.mp3';
import bgmSpeakSoftlyLove from '../../../../../../assets/bgm/speak_softly_love.m4a';
import speakSoftlyLoveMp3 from '../../../../../../assets/bgm/speak_softly_love.mp3';
import bgmTheGodfatherWaltz from '../../../../../../assets/bgm/the_godfather_waltz.m4a';
import theGodfatherWaltzMp3 from '../../../../../../assets/bgm/the_godfather_waltz.mp3';
import bgmTheImmigrant from '../../../../../../assets/bgm/the_immigrant.m4a';
import theImmigrantMp3 from '../../../../../../assets/bgm/the_immigrant.mp3';

type BgmTrackId =
  | 'finale'
  | 'speakSoftlyLove'
  | 'theGodfatherWaltz'
  | 'theImmigrant'
  | 'gustave'
  | 'lumiereALaube'
  | 'defeatedClown'
  | 'bathroomDance'
  | 'callMeJoker';

/** One selectable background-music track. */
export interface BgmTrackEntry {
  readonly id: BgmTrackId;
  readonly label: string;
  readonly subtitle: string;
  readonly mood: string;
  readonly url: string;
  readonly mp3Url: string;
}

export const BGM_TRACKS: readonly BgmTrackEntry[] = [
  {
    id: 'theGodfatherWaltz',
    label: 'The Godfather Waltz',
    subtitle: '教父华尔兹',
    mood: '优雅庄重',
    url: bgmTheGodfatherWaltz,
    mp3Url: theGodfatherWaltzMp3,
  },
  {
    id: 'speakSoftlyLove',
    label: 'Speak Softly Love',
    subtitle: '温柔倾诉',
    mood: '浪漫深情',
    url: bgmSpeakSoftlyLove,
    mp3Url: speakSoftlyLoveMp3,
  },
  {
    id: 'theImmigrant',
    label: 'The Immigrant',
    subtitle: '移民者',
    mood: '悠远苍凉',
    url: bgmTheImmigrant,
    mp3Url: theImmigrantMp3,
  },
  {
    id: 'finale',
    label: 'Finale',
    subtitle: '终曲',
    mood: '紧张宏大',
    url: bgmFinale,
    mp3Url: finaleMp3,
  },
  {
    id: 'gustave',
    label: 'Gustave',
    subtitle: '古斯塔夫',
    mood: '深情忧伤',
    url: bgmGustave,
    mp3Url: gustaveMp3,
  },
  {
    id: 'lumiereALaube',
    label: "Lumière à l'Aube",
    subtitle: '破晓微光',
    mood: '空灵静谧',
    url: bgmLumiereALaube,
    mp3Url: lumiereALaubeMp3,
  },
  {
    id: 'defeatedClown',
    label: 'Defeated Clown',
    subtitle: '落败小丑',
    mood: '阴郁沉重',
    url: bgmDefeatedClown,
    mp3Url: defeatedClownMp3,
  },
  {
    id: 'bathroomDance',
    label: 'Bathroom Dance',
    subtitle: '浴室之舞',
    mood: '诡谲压抑',
    url: bgmBathroomDance,
    mp3Url: bathroomDanceMp3,
  },
  {
    id: 'callMeJoker',
    label: 'Call Me Joker',
    subtitle: '小丑降临',
    mood: '癫狂张扬',
    url: bgmCallMeJoker,
    mp3Url: callMeJokerMp3,
  },
] as const;

const VALID_BGM_TRACK_IDS: ReadonlySet<string> = new Set<BgmTrackId>(
  BGM_TRACKS.map((track) => track.id),
);

const BGM_TRACK_BY_ID = new Map(BGM_TRACKS.map((track) => [track.id, track]));
if (BGM_TRACK_BY_ID.size !== BGM_TRACKS.length) {
  throw new Error('[FAIL-FAST] Duplicate BGM track registration');
}

function getBgmTrack(trackId: BgmTrackId): BgmTrackEntry {
  const track = BGM_TRACK_BY_ID.get(trackId);
  if (track === undefined) {
    throw new Error(`[FAIL-FAST] Missing BGM track ${trackId}`);
  }
  return track;
}

/** A specific track, or `'random'` for the shuffled playlist of every track. */
export type BgmTrackSetting = BgmTrackId | 'random';

export function isBgmTrackSetting(value: unknown): value is BgmTrackSetting {
  return value === 'random' || (typeof value === 'string' && VALID_BGM_TRACK_IDS.has(value));
}

/**
 * The URLs `BgmPlayer.start` receives for a track setting: every track for `'random'`
 * (the player shuffles a multi-track list), otherwise the one selected track (looped).
 */
export function resolveBgmTrackUrls(track: BgmTrackSetting): string[] {
  if (track === 'random') return BGM_TRACKS.map((entry) => entry.url);
  return [getBgmTrack(track).url];
}

/** Default BGM volume (0.0–1.0). */
export const BGM_VOLUME = 0.5;

/** Choose the same single codec for preparation and playback. */
export function playbackSource(audio: HTMLAudioElement, url: string): string {
  const track = BGM_TRACKS.find((entry) => entry.url === url);
  if (!track || audio.canPlayType('audio/mp4; codecs="mp4a.40.2"')) return url;
  return track.mp3Url;
}
