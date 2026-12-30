# StreamX

StreamX is a planned video platform where creators upload videos, viewers watch public or subscriber-only content, and administrators review uploads and handle reports. This document records the initial architecture.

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

## Development milestones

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

## Run the API locally

Use Node.js 24 and a running PostgreSQL database. From `apps/api`, copy `.env.example` to `.env` and set `DATABASE_URL` to your database connection string. The database user needs permission to create tables.

```sh
npm ci
npm run db:deploy
npm run build
npm start
```

The server defaults to port 3000. `GET /health` checks that the process is responding. `GET /ready` runs a database query and returns HTTP 503 when PostgreSQL is unavailable. Run `npm test` from `apps/api` to compile the service and exercise both endpoints.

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

From `apps/web`, run `npm ci` and `npm run dev`, then open the local URL printed by Vite. For a production build, run `npm run build` and `npm start`. Set the web server's `PORT` to a free port if the API is running on port 3000.

Explore fetches approved, ready, free uploads from `GET /auth/catalog`. New uploads accept an optional `category` query parameter (40 characters maximum). Existing uploads default to General. The worker generates thumbnails for new renditions. Older videos use the bundled fallback image.

An administrator can approve or withdraw a video by sending `POST /auth/admin/videos/<video-id>/approval` with a JSON body such as `{"approved":true}` or `{"approved":false}`. Approval requires a ready source. The API verifies publication status for every public playlist, segment and poster request. Premium videos stay in the subscriber catalog. Saved titles are local to the browser.

## Search and playback

On Explore, search the public catalog by title, creator, or category. Combine the search with a category filter or clear both to return to the full collection.

Use **My uploads** to sign in with an uploader or administrator account. Ready uploads open in a player with native controls. The player uses native HLS where available and loads hls.js on browsers with Media Source Extensions. The existing API checks the session and ownership on each media request.

For local playback, start PostgreSQL, the API on port 3000, the worker, and the Vite dev server. Open the Vite URL. Its development proxy sends `/auth` requests to the API. For production, serve the web app and API under the same HTTPS origin, forwarding `/auth/*` (including playlists and segments) to the API and other paths to the web server. Preserve cookies and disable shared caching for private routes.

## Creator dashboard

Open **My uploads** and sign in as an uploader or administrator. Upload a titled MP4 and keep the worker running. The page refreshes pending items every five seconds. Open a ready video to preview it.

The studio list includes lifetime private preview views and watch time for each video. A view starts with the first positive progress report from a player session. Pausing and resuming continues that view. A full replay or reopening the player starts a new one. The player reports cumulative active milliseconds every five seconds and on pause or exit. It retries temporary failures twice with the same play ID and shows a warning if delivery fails while the player is open. The API keeps the largest reported value for each play so delayed or duplicate reports cannot increase the total twice.

These figures reflect creator previews and may undercount interrupted sessions. They are client-reported diagnostics and are excluded from subscriber revenue calculations. Earlier previews have no recorded history.

## Premium access

Creators can mark new uploads as premium. New and existing videos start unapproved. The Premium page lists only approved, ready premium titles. Each playlist and segment request requires a current subscription, independent of the account role. Private creator previews continue to use the studio routes.

For a local simulation set `STREAMX_TEST_CHECKOUT=true` in `apps/api/.env`, restart the API in development mode, and open **Premium**. Register or sign in, then start a 30-day test membership. Repeated activation preserves the current expiry. Test cancellation ends access immediately. There are no charges or automatic renewals.

Production rejects test subscriptions and disables test checkout. Live billing and verified payment events require a payment provider. The API reserves non-sandbox grants for trusted server-side provisioning.
