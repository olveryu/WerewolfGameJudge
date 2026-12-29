import { TESTIDS as ids } from '@/testids';

import type { PreviewGame } from './previewGames';

const confirm = ids.roomActionZoneConfirm;
const nightInfo = [ids.lastNightInfoButton, confirm];
const grant = [...nightInfo, ids.alertButton(0), ids.shareReviewButton];
const identity = [ids.roomViewIdentityButton, confirm];

// Each path presses the real room keys in order. Its last ID is the visible result, not a key.
const paths = {
  menu: [ids.roomMenuButton, ids.roomMenuSheet],
  invite: [ids.roomMenuButton, ids.roomShareButton, ids.qrCodeModal],
  review: [ids.roomReviewOpenButton, ids.roomReviewDialog],
  'night-info': [...nightInfo, ids.alertModal],
  'review-access': [...grant, ids.shareReviewModal],
  'night-review': [
    ...grant,
    ids.shareReviewSeat(1),
    ids.shareReviewConfirmButton,
    ids.roomReviewOpenButton,
    confirm,
    ids.roomReviewDialog,
  ],
  identity: [...identity, ids.roleCardModal],
  'fib-card': [...identity, ids.fibIdentityModal],
  'word-card': [...identity, ids.undercoverWordModal],
  hand: [ids.roomViewIdentityButton, ids.toolboxHand],
  dice: [ids.toolboxOpenDice, ids.toolboxCup],
  'team-vote': [ids.avalonVoteOpen, ids.avalonVoteModal],
  'quest-card': [ids.avalonQuestOpen, ids.avalonQuestModal],
  history: [ids.avalonHistoryButton, ids.avalonHistoryOverlay],
  ballot: [ids.secrethitlerGameAction, ids.secrethitlerActionModal],
};

export function scenesForRoom(game: PreviewGame) {
  const group = game.id;
  const lobby = group === 'werewolf' ? 'seated' : group === 'toolbox' ? 'preparing' : 'lobby';
  function entry(phase: string, surface: keyof typeof paths, label: string, scene = surface) {
    const viewer = game.viewers(phase)[0]?.id;
    if (!viewer) throw new Error(`${group}/${phase}: missing initial viewer`);
    const query = new URLSearchParams({
      embedded: '1',
      game: group,
      phase,
      viewer,
      page: 'room',
      surface,
    });
    return { group, scene, label, link: `/preview/?${query}`, room: true };
  }
  const scenes = [entry(lobby, 'menu', '房间菜单'), entry(lobby, 'invite', '分享房间')];
  if (group === 'toolbox') {
    return [...scenes, entry('active', 'hand', '我的身份'), entry('active', 'dice', '骰盅')];
  }
  if (group === 'werewolf') {
    return [
      ...scenes,
      entry('assigned', 'identity', '身份牌'),
      entry('dawn', 'night-info', '昨夜信息'),
      entry('dawn', 'review-access', '授权查看复盘'),
      entry('dawn', 'night-review', '本局复盘 · 第一夜', 'review'),
    ];
  }
  scenes.push(entry('ended', 'review', '本局复盘'));
  if (group === 'avalon' || group === 'secrethitler') {
    scenes.push(entry('viewing', 'identity', '身份牌'));
  }
  if (group === 'avalon') {
    scenes.push(
      entry('vote', 'team-vote', '组队投票 · 选票'),
      entry('quest', 'quest-card', '任务出牌'),
      entry('ended', 'history', '对局记录'),
    );
  }
  if (group === 'secrethitler') scenes.push(entry('voting', 'ballot', '政府投票 · 选票'));
  if (group === 'fibking') scenes.push(entry('viewing', 'fib-card', '身份牌'));
  if (group === 'undercover') scenes.push(entry('viewing', 'word-card', '词卡'));
  return scenes;
}

function waitForKey(surface: string, id: string, result: string): Promise<HTMLElement | null> {
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(check);
    const timeout = window.setTimeout(() => {
      observer.disconnect();
      reject(new Error(`${surface}：等待 ${id} 超时，请检查场景阶段和玩家权限`));
    }, 8000);
    function check() {
      // Some rooms auto-open the acting player's dialog when the stage mounts.
      const shown = document.querySelector<HTMLElement>(`[data-testid="${result}"]`);
      const element = shown ?? document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (!element || element.closest('[hidden], [inert], [aria-hidden="true"]')) return;
      if (!shown && element.closest('[aria-disabled="true"], :disabled, [data-armed="false"]'))
        return;
      observer.disconnect();
      window.clearTimeout(timeout);
      resolve(shown ? null : element);
    }
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    check();
  });
}

export async function activateRoomSurface(surface: string): Promise<void> {
  const path = Object.entries(paths).find(([key]) => key === surface)?.[1];
  const result = path?.at(-1);
  if (!path || !result) throw new Error(`未知房间场景：${surface}`);
  for (const id of path) {
    const element = await waitForKey(surface, id, result);
    if (!element) return;
    element.click();
  }
}
