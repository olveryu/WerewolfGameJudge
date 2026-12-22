/**
 * Asks a question that only holds for one subject (this turn, this seat's occupant) and takes it
 * back once the subject is gone, so an old dialog can never answer for a newer state.
 */

import { useCallback, useEffect, useRef } from 'react';

import { confirmAction } from '@/features/room/confirm';

interface AskedQuestion {
  readonly key: string;
  readonly subject: string;
  readonly withdraw: () => void;
}

/**
 * @param subjectOf The subject a question's key names now; null once its action is gone.
 * @returns `ask`, which shows the confirmation and remembers its key and subject.
 */
export function useScopedConfirm(subjectOf: (key: string) => string | null) {
  const asked = useRef<AskedQuestion | null>(null);
  useEffect(() => {
    const question = asked.current;
    if (question === null || subjectOf(question.key) === question.subject) return;
    asked.current = null;
    question.withdraw();
  });
  useEffect(
    () => () => {
      asked.current?.withdraw();
      asked.current = null;
    },
    [],
  );
  return useCallback(
    (key: string, subject: string, confirmation: Parameters<typeof confirmAction>[0]) => {
      asked.current = { key, subject, withdraw: confirmAction(confirmation) };
    },
    [],
  );
}
