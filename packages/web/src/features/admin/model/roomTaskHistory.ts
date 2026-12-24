/** Evidence for one player's task. Never infer causality from the visual timeline's time buckets. */
import {
  causeName,
  headline,
  isAnomaly,
  isPauseCompanion,
  type RoomTimeline,
  type TimelineRow,
  timelineRows,
} from './roomDiagnostics';

interface TaskRows {
  readonly key: string;
  readonly roomId: string;
  readonly userId: string;
  readonly taskId: string;
  readonly client: TimelineRow[];
  readonly server: TimelineRow[];
  ambiguous: boolean;
}

function commandKey(row: TimelineRow) {
  return row.roomId && row.userId && row.commandId && row.event.startsWith('room.command.')
    ? JSON.stringify([row.roomId, row.userId, row.commandId])
    : null;
}

/** One command can only belong to one task. An ambiguous join is not evidence for either. */
function collectTasks(rows: readonly TimelineRow[]) {
  const tasks = new Map<string, TaskRows>();
  const owners = new Map<string, TaskRows | null>();
  for (const row of rows) {
    const { roomId, userId, taskId } = row;
    if (row.lane !== 'client' || !roomId || !userId || !taskId) continue;
    const key = JSON.stringify([roomId, userId, taskId]);
    let task = tasks.get(key);
    if (!task) {
      task = { key, roomId, userId, taskId, client: [], server: [], ambiguous: false };
      tasks.set(key, task);
    }
    const command = commandKey(row);
    if (!command) continue;
    const owner = owners.get(command);
    if (owner !== undefined && owner !== task) {
      if (owner) owner.ambiguous = true;
      task.ambiguous = true;
      owners.set(command, null);
    } else owners.set(command, task);
  }
  for (const row of rows) {
    const command = commandKey(row);
    const task =
      row.lane === 'client' && row.taskId
        ? tasks.get(JSON.stringify([row.roomId, row.userId, row.taskId]))
        : command && owners.get(command);
    if (task) task[row.lane].push(row);
  }
  return tasks;
}

/** The readiness hook emits a specific pause followed by its generic blocking reason. */
function gateHistory(rows: readonly TimelineRow[]) {
  let block: TimelineRow | undefined;
  let ready: TimelineRow | undefined;
  let lastStep: TimelineRow | undefined;
  for (const [index, row] of rows.entries()) {
    const previous = rows[index - 1];
    if (row.stage === 'mounted' || (previous && isPauseCompanion(previous, row))) continue;
    if (row.stage === 'reading' || row.stage === 'resume' || row.event === 'room.action.blocked') {
      block = row;
      ready = undefined;
    } else if (row.event === 'room.action.ready') {
      ready = row;
    }
    lastStep = row;
  }
  const recovered = block !== undefined && ready !== undefined;
  const suspect = block?.reason === 'offline' && !recovered;
  let gate: string | null = null;
  if (block) {
    const reason = headline(block);
    if (recovered) gate = `${reason}，随后恢复可操作`;
    else if (suspect) gate = '疑似卡在操作入口：离线受阻';
    else if (lastStep !== block) gate = `曾受阻：${reason}`;
    else if (
      block.reason === 'disabled' ||
      block.reason === 'closed' ||
      block.reason === 'idle' ||
      block.reason === 'backoff' ||
      (block.reason == null && !block.stage)
    )
      gate = `最后受阻：${reason}`;
    else gate = `正常等待：${reason}`;
  }
  return { gate, suspect };
}

function commandHistory(client: readonly TimelineRow[], server: readonly TimelineRow[]) {
  const result = client.filter((row) => row.event === 'room.command.settled').at(-1);
  const decision = server.filter((row) => row.event === 'room.command.decided').at(-1);
  const serverLast = server.at(-1);
  const refused = result?.outcome === 'domainRejected' || result?.outcome === 'rejected';
  const clientFailure = result && !refused && isAnomaly(result);
  const serverFailure =
    serverLast &&
    (serverLast.event === 'room.command.throttled' ||
      serverLast.event === 'room.command.unavailable' ||
      serverLast.outcome === 'conflict');
  const failure = clientFailure ? result : serverFailure && !result ? serverLast : null;
  const suspect = failure != null;
  const recovery =
    result?.outcome === 'success' && client.slice(0, client.indexOf(result)).some(isAnomaly);
  const resultText = result ? headline(result) : '未见客户端结果';
  const details = [recovery ? '客户端重试后已成功' : resultText];
  if (result?.cause) details.push(causeName(result.cause));
  if (decision) details.push(headline(decision));
  if (serverLast && serverLast !== decision) details.push(headline(serverLast));
  if (failure)
    details.unshift(decision?.outcome === 'success' ? '疑似卡在回执确认' : '疑似卡在提交');
  return { suspect, text: details.join(' · ') };
}

function inspect(task: TaskRows) {
  const { client, server } = task;
  const { gate, suspect } = gateHistory(client);
  const last = client.at(-1);
  if (!last) throw new Error('[FAIL-FAST] Task has no client evidence');
  const previous = client.at(-2);
  const lastHeadline = headline(previous && isPauseCompanion(previous, last) ? previous : last);
  const commands = new Map<string, { client: TimelineRow[]; server: TimelineRow[] }>();
  for (const row of [...client, ...server]) {
    if (!row.commandId) continue;
    let command = commands.get(row.commandId);
    if (!command) {
      command = { client: [], server: [] };
      commands.set(row.commandId, command);
    }
    command[row.lane].push(row);
  }
  const results = Array.from(commands, ([commandId, rows]) => ({
    commandId,
    ...commandHistory(rows.client, rows.server),
  }));
  return {
    ...task,
    gate,
    last,
    lastHeadline,
    results,
    suspect: suspect || results.some((result) => result.suspect),
    anomaly: client.some(isAnomaly) || server.some(isAnomaly),
  };
}

/** Derive only from loaded rows. Server time never supersedes a client checkpoint. */
export function inspectRoomTasks(timeline: RoomTimeline, player?: string) {
  const tasks = collectTasks(timelineRows(timeline, player));
  return Array.from(tasks.values(), inspect).sort(
    (a, b) => Number(b.suspect) - Number(a.suspect) || b.last.time - a.last.time,
  );
}
