import { Component, type ErrorInfo, type ReactNode } from 'react';

import { ConfigurationErrorScreen } from '@/components/layout';

interface IAppErrorBoundaryProps {
  children: ReactNode;
}

interface IAppErrorBoundaryState {
  error: Error | null;
}

// Only render failures replace the app. A stray background error must not discard what the
// user is writing; the failing request or widget reports itself.
export class AppErrorBoundary extends Component<IAppErrorBoundaryProps, IAppErrorBoundaryState> {
  public state: IAppErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): IAppErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Uncaught application render error', error, errorInfo.componentStack);
  }

  public render(): ReactNode {
    const { error } = this.state;
    if (error) {
      return (
        <ConfigurationErrorScreen
          title="Something went wrong"
          description="PrepAI encountered an unexpected error and couldn’t display this screen. Reload the app to try again."
          category="Unexpected error"
          details={error.message}
          actionLabel="Reload PrepAI"
          onAction={() => window.location.reload()}
        />
      );
    }
    return this.props.children;
  }
}
