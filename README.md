# StreamX

StreamX is a video platform where creators upload videos, viewers watch public or subscriber-only content, and administrators review uploads and handle reports. The SvelteKit website and the planned React Native app for Android and iOS will use the same Express API and PostgreSQL database.

## Application layout

| Component | Responsibility |
| --- | --- |
| `apps/web` | SvelteKit viewer pages, creator workspace and moderation screens |
| `apps/api` | Express and TypeScript API for accounts, catalog, uploads and playback authorization |
| `apps/api/src/worker.ts` | Separate FFmpeg worker for private HLS playlists and segments |
| PostgreSQL | Prisma-managed accounts, video metadata, moderation decisions, jobs and subscription entitlements |
| Private media storage | Original uploads and processed renditions, referenced by opaque storage keys |

## Planned upload-to-publication workflow

1. The API authenticates the creator, checks upload limits and records the video and its private storage key.
2. A worker takes a queued job, validates the media and generates renditions. It records processing failures so creators can see the outcome.
3. Publication requires both successful processing and moderation approval. Creators must hold distribution rights and obtain the necessary consent. Moderators can review reports and remove content.
4. For each playback request, the API checks publication status and, for premium videos, an active entitlement. Access controls cover both playlists and media segments.
5. Verified payment events update entitlements. Duplicate events must be safe to process.

## 42-day development roadmap

The first 14 days cover the website and backend. Mobile development starts on day 15. The milestones below describe planned work. The mobile app is not yet available.

| Days | Phase | Target outcome |
| --- | --- | --- |
| 1–14 | Website and backend | Upload, moderate and watch videos on the web |
| 15–28 | Android and iOS | Build a React Native app with Expo in `apps/mobile` |
| 29–35 | Cross-platform integration | Keep access, viewing progress and creator metrics consistent across clients |
| 36–42 | Testing and optimization | Verify critical journeys and prepare release builds |

### Phase 1 — Website and backend

| Day | Scope |
| --- | --- |
| 1 | Architecture and repository setup |
| 2 | Backend, Prisma schema and PostgreSQL setup |
| 3 | Registration and login |
| 4 | Viewer, creator and administrator permissions |
| 5 | Uploads and private media storage |
| 6 | Processing and HLS playback |
| 7 | Responsive homepage |
| 8 | Player, search and categories |
| 9 | Creator dashboard and analytics |
| 10 | Subscriptions and premium access |
| 11 | Administration and moderation |
| 12 | Live streaming |
| 13 | Security, performance and bug fixes |
| 14 | End-to-end testing and documentation |

### Phase 2 — Mobile app

| Day | Scope |
| --- | --- |
| 15 | Set up Expo and TypeScript and launch on Android and iOS |
| 16 | Build navigation, shared UI components and accessible screen layouts |
| 17 | Connect registration and login to the existing API |
| 18 | Restore sessions and handle expiry and logout |
| 19 | Display the approved video catalog and posters |
| 20 | Add search, category filters and empty states |
| 21 | Play HLS video with seek and fullscreen controls |
| 22 | Handle protected playback and subscription prompts |
| 23 | Display membership status and test sandbox access |
| 24 | Add watch history and resume controls |
| 25 | Let creators select and upload videos with progress feedback |
| 26 | Show processing status and private previews |
| 27 | Display creator analytics and estimated earnings |
| 28 | Test live playback and produce Android and iOS preview builds |

### Phase 3 — Cross-platform integration

Both clients use the API as the source of truth. Each device has its own session for the same account. The server checks permissions on every protected request. Neither client connects directly to PostgreSQL or decides who can access private media.

| Day | Verification goal |
| --- | --- |
| 29 | Sign in on both platforms and verify role changes take effect on both |
| 30 | Upload on mobile, review on the web and verify publication and removal on both |
| 31 | Activate and cancel a sandbox membership and verify playlist and segment access across devices |
| 32 | Pause on one device and resume on another without stale progress overwriting newer activity |
| 33 | Retry watch events without double-counting views or eligible subscriber watch time |
| 34 | Compare per-video earnings estimates on both clients using the same server totals |
| 35 | Run a complete creator, moderator and viewer journey across web, Android and iOS |

Creator estimates use eligible subscriber watch time per video. Views are reported separately. Sandbox memberships do not collect money or pay creators.

### Phase 4 — Testing and optimization

| Day | Scope |
| --- | --- |
| 36 | Run API, database migration and web regression tests |
| 37 | Test Android and iOS on different screen sizes and check accessibility |
| 38 | Verify session expiry, role enforcement and private media protection |
| 39 | Test interrupted uploads, network recovery and playback buffering |
| 40 | Measure and improve startup time, playback latency and API response times |
| 41 | Fix release blockers and repeat cross-platform tests on release builds |
| 42 | Document setup, deployment, rollback steps and remaining release limitations |

## Run the API locally

Use Node.js 24 and a running PostgreSQL database. From `apps/api`, copy `.env.example` to `.env` and set `DATABASE_URL` to your database connection string. The database user needs permission to create tables.

```sh
npm ci
npm run db:deploy
npm run build
npm start
```

The server defaults to port 3000. `GET /health` checks that the process is responding. `GET /ready` runs a database query and returns HTTP 503 when PostgreSQL is unavailable. Run `npm test` from `apps/api` to compile the service and exercise both endpoints.

## Serve the website and API together

Build both apps, apply the database migrations and start one server from the repository root. Configure `apps/api/.env` as above. The site uses production cookies and disables test checkout. Use HTTPS for a public deployment, set `ORIGIN` to the public site URL and forward the entire site to the API port.

```sh
npm --prefix apps/web ci
npm --prefix apps/web run build
npm --prefix apps/api ci
npm --prefix apps/api run db:deploy
npm --prefix apps/api run build
npm --prefix apps/api run start:site
```

The combined server handles `/auth`, `/health` and `/ready` directly and serves SvelteKit on the same origin. Keep both build directories available. Run `npm --prefix apps/api run worker` in another terminal to process uploads. Check that `/auth/catalog` returns JSON and `/` returns HTML on the same port.

## Browser requests and sessions

Use the same origin for the website and API. When HTTPS terminates at a proxy, set `ORIGIN` on the API to the exact public origin, for example `https://stream.example.com`. Include a non-default port if applicable. Omit paths, credentials, queries and fragments. For local HTTP development leave it unset. The API then uses its request protocol and Host header.

- Browser writes under `/auth` must match the site origin when the browser supplies Origin or Fetch Metadata headers. This includes JSON, MP4 uploads and live video chunks. Clients without those headers still need the appropriate session and role.
- The API and combined site block framing and restrict camera and microphone use to the current origin. Authenticated responses use `Cache-Control: no-store`.
- Signing in or out refreshes other open StreamX tabs in the same browser using a storage event. The notification carries no account data. Restored pages reload session-dependent state. The server checks session expiry and the current role on each protected request.

## Account API

Send JSON for account requests. After registration, sign in and keep the session cookie for later requests.

| Method | Path | Request | Success |
| --- | --- | --- | --- |
| POST | `/auth/register` | `email`, `displayName`, `password` (12–128 characters) | 201 with the user profile |
| POST | `/auth/login` | `email`, `password` | 200 with the profile and an HTTP-only session cookie |
| GET | `/auth/me` | Session cookie | 200 with the current user profile |
| POST | `/auth/logout` | Session cookie and an empty JSON object | 204 after revoking the session |

Sessions expire after seven days. Serve production traffic over HTTPS and set `NODE_ENV=production` for secure cookies. Registration and login share a limit of 30 attempts per IP per 15 minutes per API process.

To run the authentication integration tests, migrate a dedicated PostgreSQL test database using `DATABASE_URL` and `npm run db:deploy`. Set `TEST_DATABASE_URL` to that database before running `npm test`.

## Account roles

New and existing accounts start as viewers. Registration ignores client-supplied roles. The API reads the current role from the database on each protected request.

| Route | Allowed roles | Behavior |
| --- | --- | --- |
| `GET /auth/me` | All signed-in users | Returns the profile and current role |
| `GET /auth/studio/videos` | UPLOADER, ADMIN | Lists the signed-in creator's own videos |
| `POST /auth/admin/users/:id/role` | ADMIN | Send JSON with `role` set to `VIEWER` or `UPLOADER` to change a non-admin account |

To bootstrap an administrator, register the intended account, verify its identity, then use a trusted database connection to set that specific user's role to `ADMIN` by UUID. Administrative grants are managed directly by the database operator.

## Administration and moderation

Run `npm run db:deploy` and rebuild the API before starting this version. Sign in at `/watch` with an administrator account, then open **Admin** from Explore or go to `/admin`.

- **Review queue** lists processed uploads awaiting a decision, oldest first. Preview a video, check rights and consent, then approve or withhold it. Admin previews do not add creator views or watch time.
- **Published** and **Withheld** let moderators unpublish or restore a video without deleting its source. Unpublishing closes its open reports and blocks subsequent public and subscriber media requests. Creators retain private preview access.
- **Open reports** shows reports from signed-in users. Use **Report video** below a public or premium player. Each account can have one open report per video. Dismissing a report leaves the video published.
- **Accounts** lets admins grant or revoke upload access. Admin roles cannot be changed from this page.

`GET /auth/admin/dashboard?section=pending&page=1` returns counts and up to 20 items. Other sections are `reports`, `published`, `withheld` and `users`. The dashboard includes the video revision when saving decisions to prevent overwriting another moderator's change. Refresh after a conflict. The API records the actor, action, target UUID and timestamp in `AdminEvent` in the same transaction as each decision.

## Private video uploads

Signed-in uploaders and administrators can send an MP4 file to `POST /auth/studio/videos?title=...` as a raw binary body. Supply a URL-encoded title of up to 200 characters. For example, using a cookie jar previously populated by login:

```sh
curl -b cookies.txt -H "Content-Type: video/mp4" --data-binary @clip.mp4 "http://localhost:3000/auth/studio/videos?title=First%20clip"
```

A successful upload returns HTTP 201 with the video ID, title and creation time. The server checks the MP4 file-type header and streams at most `MAX_UPLOAD_BYTES` (default 100 MiB) to a generated storage key. The creator's studio list includes the new record.

Set `MEDIA_STORAGE_DIR` to a persistent, private directory writable by the API, outside any web server's document root. The default is `./private-media` relative to the API process. Back up this directory alongside PostgreSQL. After an abrupt process or machine failure, reconcile unreferenced files against `VideoSource.key` while uploads are stopped.

## Processing and private HLS previews

Install FFmpeg with the libx264 and AAC encoders on the worker host. From `apps/api`, run `npm run db:deploy`, then `npm run build`. Start the API with `npm start` and the processing worker in a second terminal with `npm run worker`. Both processes need the same PostgreSQL database and private media directory. Run the worker under an unprivileged account with resource limits.

Existing sources and new uploads enter the queue automatically. The worker creates one H.264 rendition up to 720p with optional AAC audio. It claims jobs in PostgreSQL, retries failed conversions up to three attempts, and can reclaim interrupted jobs after their lease expires. Renditions are stored under `MEDIA_STORAGE_DIR/hls/<attemptKey>`. During offline storage reconciliation, retain directories referenced by ready sources and active jobs.

Read `source.state` from `GET /auth/studio/videos`. When it becomes `READY`, open `/auth/studio/videos/<video-id>/hls/index.m3u8` with a same-origin HLS-capable client and the creator's session cookie. Each playlist and segment request checks ownership. Private previews stay available to their creator after publication.

To include the end-to-end decoding test, set `TEST_MP4_FIXTURE` to a valid MP4 smaller than 4 KiB alongside `TEST_DATABASE_URL`, install FFmpeg on the test host, and run `npm test`.

## Viewer homepage

From `apps/web`, run `npm ci` and `npm run dev`, then open the local URL printed by Vite. For production use the combined server above. Running `npm start` in `apps/web` alone serves only the frontend and requires separate routing for `/auth`.

Explore fetches approved, ready, free uploads from `GET /auth/catalog`. New uploads accept an optional `category` query parameter (40 characters maximum). Existing uploads default to General. The worker generates thumbnails for new renditions. Older videos use the bundled fallback image.

An administrator can approve or withdraw a video by sending `POST /auth/admin/videos/<video-id>/approval` with a JSON body such as `{"approved":true}` or `{"approved":false}`. Approval requires a ready source. The API verifies publication status for every public playlist, segment and poster request. Premium videos stay in the subscriber catalog. Signed-in users save public films to their account. Signing out hides that collection, including in other open tabs. Guest saves last only while the Explore page stays open. Older browser-wide lists have no trustworthy owner and are never imported into an account. Signing in or out removes the old shared key.

### Browsing and saved films

The public catalog, premium catalog and creator dashboard accept a positive `page` number starting at 1. Responses include `page`, `pageSize`, `total` and up to 20 videos ordered newest first with a stable ID tie-breaker. The studio also returns lifetime preview totals in `views` and `watchedMs` across all pages.

- Use `GET /auth/catalog?q=travel&category=Films&page=1` to search titles, creators and categories across all eligible videos. The category filter requires an exact match. Send `categories=false` to skip generating the category list on subsequent requests. The total and saved count still cover the full matching collection and all available saved films respectively.
- Use `POST /auth/saved/:id` with `{"saved":true}` or `{"saved":false}` and the current session cookie to save or remove a public film.
- Use `GET /auth/catalog?saved=true` to list the current account's saved films. Withheld, failed and premium videos are excluded.

## Search and playback

On Explore, search the public catalog by title, creator, or category. Combine the search with a category filter or clear both to return to the full collection.

Use **My uploads** to sign in with an uploader or administrator account. Ready uploads open in a player with native controls. The player uses native HLS where available and loads hls.js on browsers with Media Source Extensions. The existing API checks the session and ownership on each media request.

For local playback, start PostgreSQL, the API on port 3000, the worker, and the Vite dev server. Open the Vite URL. Its development proxy sends `/auth` requests to the API. For production, use the combined site or route `/auth/*` (including playlists and segments) to the API and other paths to the web server under the same HTTPS origin. Preserve cookies and disable shared caching for private routes.

## Creator dashboard

Open **My uploads** and sign in as an uploader or administrator. Upload a titled MP4 and keep the worker running. The visible page checks queued and processing uploads on the current page every five seconds. Background tabs pause these checks until visible again. Failed uploads show a retry instruction. Moderation labels appear only after processing succeeds. Open a ready video to preview it.

The studio list includes lifetime private preview views and watch time for each video. A view starts with the first positive progress report from a player session. Pausing and resuming continues that view. A full replay or reopening the player starts a new one. The player reports cumulative active milliseconds every five seconds and on pause or exit. It retries temporary failures twice with the same play ID and shows a warning if delivery fails while the player is open. The API keeps the largest reported value for each play so delayed or duplicate reports cannot increase the total twice.

These figures reflect creator previews and may undercount interrupted sessions. They are client-reported diagnostics and are excluded from subscriber revenue calculations. Earlier previews have no recorded history.

## Premium access

Creators can mark new uploads as premium. New uploads start unapproved. The Premium page lists only approved, ready premium titles. Subscriber playback requires a current subscription for every playlist and segment request. Creators and moderators use separate private preview routes.

For a local simulation set `STREAMX_TEST_CHECKOUT=true` in `apps/api/.env`, restart the API in development mode, and open **Premium**. Register or sign in, then start a 30-day test membership. Repeated activation preserves the current expiry. Test cancellation ends access immediately. There are no charges or automatic renewals.

Production rejects test subscriptions and disables test checkout. Live billing and verified payment events require a payment provider. The API reserves non-sandbox grants for trusted server-side provisioning.

## Live broadcasts

Sign in through **My uploads** with an uploader or administrator account. Open **Live** at `/live`, choose **Preview camera**, allow video and audio, then enter a title. The preview stays on your device until you choose **Go live**. Only broadcast material you have permission to share. Live broadcasts are public and appear automatically after the first three HLS segments. They do not enter the uploaded video review queue.

Open **Live** in a second browser to watch. The directory refreshes every four seconds while visible. Background tabs pause directory refreshes and resume immediately when visible again. This does not pause a broadcast. Choose **Watch live** and press play. Use **End broadcast** to stop. Administrators can use **Moderate live streams** from `/admin` to stop another creator's stream. The API records this action in `AdminEvent`.

### Setup and limits

- Apply the database migrations, rebuild the API and install FFmpeg with WebM, VP8, Opus, libx264 and AAC support on the API host. The upload worker runs separately and is not needed for live streams.
- Broadcast from HTTPS or localhost with a camera, microphone and a browser supporting MediaRecorder with VP8 and Opus in WebM. The combined site handles live traffic on the same origin. If using a separate proxy, allow 2 MiB per live chunk and the configured maximum size for MP4 uploads.
- Use a single API process. It accepts one broadcast per creator and up to four at once. Each encoder writes a rolling playlist in a private temporary directory. Run with limited privileges and CPU, memory and disk limits.
- Leaving the page requests a stop. Signing out of the broadcasting session, revoking uploader access in the dashboard, shutting down the API or receiving no chunks for 20 seconds ends the stream. New media requests then fail. Temporary media is removed when FFmpeg closes. A hard crash may leave temporary files behind.
- This version has no recording, replay, subscriber restriction or earnings tracking for live streams. Restarting the API ends all broadcasts.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/live` | Start with a JSON title of 1–120 characters |
| POST | `/auth/live/:id/chunks/:sequence` | Send sequential `video/webm` chunks starting at 0 from the initiating session |
| GET | `/auth/live` | List playable public broadcasts |
| GET | `/auth/live/:id/hls/:asset` | Fetch `index.m3u8` or a listed segment |
| POST | `/auth/live/:id/stop` | End as owner or admin with an empty JSON object |
