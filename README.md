# GetWorld Digital CRM

Internal CRM for clients, delivery, support, and finance. The app uses Next.js, Prisma, and PostgreSQL. Every protected page and mutation checks the signed-in user and their permissions on the server.

## Requirements

- Node.js 22
- PostgreSQL 17 or 18

## Local setup

1. Copy environment variables:

```bash
copy .env.example .env
```

2. Set `DATABASE_URL`, `SESSION_PEPPER` (at least 16 random characters), `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` (at least 12 characters). Do not commit `.env`.

3. Create the database and apply migrations:

```bash
npm install
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

`prisma migrate dev` is for creating new migrations during development. Production should run `prisma migrate deploy` only.

A helper script, `scripts/dev-postgres.ps1`, can initialize a local PostgreSQL cluster on port 5433 when the official binaries are available at `PG_HOME` (default `C:\Users\m\pgsql-17\pgsql`). If PostgreSQL is already installed, point `DATABASE_URL` at that server instead. `docker-compose.yml` starts PostgreSQL 17 on port 5432.

## Local development login

After seeding with `SEED_DEMO=true`, the Super Admin is the address in `SEED_ADMIN_EMAIL`. Demo staff accounts are `admin@getworld.digital` and `member@getworld.digital`. Their password is `SEED_DEMO_PASSWORD`, or `Demo-Team-Only-2026!` when that variable is unset. Demo data is refused when `NODE_ENV=production`.

## Roles

Permissions are stored in the database and checked in services, not only in the sidebar.

- **SUPER_ADMIN** has every permission, including company settings and role management.
- **ADMIN** can run the business but cannot create, edit, or deactivate a Super Admin, and cannot change the Super Admin permission set.
- **TEAM_MEMBER** sees assigned projects, tasks, and tickets. Financial pages stay hidden and the services reject those reads.

Users cannot change their own role. The last active Super Admin cannot be deactivated.

## Security notes

- Passwords are hashed with bcrypt.
- Session tokens are random, stored only as a SHA-256 hash, and kept in an HttpOnly, SameSite=Lax cookie. Logout deletes the session row.
- Login attempts are rate limited and an account locks for 15 minutes after repeated failures.
- Password reset links expire after one hour and work once. Using one revokes existing sessions.
- Next.js 16 uses `src/proxy.ts` for the early redirect that used to live in `middleware.ts`. That file only checks that a session cookie exists. Layouts, server actions, and route handlers validate the session and permissions again.
- Money is calculated with decimal arithmetic. Recording a payment and updating the invoice balance happen in one database transaction. A repeated idempotency key does not apply the payment twice.
- Uploads are limited to 10 MB and a small set of document types. Files are stored outside `public` and downloaded through an authorized route.
- Audit logs are append-only. The application has no action that edits or deletes them.

## Email and scheduled reminders

Invoice email is sent only when `SMTP_HOST` is set. Otherwise the action returns a clear message and does not pretend the message was sent. In development, password-reset links are printed in the server log when SMTP is not configured.

`POST /api/cron/notifications` with `Authorization: Bearer $CRON_SECRET` creates deadline reminders. Opening the dashboard also refreshes reminders for the signed-in user.

## Tests

```bash
npm test
```

The unit tests cover invoice math, partial payments, and the rules that stop admins from creating Super Admins and stop team members from reading finances.

## Production

- Use a least-privilege PostgreSQL user.
- Set a unique `SESSION_PEPPER`, `CRON_SECRET`, and admin password.
- Serve the app over HTTPS so the session cookie `Secure` flag is effective.
- Run `npx prisma migrate deploy` before starting the server.
- Keep `storage/uploads` on private disk. It is not served as a public folder.
