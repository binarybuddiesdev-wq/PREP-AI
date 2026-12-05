import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CodingLanguageSelect } from './CodingLanguageSelect';

describe('CodingLanguageSelect', () => {
  it('lists every supported language and shows the selected one', () => {
    render(<CodingLanguageSelect language="python" onLanguageChange={vi.fn()} />);

    const select = screen.getByRole('combobox', { name: 'Programming language' });
    expect(select).toHaveValue('python');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'JavaScript',
      'TypeScript',
      'Python',
    ]);
  });

  it('reports the language the user picks', async () => {
    const onLanguageChange = vi.fn();
    render(<CodingLanguageSelect language="javascript" onLanguageChange={onLanguageChange} />);

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Programming language' }),
      'typescript'
    );

    expect(onLanguageChange).toHaveBeenCalledWith('typescript');
  });
});
