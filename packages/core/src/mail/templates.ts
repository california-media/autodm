import type { MailMessage } from './types.ts'

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One-action email: a greeting, a sentence, one button, an expiry note and a safety line. */
function actionEmail(opts: {
  to: string
  subject: string
  /** null → generic greeting (used where the name is self-chosen and the address unverified). */
  name: string | null
  intro: string
  action: string
  url: string
  expires: string
  ignore: string
}): MailMessage {
  const text = [
    opts.name ? `Hi ${opts.name},` : 'Hi there,',
    '',
    opts.intro,
    '',
    `${opts.action}: ${opts.url}`,
    '',
    `This link expires in ${opts.expires}. ${opts.ignore}`,
    '',
    '— AutoDM',
  ].join('\n')

  const html = `<!doctype html><html><body style="margin:0;background:#f6f7fb;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#1b2140">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border:1px solid #e3e6ef;border-radius:14px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px">
<p style="margin:0 0 16px;font-size:16px">${opts.name ? `Hi ${escapeHtml(opts.name)},` : 'Hi there,'}</p>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">${escapeHtml(opts.intro)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:#3550f0;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${escapeHtml(opts.action)}</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#5b6283">This link expires in ${escapeHtml(opts.expires)}. ${escapeHtml(opts.ignore)}</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#8a90ab">AutoDM</p>
</td></tr></table></body></html>`

  return { to: opts.to, subject: opts.subject, text, html }
}

/**
 * Sent to an address nobody has proven they own yet, so it must not echo the self-chosen name:
 * otherwise anyone could put their own text in an AutoDM-branded email to any inbox.
 */
export function verifyEmailMessage(opts: { to: string; name: string; url: string }): MailMessage {
  return actionEmail({
    ...opts,
    name: null,
    subject: 'Confirm your email for AutoDM',
    intro: 'Thanks for signing up. Confirm your email address to finish creating your account.',
    action: 'Confirm email',
    expires: '24 hours',
    ignore: "If you didn't sign up for AutoDM, you can ignore this email.",
  })
}

export function resetPasswordMessage(opts: { to: string; name: string; url: string }): MailMessage {
  return actionEmail({
    ...opts,
    subject: 'Reset your AutoDM password',
    intro: 'Someone asked to reset the password for your AutoDM account. Choose a new password with the link below.',
    action: 'Choose a new password',
    expires: '1 hour',
    ignore: "If you didn't ask for this, you can ignore this email; your password stays the same.",
  })
}
