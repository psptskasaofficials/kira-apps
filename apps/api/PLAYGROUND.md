# KIRA Response Playground

Internal response-testing surface for KIRA. Open the frontend with `/?playground=1`.

## Architecture
- Frontend: React page in `apps/web/src/ResponsePlayground.tsx`.
- Backend: `POST /playground/respond` on the KIRA Cloudflare Worker.
- Inference: Cloudflare Workers AI model `@cf/google/gemma-4-26b-a4b-it`.
- No conversation persistence is implemented. Messages remain in browser memory until the page is closed or the tester clears them.

## Required configuration
1. Deploy the Worker only after reviewing the changes and confirming the Cloudflare AI usage/cost settings.
2. Configure the Worker secret `PLAYGROUND_ACCESS_CODE` in Cloudflare. Never commit or paste the value into source control or chat.
3. Set Worker variable `ALLOWED_ORIGIN` to the exact frontend preview origin when possible. If omitted, the Worker allows localhost and the `kira-web-bd2.pages.dev` preview family only.
4. Set frontend build variable `VITE_KIRA_API_URL` to the deployed Worker base URL. See `.env.example`.
5. Enter the access code in the Playground UI. It is held only in component state and sent in a request header.

## Local development
- Start the web app with the repository's normal pnpm workflow.
- Run the Worker with Wrangler from `apps/api`; the AI binding is configured for remote inference.
- The browser preview and Worker must use an allowed origin.
- Do not use real children's identifying or sensitive information in tests.

## Safety and operational limits
- The API validates jenjang, message length, history size, and blocks obvious email/Indonesian mobile-number patterns.
- Responses are limited to 280 generated tokens.
- A shared access secret is required. An in-memory per-IP limit is best-effort only; it is not a durable rate limiter and this prototype is not ready for public traffic.
- CORS is an origin boundary, not authentication. The access secret is the actual test gate.
- Do not use the Playground as a production child-facing feature. Add proper identity/access controls, durable rate limiting, privacy review, abuse monitoring, and human evaluation before any wider release.
- No secrets, production routes, DNS, or Cloudflare account settings are changed by these source commits.

## Cloudflare Preview deployment
- The Worker is tested through Cloudflare Worker Previews, not by changing the Production Worker.
- Push commits to `feat/kira-response-playground` to trigger a Preview build when Preview builds are enabled.
- Preview builds run `npx wrangler preview`; the Production branch remains `main` and uses the separate deploy command.
- Confirm the Preview URL and build logs in the `kira-api` Worker before testing the API.
