import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PRIVACY_DRAFT, TERMS_DRAFT } from '@/core';
import { LegalDraftPage } from './LegalDraftPage';

describe('LegalDraftPage', () => {
  it.each([PRIVACY_DRAFT, TERMS_DRAFT])('marks the $title text as an unapproved draft', (draft) => {
    render(<LegalDraftPage draft={draft} />);

    expect(screen.getByRole('heading', { level: 1, name: draft.title })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Draft, not approved');
  });
});
