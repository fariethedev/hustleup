# HustleSpace staff workspace

Admins open `/team`, or select **Staff workspace** from the main app's More menu. The
admin console also links to the workspace. It uses existing HustleSpace accounts
and a separate layout, without the marketplace navigation.

Only platform administrators and explicitly added staff have access. Being a
seller or having a shop does not grant access. On **People**, an administrator
invites workers by email or a single-use link, choosing Employee or Manager. Employees do not
need a selling subscription. Removing access unassigns their tasks; their prior
messages and files remain available to the team.

- Admins manage staff access and assignments.
- Managers create tasks and change assignments, priority, due date, and status.
- Employees update the status of tasks assigned to them.
- All staff can read the board, chat, upload files, and download shared files.
- Uploaders and managers can remove files from the shared list. Private stored
  objects are retained for operational recovery; removal is not storage erasure.

The board and chat refresh every ten seconds. Statuses are To do, In progress,
Blocked, and Done. Concurrent task edits use version checks instead of silently
overwriting each other. Task and file lists currently return the latest 1,000
records. Chat loads the latest 100 messages and offers older messages on demand.

## Runtime requirements

Deploy the frontend, marketplace service, and API gateway together. Flyway applies
`V55__staff_workspace.sql` and `V56__staff_invitations.sql` from `hustleup-common`
to create the staff and invitation tables. Both
the Spring gateway and Cloudflare gateway route `/api/v1/staff/**` to marketplace.
No production deployment or database migration is performed by editing these files.

Uploads reuse the existing private R2 configuration (`R2_PRIVATE_BUCKET`,
`R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`). The private bucket must
not have public access. Staff can share supported documents, spreadsheets,
presentations, images, archives, and MP3/MP4 files up to 50 MB. Downloads require
current staff access and use URLs valid for one minute. Already issued download
URLs may remain usable until they expire after a member is removed.

## Dedicated staff website

For a separate hostname, deploy a second copy of `frontend/` using the existing
frontend hosting workflow and SPA fallback. Build it with:

```dotenv
VITE_STAFF_PORTAL=true
VITE_MAIN_APP_URL=https://hustlespace.space
VITE_API_URL=https://api.hustlespace.space
```

The site's root opens `/team`, with login returning to the staff workspace. Set
`VITE_STAFF_WORKSPACE_URL` on the main app to the staff site's actual HTTPS URL
and rebuild the main app so its navigation points there. Add the chosen staff
origin to the deployed gateway's allowed origins (`EXTRA_CORS_ORIGINS` for the
Cloudflare gateway, `CORS_ALLOWED_ORIGINS` for Spring), and any existing auth
provider origin allowlists. Accounts and data are shared through the same API;
users sign in on the staff host because browser sessions are origin-scoped.
No new hostname is provisioned automatically.

## Document listings

**Add listing → Documents & files** is the marketplace category for PDF/DOCX
documents up to 10 MB. The form now includes a direct category-selection button
and shows the chosen file's name and size. These are paid buyer/seller documents;
employee file sharing is on the staff workspace's **Shared files** tab.

## Checks

```powershell
cd backend
.\mvnw.cmd -pl hustleup-marketplace -am test '-Dtest=StaffControllerTest,DocumentAccessTest' '-Dsurefire.failIfNoSpecifiedTests=false'
cd ../frontend
npm run build
$env:PLAYWRIGHT_CHANNEL='chrome'
npx playwright test e2e/team.spec.js e2e/documents.spec.js --workers=2
cd ../cloudflare
npm run check
```

Browser tests mock the API; backend tests verify authorization and conflict
handling. Live database migrations and private R2 transfers need a configured
runtime for an end-to-end deployment smoke test.


## Staff invitations and production loading

Only admin accounts see the main-app Staff workspace navigation. Workers open the private workspace through their invitation or a saved `/team` link. In People, admins can send an email invitation or create a single-use invitation link, optionally restricted to an email address. Invites expire after seven days and can be revoked before acceptance. Workers must sign in with a verified email; email-restricted invitations require the matching address. Only token hashes are stored. Email delivery uses the existing best-effort EmailService; the generated link remains available to copy if delivery fails.

Staff request transactions share a database connection between JPA user lookup and JDBC staff queries. This avoids connection-pool exhaustion when the browser loads tasks, members, messages, and files concurrently.
