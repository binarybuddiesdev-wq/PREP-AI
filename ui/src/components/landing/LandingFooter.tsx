import { LEGAL_DRAFTS_ENABLED, ROUTES } from '@/core';
import type { ILandingFooterProps } from './LandingFooter.types';

export const LandingFooter = (props: ILandingFooterProps) => {
  const { year } = props;

  return (
    <footer className="landing-footer">
      <span>© {year} PrepAI</span>
      <div aria-label="Company links" className="landing-footer__links">
        {LEGAL_DRAFTS_ENABLED ? (
          <>
            <a href={ROUTES.privacy}>Privacy</a>
            <a href={ROUTES.terms}>Terms</a>
          </>
        ) : (
          <>
            <span>Privacy</span>
            <span>Terms</span>
          </>
        )}
        <span>Twitter</span>
        <span>GitHub</span>
      </div>
    </footer>
  );
};
