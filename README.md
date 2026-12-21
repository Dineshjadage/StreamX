# StreamX

StreamX is a planned video platform where creators upload videos, viewers watch public or subscriber-only content, and administrators review uploads and handle reports. This document records the initial architecture.

## Application layout

| Component | Responsibility |
| --- | --- |
| `apps/web` | SvelteKit viewer pages, creator workspace and moderation screens |
| `apps/api` | Express and TypeScript API for accounts, catalog, uploads and playback authorization |
| `apps/worker` | FFmpeg processing of private source files into HLS playlists, segments and thumbnails |
| PostgreSQL | Prisma-managed accounts, video metadata, moderation decisions, jobs and subscription entitlements |
| Private media storage | Original uploads and processed renditions, referenced by opaque storage keys |

## Upload to playback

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

The first milestone is documentation only. Runtime setup instructions and executable checks begin with the backend milestone.
