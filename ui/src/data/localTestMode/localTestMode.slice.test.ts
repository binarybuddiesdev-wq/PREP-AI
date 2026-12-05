import { describe, expect, it } from 'vitest';
import { localTestModeReducer, setLocalTestMode } from './localTestMode.slice';

describe('localTestModeReducer', () => {
  it('keeps local test mode disabled until a user explicitly enables it', () => {
    expect(localTestModeReducer(undefined, { type: 'init' })).toEqual({ isEnabled: false });
  });

  it('updates the client preference when the user changes the toggle', () => {
    expect(localTestModeReducer(undefined, setLocalTestMode(true))).toEqual({ isEnabled: true });
    expect(localTestModeReducer({ isEnabled: true }, setLocalTestMode(false))).toEqual({
      isEnabled: false,
    });
  });
});
