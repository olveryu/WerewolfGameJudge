/** Flattens a rules document into every visible string, for copy-contract tests on the data. */
import type { GameRulesDoc } from '@/components/GameRules';

export function collectRuleTexts(doc: GameRulesDoc): readonly string[] {
  const texts: string[] = [doc.title, doc.heading, doc.intro, ...doc.notices];
  for (const fact of doc.facts) texts.push(fact.label, fact.value);
  for (const section of doc.sections) {
    texts.push(section.title);
    for (const item of section.items) texts.push(item.title, item.description);
  }
  if (doc.quickStart !== null) {
    const { flow, perspectives } = doc.quickStart;
    texts.push(flow.loop.join(''));
    for (const node of flow.nodes) texts.push(node.title, node.note.join(''));
    for (const perspective of perspectives) {
      texts.push(perspective.title);
      for (const [label, text] of perspective.rows) texts.push(label, text);
    }
  }
  return texts;
}
