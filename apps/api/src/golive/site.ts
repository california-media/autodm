/** Build-time settings for the website bundle; the contact email appears on the legal pages Meta reviews. */
export function siteBuildEnv(args: { api?: string | undefined; contact?: string | undefined }): { VITE_API_URL: string; VITE_CONTACT_EMAIL: string } {
  if (!args.api || !/^https:\/\//.test(args.api)) throw new Error('--api must be the https address of the API, e.g. https://api.yourdomain.com')
  if (!args.contact || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.contact)) {
    throw new Error('--contact must be the email address people can write to about privacy and data deletion')
  }
  return { VITE_API_URL: args.api, VITE_CONTACT_EMAIL: args.contact }
}
