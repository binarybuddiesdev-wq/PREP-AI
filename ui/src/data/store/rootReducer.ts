import { combineReducers } from '@reduxjs/toolkit';
import { themeReducer } from '@/data/theme';
import { feedbackReducer } from '@/data/feedback';
import { localTestModeReducer } from '@/data/localTestMode';

export const rootReducer = combineReducers({
  theme: themeReducer,
  feedback: feedbackReducer,
  localTestMode: localTestModeReducer,
  _placeholder: (state: null = null) => state,
});
