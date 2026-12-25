import type { SubmitKey } from '@/components/keyPress';

/**
 * A submit key for a room command. `key` is handed to `submit` as the `actionKey` the command
 * must be submitted with: one source, so the room's flight always names the key that started it,
 * and that key shows busy while the room's other submit keys are held (keyPress.ts). The key reads
 * the room's group from `RoomShell`'s provider; `label` names it in the UI. `ask` is the key's
 * question before its command (`SubmitKey.ask`): while it is open nothing is in flight.
 */
export function commandSubmitKey(
  key: string,
  label: string,
  submit: (actionKey: string) => Promise<unknown>,
  options: { readonly ask?: SubmitKey['ask'] } = {},
): SubmitKey {
  return {
    key,
    label,
    action: async () => {
      await submit(key);
    },
    ...(options.ask === undefined ? {} : { ask: options.ask }),
  };
}
