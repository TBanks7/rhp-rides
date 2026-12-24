# RHP Rides

Read SPEC.md before any work. It is the source of truth.
Section 18 lists approved changes and wins over earlier sections.

## Working agreement

- Before each phase, show a detailed plan and wait for approval.
- Build one phase at a time. Do not start the next without a yes.
- If the spec is unclear or seems wrong, ask. Do not guess on security,
  privacy, cost or ride rules.
- Check current official docs for Next.js, Drizzle and Neon.

## Always

- Check permission inside every data function and Server Action.
- Keep ride rules in lib/rides.ts, with tests.
- Use invented data only.
- Write clean, well-explained code in a flat structure.
- Use the design tokens in app/globals.css. No raw colours and no inline
  `style` attributes, which the Content Security Policy blocks.

## Never

- Add a paid or third-party service, map, SMS, analytics or emoji.
- Log or commit personal data or secrets.
- Show a rider's name, phone or note to a driver who has not taken the
  ride, or any address to someone who is not an approved driver.
- Put a phone number, full address or private link in a notification.
- Show the coordinator's number to someone who has not signed up.

## Before saying a phase is done

Run lint, format check, type check, unit, database and browser tests, and
build. Report the real results, including anything that failed or was not
checked.
