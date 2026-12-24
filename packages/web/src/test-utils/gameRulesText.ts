/** Flattens a rules document into every visible string, for copy-contract tests on the data. */
import type { GameRulesDoc, RuleItem } from '@/components/GameRules';

function plainText(text: RuleItem['description']): string {
  if (typeof text === 'string') return text;
  if ('rows' in text) return text.rows.flat().join('');
  if ('steps' in text) return text.steps.join('');
  if ('track' in text) return text.track.join('') + (text.note ?? '');
  if ('ticks' in text) return text.ticks.join('');
  return [text.before, text.focus, text.after].join('');
}

export function collectRuleTexts(doc: GameRulesDoc): readonly string[] {
  const texts: string[] = [doc.title, doc.heading, doc.intro, ...doc.notices];
  for (const fact of doc.facts) texts.push(fact.label, fact.value);
  for (const section of doc.sections) {
    texts.push(section.title);
    for (const item of section.items) texts.push(item.title, plainText(item.description));
  }
  if (doc.quickStart !== null) {
    const { flow, perspectives } = doc.quickStart;
    texts.push(flow.loop.join(''));
    for (const node of flow.nodes) texts.push(node.title, node.note.join(''));
    for (const perspective of perspectives) {
      texts.push(perspective.title);
      for (const [, label, text] of perspective.rows) texts.push(label, plainText(text));
    }
  }
  return texts;
}
