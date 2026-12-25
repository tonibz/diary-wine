/** The owner account: the only one allowed into the hidden developer tools. Server-side only. */
export const OWNER_USER_ID = "776825b4-a6aa-4280-bcc4-09ee5cc82d79";

export function isOwner(userId: string | null | undefined): boolean {
  return userId === OWNER_USER_ID;
}
