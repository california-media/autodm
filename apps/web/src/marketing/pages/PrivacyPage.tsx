import { CONTACT_EMAIL, LegalLayout } from '../LegalLayout.tsx'

export const PRIVACY_META = {
  title: 'Privacy policy · AutoDM',
  description: 'What AutoDM collects, why, how long we keep it, and how to delete it.',
}

export function PrivacyPage() {
  return (
    <LegalLayout
      title="Privacy policy"
      intro="AutoDM helps businesses reply to comments and messages on their social accounts. This page explains what information we handle to do that, and the choices you have."
    >
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>Your account details: name, email address and a securely hashed password.</li>
          <li>Your workspace: its name, time zone and the people you invite.</li>
          <li>
            Connected social accounts: the profile name, username and picture, and the access keys the platform gives us.
            Access keys are stored encrypted.
          </li>
          <li>
            Comments and messages on your connected accounts that your automations process, and basic details of the people
            who send them (their public username and the platform&apos;s ID for them).
          </li>
          <li>Records of actions taken in your workspace (an activity log) and technical logs for security and troubleshooting.</li>
        </ul>
      </section>
      <section>
        <h2>How we use it</h2>
        <p>
          Only to run AutoDM for you: replying to comments and messages as you set up, showing your conversations and
          results, keeping your account secure, and contacting you about your account. We do not sell personal data and we
          do not use it for advertising.
        </p>
      </section>
      <section>
        <h2>Who we share it with</h2>
        <p>
          The social platforms you connect (to send the replies you configure), and the service providers we rely on to run
          AutoDM: hosting, database, email delivery and, when you use AI features, an AI provider that writes replies from
          your instructions. They may only use the data to provide their service to us.
        </p>
      </section>
      <section>
        <h2>How long we keep it</h2>
        <p>
          Comments and messages are kept for 12 months by default. Disconnecting a social account deletes its access key
          right away. When you delete your workspace, we delete its data after a 30-day grace period.
        </p>
      </section>
      <section>
        <h2>Your choices and rights</h2>
        <p>
          You can disconnect accounts at any time, and ask us for a copy of your data or for its deletion. See{' '}
          <a className="font-medium text-primary hover:underline" href="/data-deletion">how to delete your data</a>, or write
          to <a className="font-medium text-primary hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </LegalLayout>
  )
}
