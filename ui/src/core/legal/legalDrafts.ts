// Factual drafts awaiting the owner's approval. They are not legal text and must not ship.
export interface ILegalDraftSection {
  heading: string;
  points: readonly string[];
}

export interface ILegalDraft {
  title: string;
  sections: readonly ILegalDraftSection[];
}

export const PRIVACY_DRAFT: ILegalDraft = {
  title: 'Privacy',
  sections: [
    {
      heading: 'What the app stores',
      points: [
        'Your name, email address and avatar from your sign-in account.',
        'Profile, practice and notification settings you save.',
        'Your answers, scores, code submissions and study chat conversations.',
        'PDF files you upload and the text extracted from them.',
        'Subscription, charge and refund records, and a security audit log.',
      ],
    },
    {
      heading: 'Services that receive data',
      points: [
        'Clerk: sign-in and account details.',
        'NVIDIA and Groq: the text sent for AI grading, review, chat and question generation. Some personal details are masked first; names and addresses may not be.',
        'Cloudinary: uploaded PDF files.',
        'Razorpay: payment and subscription details.',
        'Resend: your email address and reminder emails.',
        'Sentry: error reports, when it is configured.',
      ],
    },
    {
      heading: 'Not yet decided',
      points: ['Hosting location, retention periods, contact details and your legal rights.'],
    },
  ],
};

export const TERMS_DRAFT: ILegalDraft = {
  title: 'Terms',
  sections: [
    {
      heading: 'How the service behaves',
      points: [
        'Practice sessions, code reviews and AI usage have daily limits.',
        'Scores and feedback are produced by AI and can be wrong.',
        'Premium is a recurring subscription. After you cancel, it lasts until the end of the paid period.',
      ],
    },
    {
      heading: 'Not yet decided',
      points: ['Refunds, liability, acceptable use, governing law and contact details.'],
    },
  ],
};
