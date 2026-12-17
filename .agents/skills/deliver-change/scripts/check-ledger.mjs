import process from 'node:process';
import { checkChangeLedger } from './change-ledger.mjs';
import { FULL_HASH, fail, runCheck } from './ledger-table.mjs';

runCheck(() => {
  const [file, mode, head, ...extra] = process.argv.slice(2);
  if (
    !file ||
    extra.length ||
    !(
      (!mode && !head) ||
      (mode === '--close' && !head) ||
      (mode === '--before-merge' && FULL_HASH.test(head ?? ''))
    )
  ) {
    fail('Usage: node check-ledger.mjs LEDGER [--close | --before-merge HEAD]');
  }
  const { name, items } = checkChangeLedger(file, { mode, head });
  return `${mode ?? 'Structure'} OK: ${name}, ${items.size} items`;
});
