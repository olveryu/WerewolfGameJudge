import process from 'node:process';
import { fail, runCheck } from '../../deliver-change/scripts/ledger-table.mjs';
import { checkAudit } from './audit-ledger.mjs';

runCheck(() => {
  const [file, mode, code, ...extra] = process.argv.slice(2);
  if (!file || extra.length || !((!mode && !code) || (mode === '--advance' && code))) {
    fail('Usage: node check-audit.mjs AUDIT [--advance CODE]');
  }

  return checkAudit(file, { mode, code });
});
