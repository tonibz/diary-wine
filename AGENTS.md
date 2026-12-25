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
