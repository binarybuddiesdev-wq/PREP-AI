import { useDispatch, useSelector } from 'react-redux';

import { setLocalTestMode } from '@/data';
import type { AppDispatch, RootState } from '@/data';

export const useLocalTestMode = () => {
  const dispatch = useDispatch<AppDispatch>();
  const isEnabled = useSelector((state: RootState) => state.localTestMode.isEnabled);

  return {
    isEnabled,
    setEnabled: (enabled: boolean) => dispatch(setLocalTestMode(enabled)),
  };
};
