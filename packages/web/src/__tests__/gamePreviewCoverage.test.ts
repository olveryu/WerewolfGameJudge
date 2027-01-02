import { AVALON_STATE_CODEC } from '@game-judge/game-engine/games/avalon/public';
import { DECRYPTO_STATE_CODEC } from '@game-judge/game-engine/games/decrypto/public';
import { DRAWBLUFF_STATE_CODEC } from '@game-judge/game-engine/games/drawbluff/public';
import { DRAWGUESS_STATE_CODEC } from '@game-judge/game-engine/games/drawguess/public';
import { FIB_STATE_CODEC } from '@game-judge/game-engine/games/fibking/public';
import { FOREHEAD_STATE_CODEC } from '@game-judge/game-engine/games/forehead/public';
import { PICTIONARY_STATE_CODEC } from '@game-judge/game-engine/games/pictionary/public';
import { SECRETHITLER_STATE_CODEC } from '@game-judge/game-engine/games/secrethitler/public';
import { SPOTMATCH_STATE_CODEC } from '@game-judge/game-engine/games/spotmatch/public';
import { STORY_RELAY_STATE_CODEC } from '@game-judge/game-engine/games/storyrelay/public';
import { TOOLBOX_STATE_CODEC } from '@game-judge/game-engine/games/toolbox/public';
import { UNDERCOVER_STATE_CODEC } from '@game-judge/game-engine/games/undercover/public';
import {
  getWerewolfViewModel,
  NIGHT_STEP_ORDER,
  WEREWOLF_STATE_CODEC,
} from '@game-judge/game-engine/games/werewolf/public';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type {
  BaseGameState,
  GameStateCodec,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { matchRoutes, type RouteObject } from 'react-router';

import { routes } from '@/app/routes';
import { GALLERY_RANKING_CASES, GALLERY_ROOM_MENU_BLOCKS } from '@/routes/bench/galleryCases';
import { GALLERY_RANKING_IDS } from '@/routes/bench/galleryRankings';
import { GALLERY_MENU_IDS } from '@/routes/bench/galleryRoomMenus';

import { galleryScenes, galleryView } from '../../preview/galleryScenes';
import {
  defaultPreviewPopulation,
  getPreviewGame,
  previewCatalogue,
  previewGames,
  roomScenes,
} from '../../preview/previewGames';
import { roomReference } from '../../preview/roomReferences';
import { uiScenes } from '../../preview/uiScenes';

const codecs = {
  avalon: AVALON_STATE_CODEC,
  decrypto: DECRYPTO_STATE_CODEC,
  drawbluff: DRAWBLUFF_STATE_CODEC,
  drawguess: DRAWGUESS_STATE_CODEC,
  fibking: FIB_STATE_CODEC,
  forehead: FOREHEAD_STATE_CODEC,
  pictionary: PICTIONARY_STATE_CODEC,
  secrethitler: SECRETHITLER_STATE_CODEC,
  spotmatch: SPOTMATCH_STATE_CODEC,
  storyrelay: STORY_RELAY_STATE_CODEC,
  toolbox: TOOLBOX_STATE_CODEC,
  undercover: UNDERCOVER_STATE_CODEC,
  werewolf: WEREWOLF_STATE_CODEC,
} satisfies { [K in GameType]: GameStateCodec<BaseGameState<K>> };

type State<K extends GameType> = ReturnType<(typeof codecs)[K]['parse']>;
type Phase<T> = T extends { status: infer S extends string }
  ? S
  : T extends { phase: { kind: infer P extends string } }
    ? P
    : T extends { phase: infer P extends string }
      ? P
      : never;
type Coverage = { [K in GameType]: Record<Phase<State<K>>, readonly string[] | null> };

// null is a known gap, not a wildcard. New engine phases must be accounted for explicitly.
const words = {
  lobby: ['lobby'],
  preparing: ['preparing'],
  preparationFailed: ['preparationFailed'],
  viewing: ['viewing'],
  ongoing: ['ongoing'],
  ended: ['ended'],
};
const coverage: Coverage = {
  werewolf: {
    Unseated: ['unseated'],
    Seated: ['seated'],
    Assigned: ['assigned'],
    Ready: ['ready'],
    Ongoing: [
      'wolf',
      'vote',
      'witch',
      'hunter',
      'seer',
      ...NIGHT_STEP_ORDER.map((step) => `night-${step}`),
    ],
    Day: ['sheriff'],
    Ended: ['dawn'],
  },
  avalon: {
    lobby: ['lobby'],
    viewing: ['viewing'],
    night: ['night'],
    nominate: ['nominate'],
    vote: ['vote'],
    voteResult: ['voteResult'],
    quest: ['quest'],
    questResult: ['questResult'],
    lady: ['lady'],
    assassin: ['assassin'],
    ended: ['ended'],
  },
  storyrelay: {
    lobby: ['lobby'],
    dealing: ['dealing'],
    answering: ['opening', 'writing', 'collecting'],
    transition: ['transition'],
    gallery: ['gallery'],
    ended: ['ended'],
  },
  pictionary: {
    lobby: ['lobby'],
    dealing: ['dealing'],
    answering: ['opening', 'draw', 'guess'],
    transition: ['transition'],
    gallery: ['gallery'],
    ended: ['ended'],
  },
  drawguess: {
    lobby: ['lobby'],
    wordSelect: ['wordSelect'],
    drawing: ['drawing'],
    roundEnd: ['roundEnd'],
    ended: ['ended'],
  },
  drawbluff: {
    lobby: ['lobby', 'ref-lobby'],
    playing: [
      'playing',
      'wordSelect',
      'drawing',
      'writing',
      'voting',
      'reveal',
      'ref-dealing',
      'ref-deal-failed',
      'ref-word-select',
      'ref-word-select-spectator',
      'ref-word-chosen',
      'ref-drawing',
      'ref-drawn',
      'ref-answer',
      'ref-answer-partial',
      'ref-answer-many',
      'ref-answer-collecting',
      'ref-reveal-shared',
      'ref-answer-drawing-failed',
      'ref-answer-submitted',
      'ref-answer-artist',
      'ref-answer-spectator',
      'ref-vote',
      'ref-vote-countdown',
      'ref-vote-long',
      'ref-vote-15',
      'ref-vote-artist',
      'ref-vote-spectator',
      'ref-reveal-host',
      'ref-reveal-player',
      'ref-reveal-15',
      'ref-reveal-long',
    ],
    ended: ['ended', 'ref-ended'],
  },
  decrypto: {
    lobby: ['lobby'],
    teams: ['teams'],
    preparing: ['preparing'],
    playing: ['playing', 'guess', 'reveal'],
    ended: ['ended'],
  },
  forehead: {
    lobby: ['lobby', 'packs', 'void'],
    playing: [
      'playing',
      'guessing',
      'marked',
      'waiting',
      'missed',
      'solved',
      'removed',
      'botTurn',
      'eight',
    ],
    ended: ['ended', 'tie'],
  },
  spotmatch: { lobby: ['lobby'], playing: ['playing'], ended: ['ended'] },
  toolbox: { preparing: ['preparing'], active: ['active', 'revealed', 'drawn'] },
  fibking: words,
  undercover: words,
  secrethitler: {
    lobby: ['lobby'],
    viewing: ['viewing'],
    night: ['night'],
    election: ['election'],
    voting: ['voting', 'countdown'],
    legislativePresident: ['legislativePresident'],
    legislativeChancellor: ['legislativeChancellor'],
    vetoResponse: ['vetoResponse'],
    publicResult: ['publicResult'],
    executive: ['executive'],
    investigationResult: ['investigationResult'],
    ended: ['ended'],
  },
};

describe('Game Playground coverage', () => {
  it('keeps every fixture browsable and compares actual reviews across games', () => {
    const scenes = galleryScenes();
    const entries = (group: string, tab = '', query = '') =>
      [...galleryView(scenes, group, tab, query, [], []).rows.values()].flat();
    for (const game of previewGames) {
      const { tabs } = galleryView(scenes, game.id, '', '', [], []);
      const visible = (tabs.length ? tabs : ['']).flatMap((tab) => entries(game.id, tab));
      expect(new Set(visible)).toEqual(new Set(scenes.filter((scene) => scene.group === game.id)));
    }
    const reviews = entries('compare', '复盘');
    expect(reviews.map((scene) => scene.group).sort()).toEqual(
      GAME_TYPES.filter((id) => id !== 'toolbox').sort(),
    );
    expect(entries('werewolf', '', '复盘')).toEqual(expect.arrayContaining(reviews));
  });
  it('links room overlays to eligible registered viewers without replacing engine scenes', () => {
    const keys = new Set(previewCatalogue().map(({ group, scene }) => `${group}/${scene}`));
    const scenes = roomScenes();
    for (const { group, scene, link } of scenes) {
      const key = `${group}/${scene}`;
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
      const game = getPreviewGame(group);
      const query = new URL(link, 'https://preview.local').searchParams;
      expect(query.get('game')).toBe(group);
      const phase = query.get('phase') ?? '';
      expect(
        game.phases.map(({ id }) => id),
        key,
      ).toContain(phase);
      expect(
        game.viewers(phase).map(({ id }) => id),
        key,
      ).toContain(query.get('viewer'));
      expect(query.get('surface'), key).toBeTruthy();
      if (scene === 'review') expect(phase).toBe(group === 'werewolf' ? 'dawn' : 'ended');
    }
    for (const game of GAME_TYPES) {
      expect(keys.has(`${game}/menu`), game).toBe(true);
      expect(keys.has(`${game}/review`), game).toBe(game !== 'toolbox');
    }
  });
  it('includes every ranking and menu fixture in both the preview and visual gate', () => {
    expect([...GALLERY_RANKING_CASES].sort()).toEqual([...GALLERY_RANKING_IDS].sort());
    expect([...GALLERY_ROOM_MENU_BLOCKS].sort()).toEqual([...GALLERY_MENU_IDS].sort());
  });
  it.each(NIGHT_STEP_ORDER)('opens %s at the acting player, not just an ongoing room', (stepId) => {
    const game = getPreviewGame('werewolf');
    const id = `night-${stepId}`;
    const state = WEREWOLF_STATE_CODEC.parse(game.buildState?.(id, defaultPreviewPopulation));
    const viewer = game.viewers(id)[0]?.id;
    const seat = Object.entries(state.roster).find(
      ([, member]) => member && 'userId' in member && member.userId === viewer,
    )?.[0];
    if (seat === undefined) throw new Error(`${id} has no initial player`);
    expect(
      getWerewolfViewModel(state, { seat: Number(seat), isHost: viewer === state.hostUserId }).step,
    ).toMatchObject({ stepId, isActor: true });
  });
  it('reaches every registered route through a unique product or room scene', () => {
    expect(new Set(uiScenes.map((scene) => scene.id)).size).toBe(uiScenes.length);
    expect(new Set(previewGames.map((game) => game.id)).size).toBe(previewGames.length);
    const reached = new Set<RouteObject>();
    const registered = new Set(previewCatalogue().map((entry) => entry.scene));
    for (const scene of uiScenes) expect(registered.has(scene.id), scene.id).toBe(true);
    for (const path of [...uiScenes.map((scene) => scene.path), '/room/1234']) {
      const leaf = matchRoutes(routes, path)?.at(-1)?.route;
      if (!leaf) throw new Error(`No production route for ${path}`);
      reached.add(leaf);
    }
    function check(entries: RouteObject[], parent: string) {
      for (const route of entries) {
        const path = `${parent}/${route.path ?? '(index)'}`;
        if (route.children?.length) check(route.children, path);
        else expect(reached.has(route), `Missing UI Playground scene for ${path}`).toBe(true);
      }
    }
    check(routes, '');
  });
  it('registers every game exactly once, excluding design prototypes', () => {
    expect(
      previewGames
        .filter((game) => game.buildState !== null)
        .map((game) => game.id)
        .sort(),
    ).toEqual([...GAME_TYPES].sort());
  });
  it.each(GAME_TYPES)('%s: decodes every scene and checks its actual engine phase', (gameType) => {
    const game = getPreviewGame(gameType);
    if (!game.buildState) throw new Error(`${gameType}: missing engine preview`);
    for (const { id } of game.references ?? []) {
      const { state, identity } = roomReference(gameType, id);
      const raw = game.buildState(id, defaultPreviewPopulation);
      expect(codecs[gameType].parse(raw), `${gameType}/${id}`).toEqual(
        codecs[gameType].parse({ ...state, roomCode: raw.roomCode }),
      );
      expect(game.viewers(id)[0]?.id, `${gameType}/${id}`).toBe(
        identity.viewerUserId ?? identity.hostUserId,
      );
    }
    const phases: Record<string, readonly string[] | null> = coverage[gameType];
    const expected = Object.entries(phases).flatMap(([phase, scenes]) => {
      if (scenes === null) return [];
      expect(scenes.length, `${gameType}/${phase}: missing preview`).toBeGreaterThan(0);
      return scenes;
    });
    expect(expected.length).toBeGreaterThan(0);
    expect(game.phases.map((scene) => scene.id).sort()).toEqual(expected.sort());
    expect(new Set(expected).size).toBe(expected.length);
    for (const { id } of game.phases) {
      const raw = game.buildState(id, defaultPreviewPopulation);
      expect(raw.gameType, `${gameType}/${id}`).toBe(gameType);
      const state = codecs[gameType].parse(raw);
      expect(state.gameType).toBe(gameType);
      const phase =
        'status' in state
          ? state.status
          : typeof state.phase === 'string'
            ? state.phase
            : state.phase.kind;
      expect(phases[phase], `${gameType}/${id} reached ${phase}`).toContain(id);
    }
  });
});
