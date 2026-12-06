import type { ITheoryFeedbackDetailsProps } from './TheoryFeedbackDetails.types';

const SECTIONS = [
  { key: 'strengths', title: 'What you got right' },
  { key: 'gaps', title: 'What to improve' },
  { key: 'missingConcepts', title: 'Concepts to review' },
] as const;

export const TheoryFeedbackDetails = (props: ITheoryFeedbackDetailsProps) => {
  const { details } = props;
  if (!details) return null;
  const visibleSections = SECTIONS.filter(({ key }) => details[key]?.length > 0);
  if (visibleSections.length === 0) return null;

  return (
    <div className="mb-6 space-y-4">
      {visibleSections.map(({ key, title }) => (
        <section key={key} aria-label={title}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-h)]">
            {title}
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-[0.85rem] leading-6 text-[var(--dim)]">
            {details[key].map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
