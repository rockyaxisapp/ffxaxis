import { useEffect, useState } from 'react';

import { isUsernameAvailable } from '../services/userService';
import { useDebouncedValue } from './useDebouncedValue';
import { validateUsername } from '../utils/validation';

export type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'error';

/**
 * Debounced availability check for the registration username field.
 * The transaction in `createUserProfile` remains the authoritative guard;
 * this hook only improves the UX.
 */
export function useUsernameAvailability(username: string): UsernameStatus {
  const debounced = useDebouncedValue(username.trim(), 450);
  const debouncedValid = Boolean(debounced) && !validateUsername(debounced);

  // Derived status: when the input is empty/invalid there is nothing to check,
  // so the UI treats it as 'idle' without an extra state update.
  const [results, setResults] = useState<{
    key: string;
    status: Exclude<UsernameStatus, 'idle'>;
  } | null>(null);

  useEffect(() => {
    if (!debouncedValid) return;

    let cancelled = false;

    isUsernameAvailable(debounced)
      .then((available) => {
        if (!cancelled) {
          setResults({ key: debounced, status: available ? 'available' : 'taken' });
        }
      })
      .catch(() => {
        if (!cancelled) setResults({ key: debounced, status: 'error' });
      });

    return () => {
      cancelled = true;
    };
  }, [debounced, debouncedValid]);

  if (!debouncedValid) return 'idle';
  if (!results || results.key !== debounced) return 'checking';
  return results.status;
}
