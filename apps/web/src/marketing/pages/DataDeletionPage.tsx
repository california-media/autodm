import { CONTACT_EMAIL, LegalLayout } from '../LegalLayout.tsx'

export const DATA_DELETION_META = {
  title: 'Delete your data · AutoDM',
  description: 'How to remove AutoDM from your Instagram account and delete your data.',
}

export function DataDeletionPage() {
  return (
    <LegalLayout
      title="Delete your data"
      intro="You can remove AutoDM's access to your Instagram account and have your data deleted at any time."
    >
      <section>
        <h2>If you use AutoDM</h2>
        <ul>
          <li>Open AutoDM, go to Connected accounts and choose Disconnect. The account&apos;s access key is deleted right away.</li>
          <li>To delete everything, including comments and messages AutoDM processed, write to us from your account email.</li>
        </ul>
      </section>
      <section>
        <h2>If someone else&apos;s AutoDM messaged you, or you connected Instagram</h2>
        <ul>
          <li>
            If you connected your Instagram to AutoDM: in Meta Business settings, open Integrations, then Connected apps, and
            remove the app you connected (it may show under the name VOYCELL). You can also remove it on Instagram under
            Settings, then Apps and websites, if it&apos;s listed there.
          </li>
          <li>
            When Meta tells us, we disconnect the account and delete its data, and Meta shows you a confirmation code you can
            check with us.
          </li>
          <li>
            You can also email <a className="font-medium text-primary hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{' '}
            with your Instagram username.
          </li>
        </ul>
      </section>
    </LegalLayout>
  )
}
