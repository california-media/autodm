import { LegalLayout } from '../LegalLayout.tsx'

export const TERMS_META = {
  title: 'Terms of service · AutoDM',
  description: 'The rules for using AutoDM.',
}

export function TermsPage() {
  return (
    <LegalLayout
      title="Terms of service"
      intro="These terms apply when you use AutoDM. By creating an account you agree to them."
    >
      <section>
        <h2>Your account</h2>
        <p>
          Keep your sign-in details safe and tell us if you think someone else has access. You are responsible for what
          happens in your workspace, including what your automations send.
        </p>
      </section>
      <section>
        <h2>Using social platforms</h2>
        <p>
          AutoDM only uses official platform connections. You must follow each platform&apos;s rules, and only connect
          accounts you are allowed to manage. Platforms limit what can be sent and when; AutoDM respects those limits and
          some messages may not be sent as a result.
        </p>
      </section>
      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>No spam, harassment, scams or misleading messages.</li>
          <li>No messages that break the law or a platform&apos;s policies.</li>
          <li>Don&apos;t try to access other customers&apos; data or interfere with the service.</li>
        </ul>
      </section>
      <section>
        <h2>Free trial and plans</h2>
        <p>
          New workspaces get a 14-day free trial with no card required. When the trial ends, automations pause until you
          choose a plan. We never charge you without your agreement.
        </p>
      </section>
      <section>
        <h2>AI-written replies</h2>
        <p>
          AI replies follow your instructions and your business information, but can still be wrong. Review your settings
          and test your automations before turning them on.
        </p>
      </section>
      <section>
        <h2>Ending your use</h2>
        <p>
          You can stop using AutoDM at any time. We may suspend accounts that break these terms. We may update these terms
          and will tell you about important changes.
        </p>
      </section>
    </LegalLayout>
  )
}
