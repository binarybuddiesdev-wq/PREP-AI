import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TheoryFeedbackDetails } from './TheoryFeedbackDetails';

describe('TheoryFeedbackDetails', () => {
  it('renders only the sections that have items', () => {
    render(
      <TheoryFeedbackDetails
        details={{ strengths: ['Clear definition'], gaps: [], missingConcepts: ['event loop'] }}
      />
    );

    expect(screen.getByRole('region', { name: 'What you got right' })).toHaveTextContent(
      'Clear definition'
    );
    expect(screen.getByRole('region', { name: 'Concepts to review' })).toHaveTextContent(
      'event loop'
    );
    expect(screen.queryByRole('region', { name: 'What to improve' })).not.toBeInTheDocument();
  });

  it.each([[null], [undefined], [{ strengths: [], gaps: [], missingConcepts: [] }]])(
    'renders nothing for %j',
    (details) => {
      const { container } = render(<TheoryFeedbackDetails details={details} />);

      expect(container).toBeEmptyDOMElement();
    }
  );
});
