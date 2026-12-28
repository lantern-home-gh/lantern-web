// guide-provider.ts: which provider's steps the Subscribe form shows beside its link field.

import { feedProviderOf, type FeedProvider } from "@app/shared";

/**
 * The provider whose steps show. A link in the field decides it: Apple, Google, or Proton when its host is theirs, and
 * Another calendar for any other link, which a school's or a published Outlook calendar is. Only an empty field leaves
 * it to the person's pick, so they can read a provider's steps before they have a link.
 *
 * @param link - The link field, as typed.
 * @param picked - The provider last picked under Where is the calendar?.
 * @returns The provider to show, and whether the link chose it (the picker is then locked).
 */
export function guideProvider(
  link: string,
  picked: FeedProvider,
): { provider: FeedProvider; fromLink: boolean } {
  if (link.trim() === "") return { provider: picked, fromLink: false };
  return { provider: feedProviderOf(link), fromLink: true };
}
