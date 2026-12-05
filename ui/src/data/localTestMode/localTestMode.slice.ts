import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

const localTestModeSlice = createSlice({
  name: 'localTestMode',
  initialState: { isEnabled: false },
  reducers: {
    setLocalTestMode: (state, action: PayloadAction<boolean>) => {
      state.isEnabled = action.payload;
    },
  },
});

export const { setLocalTestMode } = localTestModeSlice.actions;
export const localTestModeReducer = localTestModeSlice.reducer;
