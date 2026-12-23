import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ICodingExecution, ICodingProblem } from '@/core';
import { CodingOutputPanel } from './CodingOutputPanel';

const runningSince = (minutesAgo: number) =>
  ({
    id: 'execution_1',
    status: 'running',
    operation: 'run',
    createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  }) as ICodingExecution;

const renderPanel = (execution: ICodingExecution, onRun = vi.fn()) =>
  render(
    <CodingOutputPanel
      problem={
        { id: 'p1', examples: [], codeJs: '', codeTs: '', codePy: '' } as unknown as ICodingProblem
      }
      outputTab="output"
      execution={execution}
      isActionPending={false}
      actionError={null}
      executionReadError={null}
      onOutputTabChange={vi.fn()}
      onRun={onRun}
      onSubmit={vi.fn()}
      onRetry={vi.fn()}
      onRetryExecutionRead={vi.fn()}
    />
  );

describe('CodingOutputPanel with a run that never finishes', () => {
  it('should offer to run again once it is long overdue', async () => {
    const onRun = vi.fn();
    renderPanel(runningSince(5), onRun);

    await userEvent.click(await screen.findByRole('button', { name: 'Run again' }));

    expect(onRun).toHaveBeenCalledOnce();
  });

  it('should just wait for a run that has only started', () => {
    renderPanel(runningSince(0));

    expect(screen.getByRole('status')).toHaveTextContent('Your code is running');
    expect(screen.queryByRole('button', { name: 'Run again' })).not.toBeInTheDocument();
  });
});
