import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { checkForUpdates, getUpdateState, handleAppState, subscribeUpdates, type UpdateState } from '@/services/appUpdate';
import { getUiMode } from '@/state/uiMode';

/** Mount once (root layout). Checks on start and on every return to the foreground. */
export function useAppUpdate(): UpdateState {
  const [state, setState] = useState<UpdateState>(getUpdateState());

  useEffect(() => {
    const unsubscribe = subscribeUpdates(setState);
    void checkForUpdates();
    const sub = AppState.addEventListener('change', (next) => {
      void handleAppState(next, getUiMode());
    });
    return () => {
      unsubscribe();
      sub.remove();
    };
  }, []);

  return state;
}

/** Marks a screen or flow as busy while `active` is true, so no update reload interrupts it. */
export { setUpdateBusy } from '@/services/appUpdate';
