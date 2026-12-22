const registryName = 'wwgj-preview-registry';
const databaseId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const registration = /^wwgj-pr-([1-9]\d*)-([1-9]\d*)-([1-9]\d*)$/;

/** Count the private registry as well as the replacement database on first use. */
export function checkCapacity({ stacks, total, initialized }, pr) {
  if (total + (initialized ? 1 : 2) > 10 || new Set([...stacks.map((s) => s.pr), pr]).size > 3)
    throw new Error(
      `No preview capacity: ${total}/10 databases, maximum three PRs including #${pr}`,
    );
}

function validateDatabase(db, name) {
  if (db.name !== name || !databaseId.test(db.uuid))
    throw new Error(`Unexpected D1 identity for ${name}`);
  return db.uuid;
}

/** Only the main-branch workflows can access this D1. It is never a game binding. */
export async function openRegistry(api, createForPr) {
  const databases = await api('d1/database?per_page=100');
  let db = databases.find((entry) => entry.name === registryName);
  if (!db) {
    if (databases.some((entry) => registration.test(entry.name)))
      throw new Error(
        'Preview databases exist without their registry; manual reconciliation required',
      );
    if (!createForPr) return null;
    checkCapacity({ stacks: [], total: databases.length, initialized: false }, createForPr);
    db = await api('d1/database', 'POST', { name: registryName });
    databases.push(db);
  }
  const id = validateDatabase(db, registryName);
  async function query(sql, ...params) {
    const response = await api(`d1/database/${id}/query`, 'POST', { sql, params });
    if (response.length !== 1 || !response[0].success)
      throw new Error('Preview registry statement failed');
    return response[0];
  }
  if (createForPr)
    await query(`CREATE TABLE IF NOT EXISTS previews (
    name TEXT PRIMARY KEY, pr TEXT NOT NULL, sha TEXT NOT NULL,
    uuid TEXT UNIQUE, site TEXT, state TEXT NOT NULL CHECK(state IN ('candidate','live','retiring'))
  )`);
  const { results: stacks } = await query(
    'SELECT name, pr, sha, uuid, site, state FROM previews ORDER BY name',
  );
  const active = new Set();
  for (const stack of stacks) {
    const match = registration.exec(stack.name);
    if (
      !match ||
      match[1] !== stack.pr ||
      !/^[a-f0-9]{40}$/.test(stack.sha) ||
      (stack.uuid !== null && !databaseId.test(stack.uuid))
    )
      throw new Error('Invalid preview registry entry');
    const resource = databases.find((entry) => entry.name === stack.name);
    if (resource) {
      const uuid = validateDatabase(resource, stack.name);
      if (stack.uuid !== null && stack.uuid !== uuid)
        throw new Error(`D1 identity changed for ${stack.name}`);
      // A cancellation can occur between Cloudflare creating the D1 and recording its UUID.
      stack.uuid = uuid;
    } else if (stack.state === 'live' || databases.some((entry) => entry.uuid === stack.uuid)) {
      throw new Error(`Missing or renamed database ${stack.name}`);
    }
    if (stack.state === 'live') {
      if (active.has(stack.pr) || !stack.site)
        throw new Error(`Invalid live pointer for PR #${stack.pr}`);
      active.add(stack.pr);
    }
  }
  return {
    stacks,
    async approval(pr) {
      const table = await query(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name='preview_approvals'",
      );
      if (!table.results.length) return null;
      const { results } = await query('SELECT session, sha FROM preview_approvals WHERE pr=?', pr);
      return results[0] ?? null;
    },
    async approve(pr, session, sha) {
      await query(`CREATE TABLE IF NOT EXISTS preview_approvals (
        pr TEXT PRIMARY KEY, session TEXT NOT NULL, sha TEXT NOT NULL
      )`);
      await query(
        'INSERT OR REPLACE INTO preview_approvals (pr,session,sha) VALUES (?,?,?)',
        pr,
        session,
        sha,
      );
    },
    async advance(pr, grant, sha) {
      const result = sha
        ? await query(
            'UPDATE preview_approvals SET sha=? WHERE pr=? AND session=? AND sha=?',
            sha,
            pr,
            grant.session,
            grant.sha,
          )
        : await query(
            'DELETE FROM preview_approvals WHERE pr=? AND session=? AND sha=?',
            pr,
            grant.session,
            grant.sha,
          );
      if (result.meta.changes !== 1) throw new Error(`Approval changed while updating PR #${pr}`);
    },
    async reserve({ name, pr, sha }) {
      if (
        registration.exec(name)?.[1] !== pr ||
        !/^[a-f0-9]{40}$/.test(sha) ||
        databases.some((entry) => entry.name === name)
      )
        throw new Error(`Invalid or occupied preview name ${name}`);
      checkCapacity({ stacks, total: databases.length, initialized: true }, pr);
      await query(
        "INSERT INTO previews (name,pr,sha,state) VALUES (?,?,?,'candidate')",
        name,
        pr,
        sha,
      );
      const uuid = validateDatabase(await api('d1/database', 'POST', { name }), name);
      await query("UPDATE previews SET uuid=? WHERE name=? AND state='candidate'", uuid, name);
      return { name, pr, sha, uuid };
    },
    async activate(stack, site) {
      // One D1 statement commits both sides of the switch; no observer can see a gap.
      const result = await query(
        `UPDATE previews SET
        state=CASE WHEN name=? THEN 'live' ELSE 'retiring' END,
        site=CASE WHEN name=? THEN ? ELSE site END
        WHERE pr=? AND (state='live' OR name=?)
        AND EXISTS (SELECT 1 FROM previews WHERE name=? AND uuid=? AND state='candidate')`,
        stack.name,
        stack.name,
        site,
        stack.pr,
        stack.name,
        stack.name,
        stack.uuid,
      );
      if (!result.meta.changes) throw new Error(`Candidate no longer registered: ${stack.name}`);
    },
    async retire(stack, remove) {
      const result = await query(
        "UPDATE previews SET state='retiring' WHERE name=? AND state=?",
        stack.name,
        stack.state,
      );
      if (result.meta.changes !== 1)
        throw new Error(`Preview changed before retirement: ${stack.name}`);
      await remove(stack);
      await query("DELETE FROM previews WHERE name=? AND state='retiring'", stack.name);
    },
  };
}
