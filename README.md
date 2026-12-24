# RHP Rides

A ride-share web app for RCCG Restoration House Parish, Peterborough. Riders ask for a lift
to church, approved drivers offer their empty seats, and the coordinator fills the gaps.

[SPEC.md](SPEC.md) describes the whole app. Section 18 lists the changes approved since.

## Run it on your computer

You need Node 24, and PostgreSQL 16 or newer installed. The project runs its own copy of the
database on port 5433 and never touches one you already use.

```bash
npm install
npm run keys         # creates .env.local with fresh keys
npm run db:up        # starts the local database
npm run db:migrate   # creates the tables
npm run db:seed      # adds an invented Sunday
npm run dev          # http://localhost:3000
```

After pulling new code, run `npm run db:migrate` again. It keeps the data you have. An error that
says a column "does not exist" means this step was missed. `npm run dev:sunday` has its own
database and updates it when it starts, so stop it and start it again instead.

To open the coordinator's board, run `npm run password`, choose a password of 8 characters or
more, then restart the app and go to `/board`.

### Try it as a driver

Drivers need a private link, and only the coordinator can make one:

1. Open `/board/people`, then **Drivers**, then an invented driver such as Ben Sample.
2. Choose **Create new private link** and copy it.
3. Open it in a private window. When it asks, type the last four digits of the number on that page.

### Try Sunday morning on any day

**On my way**, **Picked up**, **Dropped off** and **I'm ready** appear only on the Sunday itself.
To try them now, stop `npm run dev`, then run `npm run dev:sunday`. The app then believes it is
9:10 on Sunday morning. It prints a private link for a driver, Ben, and for his rider, Ada. Open
Ben's in a normal window and Ada's in a private one (two private windows share one sign-in), or
use a phone.

It uses a separate practice database, filled again at every start, so your usual data stays as it
is. The coordinator's password is the same.

### Try it on your phone

With the phone on the same Wi-Fi, open the "Network" address that `npm run dev` prints. Private
links you make on this computer open on the phone too. If the page does not load, let Node.js
through the Windows firewall for the kind of network you are on. Use invented names and addresses
only: this connection is not encrypted.

### Try notifications

They work at http://localhost:3000 on this computer, with an internet connection. They do not work
on a phone over Wi-Fi, because phones allow them only on an `https` address. Real phones need a
test site online.

`lib/notices.ts` decides who is told what, and `lib/news.ts` sends it after each change. Reminders
and anything held overnight go out at 7 AM and 6 PM Toronto time, when `vercel.json` calls
`/api/daily`. Nothing calls it on your computer.

### Put a test site online

For trying notifications on real phones, with invented people only. It needs free Vercel and Neon
accounts. It has its own keys, in `.env.test-site.local`, which is never uploaded or committed.

1. Run `npm run testsite keys`, then put the site's address after `NEXT_PUBLIC_APP_URL=`.
2. Run `npm run testsite password`, then `npm run testsite settings`.
3. Push to a **private** GitHub repository and import it into Vercel. Name the project as in the
   address, and import `.env.vercel-import.local` as its environment variables.
4. In the Vercel project, open **Storage** and add Neon, in Washington, D.C. or N. Virginia.
5. Paste Neon's address after `DATABASE_URL=` in `.env.test-site.local`, then run
   `npm run testsite database`. It creates the tables and adds an invented Sunday.
6. Redeploy, so that the site picks up the database.

After that, every push to `main` updates the site. If it adds a migration, run
`npm run testsite migrate` first.

Anyone who has the address can open it, so do not share it. Delete both projects afterwards.

See the building blocks at http://localhost:3000/preview. That page does not exist on the live site.

## Commands

| Command                                     | What it does                                              |
| ------------------------------------------- | --------------------------------------------------------- |
| `npm run lint`, `format:check`, `typecheck` | Checks the code                                           |
| `npm test`                                  | Unit tests                                                |
| `npm run test:db`                           | Database tests, in their own database                     |
| `npm run build`, then `npm run test:e2e`    | Browser tests at phone size, against the production build |
| `npm run dev:sunday`                        | Runs the app as if it were Sunday morning                 |
| `npm run db:generate`                       | Creates a migration after `lib/schema.ts` changes         |
| `npm run db:down`                           | Stops the local database and keeps its data               |
| `npm run password`                          | Sets the coordinator password on this computer            |
| `npx tsx scripts/make-icons.ts`             | Makes the app icons again after a change to the design    |

`npm run db:seed` **replaces** everything in the local database. It refuses to run in production,
and refuses a remote database that already has people in it.

## Keys: read this before launch

- **Keep a copy of `DATA_ENCRYPTION_KEY` in a password manager.** If it is lost, every saved phone
  number and address becomes unreadable, and nobody can recover them.
- Keep `PHONE_LOOKUP_KEY` too. Without it, duplicate people can no longer be found.
- Do not change the VAPID keys after launch. Everyone would have to turn notifications on again.
- Production needs its own keys. Never reuse the ones in `.env.local`.

## Before launch

- [ ] Ask Vercel to confirm that a free church app fits the Hobby plan, which is for personal or
      non-commercial use.
- [ ] Create the Neon project in AWS US East (N. Virginia), and set its maximum compute to 0.25 CU.
- [ ] Have the church name a contact for privacy questions, and add them to the privacy page.
- [ ] Check notifications on a real Android phone and a real iPhone, on a private test site.
- [ ] Set `CRON_SECRET` on Vercel, then check that both schedules in `vercel.json` are active.
- [ ] Finish Phase 5. The privacy page promises automatic deletion, which is built there.
- [ ] Get the church decisions in SPEC.md section 16.

Neon's free plan can only go back 6 hours, so backups matter. The steps are written in Phase 5.

## Where things are

| Folder        | What is in it                                           |
| ------------- | ------------------------------------------------------- |
| `app/`        | Pages. Design tokens are in `app/globals.css`           |
| `components/` | Buttons, fields, seats and other building blocks        |
| `actions/`    | What riders, drivers and the coordinator can do         |
| `lib/`        | Ride rules, database, permissions, encryption, settings |
| `scripts/`    | Seed data, keys and the password hash                   |
| `drizzle/`    | Generated database migrations. Do not edit them by hand |
| `tests/`      | Unit, database and browser tests                        |
| `proxy.ts`    | Content Security Policy                                 |
