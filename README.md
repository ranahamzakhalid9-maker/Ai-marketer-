# AI Marketing Manager

Autonomous AI marketing department for Instagram Reels. **Status: Phases 1–9 implemented.** Every screen reads real data and shows honest empty states or exact errors when something is not configured. Nothing is simulated: no fake Instagram connection, no pretend video.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · Framer Motion · Firebase Auth + Firestore, Supabase Storage (free) · Inngest (durable background jobs, retries, idempotency).

## Architecture
- **Tenant isolation:** all user data lives under `workspaces/{workspaceId}/...`. Firestore rules (`firestore.rules`) allow a user to *read* only their own tree and deny *all* client writes. Every write goes through server routes using the Admin SDK, so the browser cannot forge audit logs, connection state or publishing records.
- **Secrets:** Instagram tokens are stored in `instagramConnections/{workspaceId}` (client access fully denied), encrypted with AES-256-GCM, bound to the workspace id as AAD (`src/lib/crypto.ts`). The UI reads a separate token-free summary document.
- **Auth:** Firebase sign-in in the browser, exchanged for an httpOnly session cookie (`/api/auth/session`, fresh sign-in required, revocation checked on every request). State-changing routes check `Origin` (CSRF).
- **Audit log:** append-only `auditLogs` per workspace (sign-in, connect, refresh, disconnect, deauthorise).
- **Config honesty:** Settings shows exactly which server variables are missing (names only, never values).

## Instagram connection (Phase 2)
Uses **Instagram API with Instagram Login** (Business/Creator accounts, no Facebook Page required).

| Step | Implementation |
|---|---|
| Authorise | `/api/instagram/connect` creates a single-use `oauthStates` doc + httpOnly cookie, redirects to `instagram.com/oauth/authorize` |
| Callback | `/api/instagram/callback` verifies cookie + stored state + user, exchanges code, upgrades to a 60-day token, fetches the profile |
| Eligibility | Personal accounts and missing permissions are reported with the exact reason; nothing is stored for ineligible accounts |
| Refresh | Inngest cron (daily) refreshes tokens expiring within 14 days; `needs_reauth` is set when Meta reports an expired/revoked token (code 190) |
| Disconnect | Deletes the encrypted token and resets the summary. Meta has no revoke endpoint for these tokens; users can also remove the app in Instagram settings |
| Meta callbacks | `/api/instagram/deauthorize` and `/api/instagram/data-deletion` verify Meta's `signed_request` HMAC |

Requested scopes: `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_insights`, `instagram_business_manage_comments` (optional).

## Setup
1. `cp .env.example .env.local` and fill it in (below), then `npm install`.
2. **Firebase:** create a project, enable Email/Password and Google sign-in, create Firestore (Storage is not needed: files use Supabase, see Deployment). Project settings → Service accounts → generate key → copy `project_id`, `client_email`, `private_key` into `FIREBASE_*`. Add the web app config to `NEXT_PUBLIC_FIREBASE_*`. Deploy rules: `firebase deploy --only firestore:rules,firestore:indexes`.
3. **Encryption key:** `openssl rand -base64 32` → `TOKEN_ENCRYPTION_KEY`. Losing it makes stored tokens unreadable (users must reconnect), so back it up.
4. **Meta:** developers.facebook.com → create an app → add *Instagram API with Instagram Login*. Copy the **Instagram app** ID/secret (not the Facebook app ID) into `INSTAGRAM_APP_ID/SECRET`. Register these URLs:
   - OAuth redirect: `{APP_URL}/api/instagram/callback`
   - Deauthorize callback: `{APP_URL}/api/instagram/deauthorize`
   - Data deletion callback: `{APP_URL}/api/instagram/data-deletion`
   
   Meta requires HTTPS for these, so use a tunnel (e.g. ngrok) as `APP_URL` for local testing.
5. **Inngest:** local: `npx inngest-cli@latest dev` (auto-discovers `/api/inngest`). Production: set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`.
6. `npm run dev`, open the app, sign up, go to **Settings → Connect Instagram**.

### Meta App Review
While the app is in **Development mode**, only accounts added as Instagram Testers/app roles can connect. That is enough to build and test everything. To serve other users you need **Advanced Access** via App Review for `instagram_business_content_publish` and `instagram_business_manage_insights`, plus business verification, a privacy policy URL and a screencast of the flow. Publishing Reels also needs the account to be Professional and the video to meet Meta's format rules (validated in Phase 6).

## What the system does

| Area | How it works |
|---|---|
| **Onboarding** (`/onboarding`) | Claude interviews the owner and fills the Business Knowledge Base. It asks which contact details may appear publicly; unanswered means none. Content generation stays locked until the profile is complete (12 deterministic checks). |
| **Knowledge Base** (`/knowledge`) | Owner can edit every field and upload logo, product photos and approved media (direct-to-Storage uploads, server-validated). |
| **Research and Strategy** (`/brain`) | Research agent uses Claude web search plus Instagram Business Discovery (public data only, best effort) and cites sources. Strategy agent produces pillars, formats, cadence and KPIs from that research. Never invents prices, offers or testimonials. |
| **Content Studio** (`/studio`) | Idea → script → storyboard → video clips (fal.ai) → voiceover (ElevenLabs) → ffmpeg assembly (1080x1920, captions, brand overlay, end card with *authorised* contact only, optional licensed music you confirm) → cover → caption and hashtags. Deterministic compliance checks plus an AI quality review gate publishing. |
| **Calendar** (`/calendar`) | Timezone-aware slots from your preferred days and times with a per-day cap. Reschedule, approve, reject. |
| **Publishing** | Official Instagram Content Publishing API: container → status polling → publish. Container and media ids are persisted so a crash never double-posts. Quota is checked first. |
| **Analytics** (`/analytics`) | Insight snapshots at 1h, 24h, 72h, 7d, 14d; performance database; Learning agent that refuses to draw conclusions below 3 measured Reels. |
| **Automation Center** (`/automation`) | Approval mode, auto-publish, daily cap, spend limit, emergency pause, task history, AI run log, provider status. |

Automation defaults are conservative: nothing is generated or published automatically, approval is required, monthly spend limit is $25. Only read-only analytics is on by default.

### Safety guarantees (enforced in code, covered by tests where noted)
- Secrets are server-only; provider keys are never stored in the database or sent to the browser.
- Unauthorised phone, email or address in a script/caption is blocked (compliance tests). Unverified prices and discounts are blocked.
- Publishing requires a connected account, a valid video file (`validateReelFile`) and, unless you turned approval off, your approval.
- Autonomous jobs stop when paused or when the monthly budget is reached. Manual actions still work when paused.
- Failure notifications go to a webhook you provide; the URL is restricted to public https hosts (SSRF test).
- Every job is idempotent (deterministic job keys) and logged; AI calls are logged with estimated cost.

## Providers

| Provider | Variables | Without it |
|---|---|---|
| Claude | `ANTHROPIC_API_KEY` (`AI_MODEL`, `AI_WEB_SEARCH_TOOL` optional) | No agent runs; the UI says so |
| Video (fal.ai) | `FAL_KEY`, `FAL_VIDEO_MODEL_T2V`, `FAL_VIDEO_MODEL_I2V` | Scripts are written but no video is produced; the Reel stays in `needs_review` with the exact error |
| Voice (ElevenLabs) | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Captions-only Reels |

Video models change often. Take the endpoint ids from your fal.ai dashboard; if a model needs extra inputs put JSON in `FAL_VIDEO_EXTRA_INPUT`. Cost figures are **estimates** from the `*_PRICE_*` variables, not your provider invoice.

## Deployment
Video assembly runs ffmpeg for up to a few minutes, so host this on a long-running Node server (Cloud Run, Fly.io, Railway, Render, a VM), not short-timeout serverless functions.
```
docker build -t ai-marketing-manager \
  --build-arg NEXT_PUBLIC_FIREBASE_API_KEY=... --build-arg NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=... \
  --build-arg NEXT_PUBLIC_FIREBASE_PROJECT_ID=... --build-arg NEXT_PUBLIC_FIREBASE_APP_ID=... .
docker run -p 8080:8080 --env-file .env.production ai-marketing-manager
```
Then sync the app in the Inngest dashboard to `{APP_URL}/api/inngest`.

**File storage (free): Supabase.** Firebase Storage now needs a paid Blaze plan, so files live in Supabase Storage. Create a free project at supabase.com, then Storage -> New bucket named `reels` (keep it **private**). Put Project URL and the `service_role` key (Project Settings -> API, server only, never in the browser) into `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Free plan limit: 50 MB per file, 1 GB total.

**Firestore indexes:** `firebase deploy --only firestore:indexes` (includes the collection-group flags the schedulers query).

## Known limitations
- Burned-in captions use libass without harfbuzz: English and Roman Urdu render well; Urdu/Arabic script shaping is limited.
- Meta Development mode is tester-only until App Review (see above). Business Discovery availability depends on the account and permissions; when unavailable the research agent says so and relies on web search.
- Instagram Graph version defaults to v23.0 (`INSTAGRAM_GRAPH_VERSION`); check Meta's changelog before launch.
- AI output quality cannot be guaranteed. The quality gate and compliance checks reduce risk, and approval mode exists for that reason. Review before turning on full autonomy.
- The live Meta OAuth round trip, Firebase login, Claude, fal.ai, ElevenLabs and real publishing could not be tested here (they need your credentials). Everything else is covered by build, typecheck and tests below.

## Scripts
`npm run dev` · `npm run build` · `npm run typecheck` · `npm test`

## Verified in this build
- `tsc --noEmit` clean, `next build` passes, 42 unit tests pass: encryption and tenant binding, signed_request verification, compliance rules, reel file spec, **real ffmpeg assembly** (output validated and visually inspected), performance maths, scheduler (timezones, DST, caps), profile merge and contact authorisation, webhook SSRF checks.
- Smoke test: protected routes redirect to login, mutating routes reject unauthenticated and cross-origin requests, missing config yields explicit errors.

## Android APK
The APK is a thin Capacitor shell that opens your **deployed** web app (the server, ffmpeg and secrets stay on your host). Deploy the app first, then on GitHub: **Actions → Build Android APK → Run workflow**, enter your https `APP_URL`, and download `app-debug.apk` from the run's artifacts. It is a debug-signed APK for installing on your own phone; a Play Store release needs a signing key. Email/password sign-in is the safest inside the app; Google sign-in popups can be blocked by WebViews.
