# Daiko

A request queue for events, built with React/Vite, Fastify, Prisma, and SQLite. Daiko uses ParcelHub's existing Better Auth login; it does not keep passwords or a copy of ParcelHub's database.

The production site is `https://daiko.nekoj.in/`. Its existing Docker Compose project and volume retain the historical `daiko-staging` names; see [deployment notes](deploy/STAGING.md) before updating it. The older Daiko instance under `parcelhub.nekoj.in/daiko/` is separate and is not the production dataset.

## How it works

- Sign in using a ParcelHub account. ParcelHub controls account creation, referrals, password recovery, and account disabling. Users who start registration from Daiko return to Daiko after their account is ready; because the two hosts use separate sessions, they then sign in to Daiko.
- Event cards are ordered by event date and time. Choose an event, then either select a member and configured daiko type with a message, quantity, and optional image, or submit a text-only goods request.
- Users and administrators see upcoming events through the end of their date in Japan Standard Time (JST). Administrators can open older events and their request queues in Past events, with the newest past event first. Event dates and times are entered and displayed in JST.
- Administrators manage groups from Settings, where they can create groups, add members, and manage the daiko types shared by each group. Events are linked to a group. Each event queue lists goods requests first, then other requests, in submission order within each category. Finishing a request removes it from the active queue but keeps it in the user's request history and in the event's completed-requests section, including after the event becomes past. Member and daiko type names are saved with the request so subsequent edits do not change its history. Existing event groups are created automatically during migration; add members and daiko types to enable new member requests for them.
- In **Add an event**, paste a TicketDive (`https://ticketdive.com/event/…`), LivePocket (`https://livepocket.jp/e/…` or `https://t.livepocket.jp/e/…`), or TIGET (`https://tiget.net/events/547588`) event URL. Daiko fills in the title, main image, and performance start time in JST when available. For TIGET, Daiko uses the time marked 開演 and leaves the field blank if ticket tiers list different start times. Review the details, fill in any missing fields, and select a group before saving. Manual entry is always available.
- Imported images are downloaded at their original resolution without recompression. Daiko unwraps TicketDive's Next.js thumbnail URL and uses direct links to the original images from LivePocket and TIGET. Files are stored in `DAIKO_EVENT_IMAGE_DIR` (default `./data/event-images`) and served to signed-in users. Identical image bytes share one stored file. Imports only populate the form. Daiko creates the event when you select **Add event**.
- Daiko grants administrator access only when ParcelHub reports a verified email that is listed in `DAIKO_ADMIN_EMAILS`; a ParcelHub administrator is not automatically a Daiko administrator.
- Settings are available to both users and administrators. Language supports English, Simplified Chinese, and Japanese; appearance offers Auto, Dark, Bright, and Pickles. Preferences are saved in the browser using ParcelHub's `parcelhub.language` cookie and `parcelhub.appearance` local storage key. Appearance and host-scoped cookies are separate between production Daiko and ParcelHub. Browser storage is also origin-specific on local development ports 5173 and 5174; the language cookie is shared on the same hostname. ParcelHub's French and German language selections fall back to English in Daiko without changing the saved cookie.
- Administrators can delete an event after confirmation, which also deletes its associated requests. Event editing is not yet available. Request attachments support JPEG, PNG, WebP, and GIF images up to 5 MiB.

Importing requires a publicly accessible event page and image. Fetches are limited to supported provider URLs and their event-image locations, with a 60-second deadline, a 5 MiB page limit and a 50 MiB original image limit. Unavailable pages, changed markup and provider access challenges are reported in the form. Imported files are retained even when a draft is canceled, so retrying or abandoning a draft never removes an image used by another event.

## Local development

Install dependencies with `npm ci` in this directory and in `client/`. Copy `.env.example` to `.env`, set `DAIKO_ADMIN_EMAILS` to the verified email of an existing local ParcelHub account, and configure any other settings as needed. With the default database path, create the file if needed using `test -f prisma/daiko.db || touch prisma/daiko.db`. Apply migrations with `npx prisma migrate deploy`, then start the API with `node --env-file=.env node_modules/tsx/dist/cli.mjs watch src/index.ts`. In a second terminal run `npm --prefix client run dev` and open http://localhost:5174/.

Start the local ParcelHub service on port 3001 and add `http://localhost:5174` to its `BETTER_AUTH_TRUSTED_ORIGINS`, preserving any existing origins. The Vite proxy reads `PARCELHUB_URL` from Daiko's root `.env` so that sign-in and API session checks use the same ParcelHub instance. Production uses the same accounts with a separate browser session on `daiko.nekoj.in`.

Run `npm test` for backend tests and `npm --prefix client run build` for the frontend build.

The Settings page reads the build number from the production host's `BuildCounter` row in the Daiko database. The database lives in the persistent Daiko volume and is covered by the production volume backup; ordinary app starts and Docker builds do not change the number. The migration initializes the existing release to build 8. The new API and migration must be deployed before using the command below.

To prepare a release, commit and push your changes to GitHub `main`, then run `npm run release:prepare` from a clean, synchronized local `main`. Set `DAIKO_RELEASE_HOST` to the production SSH destination (for example, `user@hostname` or an SSH config alias). If your SSH configuration does not select the appropriate identity, set `DAIKO_RELEASE_SSH_KEY` to its path. `DAIKO_RELEASE_CONTAINER` optionally overrides the API container name; it defaults to `daiko-staging-staging-api-1`. The host key must already be trusted and SSH authentication must work without an interactive prompt. The command fetches GitHub `origin/main`, confirms the local source matches it, then atomically increments the host counter and prints the build number and source commit. It does not commit, push, build, or deploy. **Every successful invocation increments the displayed counter immediately**, even if deployment is skipped or fails; numbers are not reused. If SSH disconnects after the increment, check the host's displayed number before retrying. Follow the production deployment procedure to deploy the reported commit.

## Homelab deployment

For the production `daiko.nekoj.in` service and its existing data volume, follow [deployment notes](deploy/STAGING.md). The `compose.homelab.yml` configuration below describes the older separate ParcelHub-hosted instance; do not use its volume or Compose project as the production dataset.

`compose.homelab.yml` runs separate Daiko API and web containers on ParcelHub's existing Docker network. Set `DAIKO_ADMIN_EMAILS` in a private `.env` and keep the SQLite `daiko-data` volume; never run `down -v` as part of an update. `deploy/parcelhub-nginx.conf` adds Daiko routes to the ParcelHub configuration. `deploy/parcelhub-override.yml` mounts it into ParcelHub's client container without changing its source checkout. The ParcelHub client must be recreated with both its original compose file and this override. Existing `/api/` and `/` routes are preserved, while `/daiko/` and `/daiko-api/` go to Daiko. The homelab build sets `VITE_BASE_PATH=/daiko/` to keep this shared-origin route working; the dedicated-host build defaults to `/`. If ParcelHub's Nginx configuration changes later, merge those changes into the Daiko override before recreating its client.

The Daiko API checks both the ParcelHub session and a guarded ParcelHub endpoint on each authenticated request, so disabled accounts are rejected. ParcelHub and Daiko must remain on the same trusted Docker network; do not publish the Daiko API directly. Back up Daiko's SQLite volume separately from ParcelHub before upgrades.

### Legacy instance backups and rollback

The API image runs as UID/GID 1000. If the legacy instance is being upgraded from the old root image, stop its API and verify its backup first, then transfer ownership of **its own** volume (`daiko_daiko-data`) to 1000:1000 using the procedure in the [deployment notes](deploy/STAGING.md). Never substitute the production volume for the legacy one.

With commands run on the host from `/root/Daiko`, stop the API before backing up its data volume so the snapshot includes a consistent SQLite state and all imported images. Both Compose configurations store images under `/app/data/event-images` in their existing persistent volume. The web container may remain running; requests fail temporarily while the API is stopped. Do not delete the volume.

```sh
mkdir -p backups
chmod 700 backups
docker compose -f compose.homelab.yml stop api
docker run --rm -v daiko_daiko-data:/source:ro -v "$PWD/backups:/backup" alpine:3.24 sh -c 'umask 077; tar -czf /backup/daiko-$(date +%Y%m%d-%H%M%S).tar.gz -C /source .'
docker compose -f compose.homelab.yml up -d api
```

Copy the backup to separate storage. To remove only the routing integration, recreate ParcelHub's client using its original Compose file without the Daiko override. Daiko's containers and data volume remain intact. For normal ParcelHub updates, include `-f /root/Daiko/deploy/parcelhub-override.yml` after the original Compose file when recreating the client; otherwise the Daiko routes will disappear. Check `nginx -t` and both applications after changes.

Request image uploads are stored in `DAIKO_REQUEST_IMAGE_DIR` (default `data/request-images`). Back up this directory together with the database and event images; the Docker Compose configurations keep both image directories on the persistent data volume. Uploaded images are accessible only to their owner and administrators.
