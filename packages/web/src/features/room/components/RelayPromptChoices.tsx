import './RelayPromptChoices.css';

import { GameSettingsChoice } from '@/components/GameSettings';
import { TESTIDS } from '@/testids';

/** Select a local draft; only the separate ready action notifies the room. */
export function RelayPromptChoices({
  choices,
  value,
  disabled,
  onChange,
}: {
  readonly choices: readonly string[];
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (word: string) => void;
}) {
  return (
    <div className="relay-prompt-choices">
      <GameSettingsChoice
        title="选一个题词"
        hint={undefined}
        options={choices.map((word) => ({ label: word, value: word }))}
        value={value}
        optionTestId={(_, index) => TESTIDS.relayPromptOption(index)}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}
