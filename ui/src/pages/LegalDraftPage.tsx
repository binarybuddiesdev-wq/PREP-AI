import type { ILegalDraftPageProps } from './LegalDraftPage.types';

export const LegalDraftPage = (props: ILegalDraftPageProps) => {
  const { title, sections } = props.draft;

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10 text-[var(--text)]">
      <p role="note" className="rounded-md border border-[var(--border2)] p-3 text-sm">
        Draft, not approved. This is a factual description for review, not legal terms.
      </p>
      <h1 className="text-2xl font-semibold text-[var(--text-h)]">{title}</h1>
      {sections.map((section) => (
        <section key={section.heading}>
          <h2 className="text-base font-semibold text-[var(--text-h)]">{section.heading}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {section.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
};
