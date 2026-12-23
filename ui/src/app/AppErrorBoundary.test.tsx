import { act, render, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppErrorBoundary } from './AppErrorBoundary';

interface IThrowErrorProps {
  shouldThrow: boolean;
}

class ThrowError extends Component<IThrowErrorProps> {
  public render(): ReactNode {
    if (this.props.shouldThrow) {
      throw new Error('Render failed for test');
    }
    return <p>Child content</p>;
  }
}

describe('AppErrorBoundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a recovery screen when a child render fails', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <AppErrorBoundary>
        <ThrowError shouldThrow />
      </AppErrorBoundary>
    );

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.getByText('Render failed for test')).toBeInTheDocument();
  });

  it.each([
    ['an uncaught browser error', () => new ErrorEvent('error', { message: 'Callback failed' })],
    [
      'an unhandled promise rejection',
      () => Object.assign(new Event('unhandledrejection'), { reason: new Error('Promise failed') }),
    ],
  ])('keeps the screen and its unsaved work after %s', (_name, makeEvent) => {
    render(
      <AppErrorBoundary>
        <textarea aria-label="Answer" defaultValue="half written" />
      </AppErrorBoundary>
    );

    act(() => {
      window.dispatchEvent(makeEvent());
    });

    expect(screen.getByRole('textbox', { name: 'Answer' })).toHaveValue('half written');
  });
});
