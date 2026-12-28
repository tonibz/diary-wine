<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the hidden evaluation harness owner-scoped and isolated from production writes and cache; only explicit Run actions may invoke models.
- The hidden photo manifest export must authorize the authenticated owner before loading the privileged client; signed photo URLs must never be logged.
- Label similarity is shadow-only: score after decision insertion in a detached task, run ORB in a terminable Worker, and never feed results into duplicate decisions or production UI.
- Evaluation calls use native streaming Messages through Lovable AI Gateway, while existing production recognition transport and parsing stay unchanged to preserve user behavior.
- "/" is the public, server-rendered landing and never redirects to /auth; whether it is shown is decided by one `<html>` attribute set by the inline script from `src/lib/landing-gate.ts`, so server and client markup stay identical and auth callbacks are never routed early.
- Every paid model call is metered: server functions call `consumeAiQuota` (`src/lib/ai-quota.server.ts`) with the verified `userId` from `requireSupabaseAuth` (never from request input) immediately before the model request and after any cache lookup, and make no call if the check fails; it runs `consume_ai_quota(_user_id, _kind)` with the service-role client, because that function is executable only by service_role so browsers cannot spend the cap; the limits live only in that database function.
- The owner id lives only in `src/lib/owner.server.ts`; owner-only server functions (evaluation, photo export) check it at the very top of the handler, before any database read or model call.
- Wine-list pages are uploaded and read in parallel through `runPool`; line order comes from `pagePosition(pageNumber, index)`, never from completion order.
- Bulk import saves through `saveBatch` (`src/lib/bulk-save.ts`, database and storage passed in): the row id is `entries.id` and `newWineId` is `wines.id`, so a retry or reload finds earlier writes instead of repeating them; a row leaves the per-user stored batch only once its entry is confirmed.
- The diary, search and wine page share one read, `useDiary` (`src/lib/diary-entries.ts`); the wine page turn in `src/components/diary/WineBook.tsx` paints the DOM directly while turning, and the open page is always the address.
- My taste is worked out in the browser from the diary's ratings (`src/lib/taste-from-ratings.ts`), one vote per wine and year; `taste_profiles` is still written for the MCP tools but no screen reads it.
