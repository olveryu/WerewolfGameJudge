import './WordEntry.css';

import book from '@/assets/journal/book.webp';
import { InkWash } from '@/components/InkWash';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { TESTIDS } from '@/testids';

export type WordEntryData =
  | { readonly word: string; readonly meaning: string; readonly usage: string }
  | {
      readonly words: readonly {
        readonly portrait: RolePortraitImage;
        readonly label: string;
        readonly word: string;
      }[];
    };

/** The same public words and illustrations in the room, reader and image. */
export function WordEntry({ entry }: { readonly entry: WordEntryData }) {
  if ('words' in entry)
    return (
      <div className="word-pair">
        {entry.words.map(({ portrait, label, word }) => (
          <div key={label}>
            <RolePortrait image={portrait} size="md" />
            <span>{label}</span>
            <strong>{word}</strong>
          </div>
        ))}
      </div>
    );
  return (
    <div className="word-entry" data-testid={TESTIDS.fibDictionary}>
      <InkWash src={book} />
      <strong data-testid={TESTIDS.fibIdentityWord}>{entry.word}</strong>
      <b>核心释义</b>
      <p data-testid={TESTIDS.fibIdentityCoreMeaning}>{entry.meaning}</p>
      <b>使用提示</b>
      <p data-testid={TESTIDS.fibIdentityUsageNote}>{entry.usage}</p>
    </div>
  );
}
