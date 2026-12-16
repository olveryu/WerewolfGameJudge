/** The match history's dates (docs/DESIGN.md「历史对局」): the day (「12月15日」) and the time (「22:41」). */
const DAY = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const TIME = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatMatchDay(completedAt: number): string {
  return DAY.format(completedAt);
}

export function formatMatchTime(completedAt: number): string {
  return TIME.format(completedAt);
}
