/**
 * The ids of the skeleton's placeholder identities — the one source every generated file and the
 * 接入报告 read. Templates spell them as the `__SCAFFOLD_IDENTITY_ID__` /
 * `__SCAFFOLD_NIGHT_ROLE_ID__` tokens (engine constants, portrait and line art file names), so
 * the engine id, the art file paths and the report's list of files to supply cannot drift apart.
 */

/** The identity the scaffold deals (`<GAME>_TODO_IDENTITY`). */
export const SCAFFOLD_IDENTITY_ID = 'todo';

/** The role id the scaffold night step is shown as (`<GAME>_TODO_NIGHT_ROLE`). */
export const SCAFFOLD_NIGHT_ROLE_ID = 'todoNightRole';

/** Template tokens for the ids above; the generator adds them to every render. */
export const SCAFFOLD_ID_TOKENS = Object.freeze({
  __SCAFFOLD_IDENTITY_ID__: SCAFFOLD_IDENTITY_ID,
  __SCAFFOLD_NIGHT_ROLE_ID__: SCAFFOLD_NIGHT_ROLE_ID,
});
