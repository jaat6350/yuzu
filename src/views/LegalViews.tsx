import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface LegalPageProps {
  standalone?: boolean;
  onBack?: () => void;
  onSwitchDoc?: (doc: 'privacy' | 'terms') => void;
}

const EFFECTIVE_DATE = 'December 10, 2026';

const LegalShell: React.FC<{
  title: string;
  subtitle: string;
  activeDoc: 'privacy' | 'terms';
  standalone?: boolean;
  onBack?: () => void;
  onSwitchDoc?: (doc: 'privacy' | 'terms') => void;
  children: React.ReactNode;
}> = ({ title, subtitle, activeDoc, standalone, onBack, onSwitchDoc, children }) => {
  const inner = (
    <article className="max-w-3xl mx-auto">
      <div className="pb-6 border-b border-[var(--mt-border)]">
        {standalone && onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mt-muted)] hover:text-[var(--mt-text)] mb-6 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to sign in</span>
          </button>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl tracking-tight text-[var(--mt-text)]">
              {title}
            </h1>
            <p className="mt-2 text-sm text-[var(--mt-muted)] leading-relaxed">{subtitle}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--mt-muted)]">
          <span className="font-mono-tabular">Effective date: {EFFECTIVE_DATE}</span>
          {onSwitchDoc && (
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => onSwitchDoc('privacy')}
                className={`transition-colors ${
                  activeDoc === 'privacy'
                    ? 'text-[var(--mt-text)] font-medium underline underline-offset-4'
                    : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                }`}
              >
                Privacy Policy
              </button>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={() => onSwitchDoc('terms')}
                className={`transition-colors ${
                  activeDoc === 'terms'
                    ? 'text-[var(--mt-text)] font-medium underline underline-offset-4'
                    : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
                }`}
              >
                Terms &amp; Conditions
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 space-y-8 text-sm leading-relaxed text-[var(--mt-text)]/90">
        {children}
      </div>

      <footer className="mt-12 pt-6 border-t border-[var(--mt-border)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--mt-muted)]">
        <span>Yuzu</span>
        <span>Yuzu Analytics Workspace</span>
      </footer>
    </article>
  );

  if (standalone) {
    return (
      <div className="min-h-screen bg-[var(--mt-bg)] text-[var(--mt-text)]">
        <header className="h-14 border-b border-[var(--mt-border)] bg-[var(--mt-sidebar)] px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-md bg-white border border-[var(--mt-border)] flex items-center justify-center overflow-hidden p-0.5">
              <img
                src="/assets/aistudio/image_54fc0f17.png"
                alt="Yuzu"
                className="w-full h-full object-contain"
              />
            </span>
            <span className="font-display font-semibold text-sm tracking-tight text-[var(--mt-text)]">
              Yuzu
            </span>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1.5 rounded-md border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
            >
              Sign in
            </button>
          )}
        </header>
        <main className="px-6 py-10 sm:py-14">{inner}</main>
      </div>
    );
  }

  return <div className="py-2">{inner}</div>;
};

export const PrivacyPolicyView: React.FC<LegalPageProps> = ({
  standalone,
  onBack,
  onSwitchDoc,
}) => {
  return (
    <LegalShell
      title="Privacy Policy"
      subtitle="How Yuzu collects, stores, and handles workspace account and analytics data."
      activeDoc="privacy"
      standalone={standalone}
      onBack={onBack}
      onSwitchDoc={onSwitchDoc}
    >
      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          1. Scope of This Policy
        </h2>
        <p className="text-[var(--mt-muted)]">
          This Privacy Policy explains what information is processed when authorized team members
          access and use Yuzu. Access to Yuzu is restricted to provisioned accounts and internal
          research personnel.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          2. Information We Collect
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[var(--mt-muted)]">
          <li>
            <strong className="text-[var(--mt-text)] font-medium">Account credentials and profile details:</strong>{' '}
            Usernames, display names, assigned workspace roles, account status, and timestamps of
            recent sign-ins created by workspace administrators.
          </li>
          <li>
            <strong className="text-[var(--mt-text)] font-medium">Workspace research records:</strong>{' '}
            Watchlists, collections, saved screener filter queries, comparison sets, tracking alert
            rules, and private gameplay research notes authored inside the application.
          </li>
          <li>
            <strong className="text-[var(--mt-text)] font-medium">Operational audit logs:</strong>{' '}
            Basic activity records such as sign-ins and member account management actions visible to
            workspace administrators for access governance.
          </li>
        </ul>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          3. Public Roblox Experience Data
        </h2>
        <p className="text-[var(--mt-muted)]">
          Yuzu queries publicly available Roblox game metadata, concurrent player counts,
          visits, favorites, and vote statistics through public Roblox API endpoints. Yuzu does
          not collect private personal data of individual Roblox players.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          4. Browser Storage and Preferences
        </h2>
        <p className="text-[var(--mt-muted)]">
          Yuzu uses browser local storage to maintain your active workspace session, theme
          preferences, watchlists, collections, notes, and screener settings across page reloads. We
          do not run third-party advertising trackers or sell user information.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          5. Data Retention and Access Controls
        </h2>
        <p className="text-[var(--mt-muted)]">
          Workspace data is retained for as long as an account remains active or as needed for
          historical market tracking. Workspace administrators can suspend or remove team member
          accounts at any time. Signing out clears local session credentials from your browser.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          6. Contact
        </h2>
        <p className="text-[var(--mt-muted)]">
          For data deletion requests, credential updates, or privacy questions regarding Yuzu,
          contact your Yuzu workspace administrator directly.
        </p>
      </section>
    </LegalShell>
  );
};

export const TermsAndConditionsView: React.FC<LegalPageProps> = ({
  standalone,
  onBack,
  onSwitchDoc,
}) => {
  return (
    <LegalShell
      title="Terms and Conditions"
      subtitle="Rules governing authorized access, data usage, and acceptable conduct within Yuzu."
      activeDoc="terms"
      standalone={standalone}
      onBack={onBack}
      onSwitchDoc={onSwitchDoc}
    >
      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          1. Acceptance of Terms
        </h2>
        <p className="text-[var(--mt-muted)]">
          By signing in to or using Yuzu, you agree to comply with these Terms and Conditions
          and any internal workspace policies set by Yuzu. If you do not agree to
          these terms, do not access the application.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          2. Authorized Access and Account Security
        </h2>
        <p className="text-[var(--mt-muted)]">
          Accounts are provisioned on an invite-only basis by workspace administrators. You are
          responsible for keeping your credentials confidential and must not share login details
          with unauthorized third parties. Administrators reserve the right to suspend or revoke
          access without prior notice if misuse is detected.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          3. Permitted Use
        </h2>
        <p className="text-[var(--mt-muted)]">
          Yuzu is provided for legitimate game market research, concurrency tracking, and
          internal analysis. You agree not to attempt unauthorized access to administrative routes,
          disrupt platform availability, scrape data beyond normal interface workflows, or reverse
          engineer restricted endpoints.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          4. Third-Party Data and Accuracy
        </h2>
        <p className="text-[var(--mt-muted)]">
          Experience metrics, concurrent player counts, thumbnails, and metadata are sourced from
          public Roblox endpoints and recorded snapshots. Metrics may experience delays, upstream
          rate limits, or temporary unavailability. Yuzu provides all analytics on an
          as-is basis without warranty of completeness or uninterrupted accuracy.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          5. Platform Independence
        </h2>
        <p className="text-[var(--mt-muted)]">
          Yuzu is an independent analytics tool. It is not
          affiliated with, endorsed by, or sponsored by Roblox Corporation. All third-party game
          titles, icons, and trademarks belong to their respective owners.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          6. Limitation of Liability
        </h2>
        <p className="text-[var(--mt-muted)]">
          To the maximum extent permitted by applicable law, Yuzu is not liable for
          any indirect, incidental, or consequential damages resulting from business decisions,
          service interruptions, or data discrepancies encountered while using Yuzu.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          7. Updates to These Terms
        </h2>
        <p className="text-[var(--mt-muted)]">
          Yuzu may revise these Terms and Conditions as the platform evolves. The
          effective date at the top of this page reflects the latest revision. Continued use of the
          workspace after updates constitutes acceptance of the revised terms.
        </p>
      </section>
    </LegalShell>
  );
};
