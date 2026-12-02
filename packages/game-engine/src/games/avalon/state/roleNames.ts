/** Avalon role display names (D2 fixed boards); the one table the client and the Worker read. */

import type { AvalonRoleId } from './types';

const AVALON_ROLE_DISPLAY_NAMES: Readonly<Record<AvalonRoleId, string>> = {
  merlin: '梅林',
  percival: '派西维尔',
  loyalServant: '忠臣',
  morgana: '莫甘娜',
  assassin: '刺客',
  mordred: '莫德雷德',
  oberon: '奥伯伦',
  minion: '爪牙',
};

/** The role's Chinese name. */
export function getAvalonRoleDisplayName(role: AvalonRoleId): string {
  return AVALON_ROLE_DISPLAY_NAMES[role];
}
