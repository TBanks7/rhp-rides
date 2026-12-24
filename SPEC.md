# RHP Rides: Build Specification

A ride-share web app for RCCG Restoration House Parish, Peterborough, Ontario.
"RHP Rides" is a working name. Keep it in one config value so it can change.

**How to use this document:** save it in an empty folder as `SPEC.md`, open Claude Code there, and paste the prompt in section 17.

---

## Contents

1. Goal and principles
2. Users
3. How a week works
4. Scope
5. Tech stack and free-tier rules
6. Screens
7. Ride rules
8. Matching: zones and landmarks
9. Notifications and messages
10. Database
11. Security and privacy
12. Design
13. Project structure and code standards
14. Testing
15. Build phases
16. Decisions for the church
17. First prompt for Claude Code

---

## 1. Goal and principles

### The problem today

Riders fill in a Google Form. A coordinator then retypes the requests into a WhatsApp group, groups them by hand and looks for drivers, often after midnight on Saturday. Review of the group's 2026 history showed:

- A typical Sunday has 9 to 10 requests, covering about 16 people.
- About three-quarters of requests come from a core of 25 regular phone numbers.
- The same 6 or 7 drivers carry most of the load, and many weeks there are not enough.
- Drivers are often assigned first and only then say they are away.
- First-timers, cancellations and headcount changes arrive on Sunday morning.
- Riders' phone numbers and addresses are posted to the whole group.

### The goal

1. **Take manual assigning off the coordinator.** Drivers choose rides themselves. The coordinator oversees and fills the gaps.
2. **Widen the pool of drivers.** Any approved church member with one empty seat can help.
3. **Protect people's information.** Approved drivers can see pickup addresses. Phone numbers stay between a rider, their driver and the coordinator. Nothing is public.

### Product principles

Use these to settle any question the spec does not answer.

- **One screen, one job.** Each page has one obvious main action.
- **Regulars finish in seconds.** Never ask for something the app already knows.
- **Make helping feel small.** Say "1 person near Lansdowne Place", not "Join the transport team".
- **Never lose a request.** Late and unmatched requests always land in front of the coordinator.
- **The coordinator can override** any assignment, but not the seat limit without a clear warning.
- **Boring and reliable beats clever.**

---

## 2. Users

| User | Needs | Constraint |
|---|---|---|
| **Rider** | Ask for a ride, know who is coming and when | May be elderly or new to the church. Uses a phone. |
| **Driver** | See nearby requests, take what fits, back out easily | Doing a favour. Should not feel like admin. |
| **Coordinator** | See the whole Sunday at a glance, approve drivers, fill gaps | Has a few minutes on Saturday night. |

- One person can be both a rider and a driver. They have one record and one private link.
- There is **one coordinator login**, shared by the main coordinator and a backup.
- Riders and drivers have **no passwords**.

---

## 3. How a week works

**Thursday.** The coordinator taps **Share this Sunday** and posts one message to the church WhatsApp group. It contains one public link for riders and drivers.

Anyone who has turned on notifications also gets one automatically: "Need a ride this Sunday?" or "Can you drive this Sunday?"

- A regular rider taps the link or notification. Their phone is remembered, so they see "Need a ride this Sunday?" with last week's details filled in. They tap **Yes**.
- A new rider fills in a short form once.
- A driver taps "I can drive", checks their seats, and is done.
- Someone who has never driven signs up, and waits for approval.

**Friday and Saturday.** Approved drivers are notified about requests near them, see open rides nearest first, and take the ones that suit them. Riders are notified as soon as a driver says yes.

**Saturday, 8:00 PM (adjustable).** Requests after this time are still accepted, but marked late and sent to the coordinator.

**Saturday night.** The coordinator opens the board. Most rides are taken. They use **Suggest a driver** for the rest.

**Sunday morning.** Riders see their driver's name and tap **I'm ready**. Drivers call or message before leaving. If a driver taps **I can't make it**, their riders immediately show as open again at the top of the board. The coordinator and nearby available drivers are notified at once.

> **Why keep the weekly group post?** Notifications only reach people who have turned them on. The post reaches first-timers and everyone else. Over time, notifications should do most of the work.

---

## 4. Scope

### Version 1

- Rider request form, one-tap repeat, edit, cancel and status page
- Driver sign-up, coordinator approval, weekly availability, taking and releasing rides
- Pickup and drop-off handled separately
- Coordinator board, driver suggestions, manual assignment, adding a request for someone who phones in
- Landmark and service-time settings
- Free push notifications (section 9)
- Pre-written WhatsApp messages as a backup
- Security controls in section 11

### Not in version 1

- Maps, route planning or live location
- Automatic SMS, WhatsApp API or email
- Any paid or third-party notification service
- Payments or tips
- Native mobile app
- Ratings, public leaderboards or in-app chat
- Multiple churches

Do not add these, or placeholders for them, without asking.

---

## 5. Tech stack and free-tier rules

| Need | Choice |
|---|---|
| Framework | Next.js (latest stable, App Router), TypeScript in strict mode |
| Styling | Tailwind CSS, with a small set of our own components |
| Database | Neon Postgres, free plan |
| Database access | Drizzle ORM with Drizzle Kit migrations |
| Validation | Zod |
| Hosting | Vercel Hobby plan |
| Notifications | Standard Web Push with the open-source `web-push` package and our own VAPID keys |
| Weekly reminders | One daily Vercel scheduled job |
| Backup messaging | WhatsApp click-to-chat links |
| Tests | Vitest and Playwright |

**Check current docs before writing framework code.** In Next.js 16 and later, `middleware.ts` is called `proxy.ts`. Do not rely on remembered syntax.

### Staying free

- **Do not add a paid service**, or a service that needs a card, without asking.
- Neon's free plan allows 100 compute-hours per project each month and 1 GB of storage (checked December 2026). The database sleeps after 5 minutes without activity.
- **Constant polling would keep the database awake and could use up the month's allowance.** So the board refreshes every 30 seconds only when all of these are true:
  - the browser tab is visible
  - it is Saturday or Sunday in Toronto
  - someone has interacted in the last 15 minutes

  Otherwise show "Updated 4 min ago" with a **Refresh** button. Also refresh whenever the tab regains focus.
- The first load after a quiet period can be slow. Show a proper loading state.
- Web Push has no per-message fee and needs no account with a notification company.
- The Hobby plan allows scheduled jobs **once a day at most**, and they can run at any point within the chosen hour. Use **one** daily job (section 9.4). Vercel describes Cron Jobs as a legacy feature that will move to Schedules, so check which one its docs recommend and confirm it is free.
- The app must still work if that job does not run. Also create the next Sunday when someone opens the app (section 7.8).
- Use a database driver that supports **interactive transactions** (for example Drizzle with Neon's WebSocket `Pool`). Neon's plain HTTP driver is not enough for the seat rules in section 7.3.

### Environment variables

```bash
DATABASE_URL=                 # Neon pooled connection string
COORDINATOR_PASSWORD_HASH=    # scrypt hash, never the password itself
COORDINATOR_WHATSAPP=         # digits only, with country code
DATA_ENCRYPTION_KEY=          # 32 random bytes, base64
PHONE_LOOKUP_KEY=             # a different 32 random bytes, base64
VAPID_PRIVATE_KEY=            # signs notifications, keep secret
VAPID_CONTACT=                # mailto: address for push services
CRON_SECRET=                  # proves the daily job is genuine
NEXT_PUBLIC_VAPID_PUBLIC_KEY= # safe to be public
NEXT_PUBLIC_APP_NAME="RHP Rides"
NEXT_PUBLIC_APP_URL=
```

- Provide `.env.example` with blank values and comments.
- Validate all variables at startup and fail with a clear message.
- Provide a script that turns a typed password into a hash without saving the password.
- Only the `NEXT_PUBLIC_` values may reach the browser.
- Do not change the VAPID keys after launch. Everyone would have to turn notifications on again.
- **Losing `DATA_ENCRYPTION_KEY` makes stored phones and addresses unreadable.** The README must tell the owner to keep a copy in a password manager.

---

## 6. Screens

### Route map

| Route | Who | Purpose |
|---|---|---|
| `/` | Everyone | This Sunday: "I need a ride" or "I can drive" |
| `/ride` | Rider | Request form, or status if already requested |
| `/drive` | Driver | Sign-up, waiting, or availability and rides |
| `/go` | Riders and drivers | Opens a private link |
| `/me` | Known person | Edit details, sign out, delete my information |
| `/privacy` | Everyone | Plain-language privacy page |
| `/board` | Coordinator | This Sunday at a glance |
| `/board/people` | Coordinator | Approve drivers, manage people |
| `/board/settings` | Coordinator | Service times, landmarks |
| `/board/login` | Coordinator | Password |

### 6.1 Home `/`

**Unknown visitor**

- Heading: "Sunday, 11 January" with the service time beneath it
- Two large choices: **I need a ride** and **I can drive**
- Small link: "Used this before on another phone?" It explains how to ask the coordinator for a private link.

**Known rider with no request yet**

- "Hi Ada. Need a ride this Sunday?"
- Their usual details in one line: "2 people, near Trent University, both ways"
- Main button: **Yes, same as usual**
- Second button: **Change something**
- Text button: **Not this week**

**Known driver:** show the driver question first: "Can you drive this Sunday?"

**Known as both:** show both choices, with the one used most recently first.

Always include "Not Ada?" to switch person on a shared phone.

### 6.2 Rider request `/ride`

New riders see three short steps with a progress label. Never lose typed data when they go back or when a submission fails.

**Step 1: You**

- First name and last name
- Mobile number

**Step 2: Where**

- Nearest landmark, as large tappable options, plus "I'm not sure"
- Street address, and unit or buzzer (optional)
- Hint: "Our approved drivers and the coordinator can see this."

**Step 3: This Sunday**

- How many people, including you: stepper from 1 to 8
- Direction: **Both ways**, **To church only**, **Home only**
- Ready from: 15-minute choices inside the pickup window. Hide this for "Home only".
- Child car seat: "No", "Yes, I'll bring it", "Yes, I need one"
- "Is an adult (18 or over) travelling?" Yes or No
- Note for the driver (optional, 200 characters)
- Consent checkbox linked to `/privacy`

Main button: **Request my ride**

If it is past the cutoff, say so before they submit: "Requests closed at 8 PM. You can still ask, but we can't promise a ride. The coordinator will contact you."

### 6.3 Rider status `/ride`

Show pickup and return as two separate cards when both were requested.

| State | Heading | Supporting text |
|---|---|---|
| Open | Finding you a driver | Most rides are confirmed by Saturday night. |
| Offered | Finding you a driver | (Same as Open. Do not name a driver who has not agreed.) |
| Confirmed | Ben is picking you up | Be ready from 9:15 AM. Ben will call before he comes. |
| Driver backed out | We're finding you another driver | The coordinator has been told. (The board shows it at the top.) |
| Late | We have your request | The coordinator will contact you. |
| Picked up | You're on your way | |
| Completed | See you next Sunday | |
| Cancelled | Ride cancelled | Changed your mind? Request again. |

Actions:

- **Call** and **WhatsApp** the driver, only once confirmed
- **I'm ready**, shown on the service day once confirmed
- **Change** and **Cancel my ride**, with a confirmation step for cancelling
- **Turn on notifications**, when they are off
- **Contact the coordinator**

### 6.4 Driver sign-up `/drive`

One short page:

- First name, last name and mobile number
- "Where do you usually drive from?" (landmark)
- "How many empty seats do you usually have?" (1 to 7)
- Checkboxes: I hold a valid licence, my vehicle is insured, I agree to keep riders' information private
- Main button: **Sign up to drive**

Afterwards show: "Thanks, Ben. The coordinator will check your details. You only do this once." The coordinator is notified. If the coordinator has no notifications on, also show a **Tell the coordinator** button that opens WhatsApp.

**A pending driver cannot see any ride request, not even a count.**

Do not collect photos or numbers of licences or insurance. Any document check happens in person.

### 6.5 Driver home `/drive`

**If they have not answered for this Sunday**

- "Can you drive this Sunday?"
- Seats, prefilled
- Driving from, prefilled
- To church, Home, or both
- "Could you do two trips?" (off by default)
- Buttons: **Yes, I can drive** and **Not this week**

**After saying yes, two sections**

*Your rides*

- Grouped by direction and trip, ordered by ready time
- Each card: name, people, full address, ready time, note, car seat, and a "Ready" mark when the rider has tapped it
- **Call**, **WhatsApp**, **Open in maps** (opens the phone's own maps app through a normal link)
- **On my way**, which notifies the rider, then **Picked up**, then **Dropped off**
- **I can't take this one**, and **I can't make it this Sunday** for all of them

*Rides you could take*

- Nearest group first: same landmark, same zone, then elsewhere
- Each card shows: full address, landmark, number of people, direction, ready time, car seat need, and a "First ride" tag for new riders
- Every **approved** driver can see these addresses, so they can judge the route before saying yes
- The rider's name, phone and note appear once the driver takes the ride
- An approved driver who has not said yes for this Sunday can still browse the list. Tapping **Take this ride** first asks for their seats.
- Button: **Take this ride**. For a two-way request, let the driver choose both or just one.
- Requests that do not fit the remaining seats are shown last, disabled, with the reason: "Needs 4 seats, you have 2"

*A ride offered by the coordinator* sits at the very top with **Accept** and **I can't**. Show the same details as an open ride until it is accepted.

Empty state: "No open rides near you right now. Thanks for being available. Check back on Saturday evening."

### 6.6 Coordinator board `/board`

This is the most important screen. It must answer **"What still needs me?"** in five seconds on a phone.

**Top**

- Sunday date, service time, and a way to view other Sundays
- Three numbers: **Need a driver**, **Waiting for a reply**, **Confirmed**
- Seats offered compared with people requesting, for each direction

**Needs you** (sorted by urgency)

1. Riders whose driver backed out
2. Late requests
3. Requests with no adult travelling
4. Requests with no driver
5. Offers waiting for a reply
6. New drivers to approve

Each item has its action right there: **Suggest a driver**, **Open to drivers**, **Approve**, **Call**.

**Cars**

- One card per available driver, with direction, trip, filled and empty seats, and riders
- **Move** and **Remove** on each rider

**Everyone:** searchable list of all requests, with filters for direction and status.

**Other actions**

- **Add a request** for someone who phones or texts
- **Share this Sunday**, **Share open rides**, **Share summary**
- **Message driver** on every car
- **Turn on notifications** for this device

Use tap-based controls for assigning. Drag and drop may be added on desktop only, never as the sole method.

### 6.7 People `/board/people`

- Tabs: **Drivers to approve**, **Drivers**, **Riders**
- Approve, decline, pause or remove a driver
- Edit a person's details or landmark
- **Create new private link**, which cancels the old link and signs out their devices
- **Merge** possible duplicates, always after a side-by-side check
- **Delete person** with a clear warning

### 6.8 Settings `/board/settings`

- For each Sunday: service time, pickup window, cutoff time, short notice, or "no rides this week"
- Default times used for new Sundays
- Landmarks: add, rename, change zone, reorder, hide. Never delete one that is in use.

---

## 7. Ride rules

These rules belong in one file, `lib/rides.ts`, and are enforced on the server. The interface only reflects them.

### 7.1 Ride legs

A request creates one or two **legs**: `to_church` and `from_church`. Each leg is matched separately, because drivers are often free for only one direction.

```
open ──driver takes it──────────────► confirmed ──► picked_up ──► completed
 │ ▲                                    │
 │ └──────── driver releases ───────────┘
 │
 ├──coordinator offers──► offered ──accepts──► confirmed
 │                          └──declines──► open
 │
 └── any state before picked_up ──rider or coordinator cancels──► cancelled

held (late, or no adult travelling) ──coordinator opens or offers──► open / offered
```

- Reject any move not shown above.
- A coordinator assignment is an **offer** until the driver accepts. The coordinator may mark it accepted if the driver agreed by phone.
- An offered leg **reserves its seats**.

### 7.2 Who can take rides

A driver can take a leg only when all are true:

1. Their driver status is `approved`.
2. They are available for that Sunday and direction.
3. The leg is `open`.
4. The group fits in the seats left on one trip.
5. It is not their own request.

### 7.3 Seats

- Seats left = seats offered − total people in `offered`, `confirmed`, `picked_up` and `completed` legs, for the same driver, Sunday, direction and trip number.
- `completed` legs count so that a finished trip's seats are not reused by accident.
- A driver doing two trips has a separate seat count for each.
- Never split one request between cars automatically. If a group is too large for every car, tell the coordinator, who can split it into two requests.
- **Taking a ride must be safe when two people tap at once.** In a single transaction, lock the driver's availability row, lock the leg row, recheck every rule, then update. The slower person sees "Someone just took this one. Thank you!" and a refreshed list.
- Always lock in the same order (availability first, then legs) to avoid deadlocks.

### 7.4 Changes after a driver is confirmed

- **Fewer people:** save it and show "Updated" on the driver's card.
- **More people, and they fit:** save it and show "Updated".
- **More people, and they do not fit:** keep the original booking. Say "Your driver doesn't have room for 1 more. Ask the coordinator to help." and offer a pre-written WhatsApp message.
- **Changed address or time:** save it and show "Updated".

### 7.5 A driver backs out

- Release their legs to `open` at once, with `released_at` set.
- Put those riders at the top of the board.
- If the driver reduces their seats below what they have taken, ask which riders to release. Never choose silently.
- Do not ask for a reason, and do not use guilt.

### 7.6 Late requests

- The cutoff is a **soft** limit. Nothing is refused until the pickup window ends for `to_church`, or the end of the day for `from_church`.
- Late legs start as `held` and go to the coordinator.

### 7.7 Children

If no adult is travelling, the legs start as `held`. Drivers cannot see them. The coordinator decides, following church policy (section 16).

### 7.8 Sundays and time

- All times are shown in `America/Toronto`. Store timestamps in UTC and handle daylight saving correctly.
- Default service: 10:00 AM. Default pickup window: 9:00 to 10:00 AM. Default cutoff: Saturday 8:00 PM. All adjustable for each Sunday, because some services start at 8:00 AM.
- If the coming Sunday does not exist when someone opens the app, create it from the defaults. A unique constraint on the date must make this safe if two people arrive together.
- Changing a service time must warn the coordinator when existing ready times fall outside the new window.
- The daily job also creates the next Sunday and runs the clean-up in section 11.7.

---

## 8. Matching: zones and landmarks

No maps, coordinates or address lookups.

- **People see landmarks. Zones stay in the background.** Many people do not know where "West End" starts.
- **A landmark is a spot, never a street.** Lansdowne Street crosses much of the city, so use "Lansdowne Place Mall".
- If someone is between two landmarks, the closer one is good enough. Drivers also see the exact address.
- "I'm not sure" is allowed. Those requests show in the coordinator's list with **Set landmark**, and to drivers under "Elsewhere".

### Starter list

**This is a draft.** The coordinator must confirm the names and zones before launch.

| Landmark | Zone |
|---|---|
| Trent University | North |
| Portage Place | North |
| Fleming College (Sutherland Campus) | West |
| Severn Court | West |
| Peterborough Regional Health Centre | West |
| Downtown bus terminal | Downtown |
| Lansdowne Place Mall | South |
| Peterborough Memorial Centre | South |
| Peterborough Lift Lock | East |

Aim for 10 to 12 in total.

### Suggest a driver

A plain scoring function. No AI and no outside service.

First remove any driver who cannot take the leg under section 7.2. Then score:

| Reason | Points |
|---|---|
| Same landmark | 50 |
| Same zone, different landmark | 30 |
| Already taking someone from the same landmark | 20 |
| Has driven this rider before | 15 |
| Already confirmed for this rider's other direction | 15 |
| Fewer rides in the last four Sundays than the average driver | 10 |

Show the top three, with reasons in words: "Same area, 2 seats free, has driven them before". The coordinator always makes the final choice. Break ties by fewest recent rides, then by name.

The "fewer rides" score exists so the same few people are not asked every week.

---

## 9. Notifications and messages

### 9.1 How notifications work

Use the browser's built-in **Web Push**. It is free and needs no outside account. Follow the current Next.js guide for progressive web apps.

- Add a web app manifest, app icons and a small service worker. The service worker handles notifications only. **It must not cache pages**, because they hold personal data.
- **Android and computers:** work in the browser after the person allows them.
- **iPhone and iPad:** need iOS 16.4 or later, **and the person must first add the app to their Home Screen**. This is Apple's rule and cannot be avoided.
- Push is a helper, not a guarantee. Every notification must also be visible inside the app.

### 9.2 Asking people to turn them on

- Never ask on the first screen. Ask right after something useful:
  - Rider, after requesting: "Want to know when you have a driver?"
  - Driver, after approval: "Want to know when someone near you needs a ride?"
  - Coordinator, on the board: "Want to know when something needs you?"
- Show our own explanation first. Open the browser's permission box only after they tap **Turn on**.
- "Not now" hides the question for four weeks.
- On an iPhone, show a short picture guide: tap **Share**, then **Add to Home Screen**, then open the app from the new icon. Show the **Turn on** button only when it is opened from that icon.
- If permission is blocked, explain how to change it in settings. Do not keep asking.
- **Keeping people signed in on iPhone:** the Home Screen app stores its data separately from Safari. Newer iOS versions copy the sign-in cookie when the app is added, but do not depend on it. If the new app does not recognise the person, offer "Enter a code". The already signed-in browser shows a random 6-digit code, valid for 10 minutes and one use, stored as a hash and strictly rate-limited. It links the new app to the same person. Test this on a real iPhone.
- `/me` lists the choices with simple on and off switches.

### 9.3 What we send

| When | To | Text |
|---|---|---|
| Thursday evening | Riders active in the last 8 weeks with no answer yet | Need a ride this Sunday? Tap to answer. |
| Thursday evening | Approved drivers with no answer yet | Can you drive this Sunday? Even one seat helps. |
| New open ride | Available drivers in the same zone with room | 2 people near Trent University need a ride on Sunday. |
| Saturday evening, if rides are open | Approved drivers who are available or have not answered | 3 people still need a ride tomorrow. Can you help? |
| Driver confirmed | Rider | You have a driver for Sunday. Tap for details. |
| Driver backed out | Rider | We're finding you another driver. |
| Driver backed out | Coordinator, and available drivers in the same zone with room | A ride needs a new driver. |
| Coordinator offers a ride | Driver | Could you help with a ride on Sunday? |
| Offer accepted or declined | Coordinator | A driver replied to your offer. |
| Rider changes or cancels | Their driver | A ride has changed. Tap to see. |
| Rider taps **I'm ready** | Their driver | Your rider near Trent University is ready. |
| Driver taps **On my way** | Rider | Your driver is on the way. |
| Late request, or no adult travelling | Coordinator | A request needs your attention. |
| New driver signs up | Coordinator | A new driver is waiting for approval. |
| Driver approved | Driver | You're approved to drive. Thank you! |

**Do not annoy people**

- "New open ride" notices: at most one every three hours for each driver, and count what is open now. "Backed out" notices ignore this limit.
- No notifications between 9:00 PM and 7:00 AM, except to the coordinator, or to a rider or driver about their own ride for that day. Skipped "new open ride" notices are not sent later, because the list is in the app.
- If nobody is available in the same zone, include all available drivers with room.
- Skip people who have answered "Not this week".

**Privacy:** notifications appear on locked screens. Never include a full name, phone number, address, note or private link. A landmark and number of people are fine.

### 9.4 Sending reliably

- Save the ride change first, then send. **A failed notification must never undo or block a ride change.** Send after the response using the framework's supported method.
- The daily job runs in the 22:00 UTC hour, which is early evening in Toronto all year. It works out the Toronto weekday itself: Thursday reminders, Saturday open rides, and the data clean-up every day.
- The job's address checks `CRON_SECRET` and rejects anything else.
- Jobs can run twice. Record each scheduled notice in `notification_log` with a unique key before sending, so nobody gets two.
- When a push service answers 404 or 410, delete that subscription.
- Send to all of a person's devices. Set an expiry so old notices are not delivered after they stop being useful.
- The coordinator sees "Notifications on" or "Not on" beside each person, so they know who needs a WhatsApp message or a call. "On" does not prove a message was read.

### 9.5 WhatsApp as a backup

Use WhatsApp for the weekly group post, for people without notifications, and for private links.

The app **writes** these messages. A person taps **Send** in WhatsApp. Be honest about this in the interface: the button says "Open WhatsApp", never "Sent".

- To a person: `https://wa.me/<digits>?text=<encoded text>`
- To a group: `https://wa.me/?text=<encoded text>`, plus a **Copy** button
- Encode with `encodeURIComponent`.
- Keep all templates in `lib/messages.ts`.

| Message | Sent by | Text |
|---|---|---|
| Share this Sunday | Coordinator to group | Need a ride to church this Sunday, or have an empty seat? Tap here: {link}. Please reply by {cutoff}. |
| Share open rides | Coordinator to group | {n} people still need a ride on Sunday. Even one empty seat helps. If you can drive: {link} |
| Share summary | Coordinator to group | Sunday's rides: {confirmed} confirmed, {open} still need a driver. Drivers, see your riders here: {link} |
| New driver | Driver to coordinator | Hello, this is {name}. I've signed up to drive on {app}. |
| Approved | Coordinator to driver | Hi {name}, you're approved to drive. Thank you! This is your private link, please don't share it: {private link} |
| Offer | Coordinator to driver | Hi {name}, could you help with a ride on Sunday? {people} near {landmark}. Accept or decline here: {link} |
| Introduction | Driver to rider | Hi {rider}, I'm {driver} from {church}. I'll pick you up on Sunday around {time}. I'll call before I leave. |
| On my way | Driver to rider | Hi {rider}, I'm on my way. |

**Group messages must never contain a name, phone number, address or private link.** Write a test for this.

---

## 10. Database

Use UUID primary keys and `created_at` / `updated_at` where useful. Field names below are the intended ones. Types can follow Drizzle conventions.

**`services`**: one row per Sunday
`id`, `service_date` (unique), `service_time`, `pickup_start`, `pickup_end`, `cutoff_at`, `notice`, `is_cancelled`

**`app_settings`**: one row
default service time, pickup window and cutoff

**`landmarks`**
`id`, `name` (unique), `zone` (`north`, `south`, `east`, `west`, `downtown`), `sort_order`, `is_active`

**`people`**: riders and drivers
`id`, `first_name`, `last_name`, `phone_encrypted`, `phone_lookup` (indexed, **not unique**), `address_encrypted`, `landmark_id`, `usual_headcount`, `usual_direction`, `driver_status` (`none`, `pending`, `approved`, `paused`, `declined`), `usual_seats`, `drives_from_landmark_id`, `approved_at`, `link_token_hash` (unique), `consented_at`, `last_active_at`

> Phone is not unique because families share a number.

**`sessions`**
`id`, `token_hash` (unique), `role` (`person`, `coordinator`), `person_id` (null for coordinator), `phone_confirmed`, `expires_at`, `last_used_at`

**`availability`**: a driver's answer for one Sunday
`id`, `service_id`, `person_id`, `is_available`, `seats`, `landmark_id`, `to_church`, `from_church`, `max_trips` (1 or 2)
Unique on `service_id` + `person_id`

**`ride_requests`**
`id`, `service_id`, `person_id`, `headcount`, `ready_from`, `landmark_id`, `address_encrypted`, `car_seat` (`none`, `bringing`, `needed`), `adult_travelling`, `note_encrypted`, `is_late`, `source` (`rider`, `coordinator`), `rider_ready_at`, `cancelled_at`
At most one active request for each person and Sunday (partial unique index), except coordinator-made splits, marked with `split_from_id`

**`ride_legs`**
`id`, `request_id`, `service_id`, `direction` (`to_church`, `from_church`), `status` (`held`, `open`, `offered`, `confirmed`, `picked_up`, `completed`, `cancelled`), `driver_id`, `trip_number`, `confirmed_at`, `released_at`, `details_changed_at`
Unique on `request_id` + `direction`

**`push_subscriptions`**: one row per device
`id`, `session_id` (deleted with its session), `person_id` (null for coordinator), `role`, `endpoint_encrypted`, `endpoint_hash` (unique), `keys_encrypted`, `created_at`, `last_success_at`

**`notification_preferences`**
`person_id` (unique), `weekly_reminder`, `open_rides`, `asked_at`. Notices about a person's own ride have no separate switch.

**`notification_log`**: prevents duplicates and enforces limits
`id`, `person_id`, `kind`, `unique_key` (unique), `created_at`. Never store the text. Delete after 60 days.

**`device_codes`**: for moving to the iPhone Home Screen app
`id`, `person_id`, `code_hash`, `expires_at`, `used_at`

**`audit_log`**
`id`, `actor_role`, `actor_person_id`, `action`, `target_type`, `target_id`, `created_at`
**Never store names, phones, addresses or message text here.**

**`rate_limits`**
`key_hash`, `window_start`, `count`

Also add:

- Check constraints: headcount 1 to 8, seats 1 to 7, trips 1 or 2
- A check that `driver_id` is set for `offered`, `confirmed`, `picked_up` and `completed`, and empty for `open` and `held`
- Indexes on every foreign key, and on `ride_legs (service_id, status)`
- A seed script with **invented** people, using phone numbers of the form `705-555-01xx`. It must refuse to run in production.

**Never put real names, numbers or addresses from the church's WhatsApp group in code, seeds, tests, screenshots or prompts.**

---

## 11. Security and privacy

The app holds names, phone numbers, home addresses, and when people are away from home. Treat this section as required, not optional.

### 11.1 Who can see what

| Information | Rider | Driver, not taken | Driver, confirmed | Coordinator |
|---|---|---|---|---|
| Address, landmark, headcount, direction, time, car seat | Own | Yes, if approved | Yes | Yes |
| Rider's name, phone, note | Own | **No** | Yes | Yes |
| Driver's first name and phone | Once confirmed | n/a | Own | Yes |
| Other riders or drivers | **No** | Open rides only | Open rides and own riders | Yes |

- **Pending, declined and paused drivers see no addresses at all.** Since every approved driver sees addresses, the coordinator's approval is the main safeguard. Never approve automatically.
- Once a ride is taken, it leaves the other drivers' lists.
- Drivers see addresses for the coming Sunday only. Access ends **24 hours after the service**.
- A driver who releases a ride, or whose rider cancels, immediately loses the name, phone and note.

### 11.2 Data access

- Put every database read and write in server-only files.
- Each function takes the current session and checks permission **itself**. Do not rely on a page, layout or `proxy.ts` having checked.
- Treat every Server Action as a public endpoint: check session, role, ownership and input each time.
- Return only the fields the screen needs. Never pass a full database row to a Client Component.
- If someone requests a record that is not theirs, answer "not found", the same as if it did not exist.

### 11.3 Private links

- Generate at least 32 random bytes with Node's `crypto`. Store only a SHA-256 hash.
- Format: `https://<app>/go#<token>`. The token sits **after the `#`**, so browsers do not send it to the server in the address, and it stays out of server logs and link previews.
- The `/go` page reads the token, removes it from the address bar immediately, and sends it in a POST. The server checks it, creates a session and sends the person on.
- **Opening a link by itself must never change a ride.** WhatsApp and other apps open links to build previews.
- A link works until it is replaced, so an old WhatsApp message still helps. The coordinator can replace it at any time.
- Because only the hash is stored, a link is shown once, when created.

**Extra step for drivers:** on a new device, a driver opening their link enters the last four digits of their phone number before seeing any ride or address. Allow five tries, then require a new link. This limits the harm if a link is forwarded by mistake.

### 11.4 Sessions

- Random session token in a cookie, with only its hash in the database.
- Cookie: `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`. Use a separate development-only name if local HTTP needs it.
- Riders and drivers: 180 days, extended on use. Coordinator: 12 hours.
- Pausing, removing or relinking a person ends their sessions and notifications immediately and releases a paused driver's upcoming rides.

### 11.5 Coordinator login

- One strong shared password of at least 8 characters (18.6). Store only a scrypt hash, compared in constant time.
- Limit attempts by address and overall. Use growing delays rather than a permanent lockout, so nobody can lock the coordinator out on a Sunday.
- **Sign out all coordinator devices** button.
- Changing the password hash must invalidate existing coordinator sessions.
- Known trade-off: with one shared login, the audit log cannot show which coordinator acted. Accepted for version 1.

### 11.6 Input, abuse and identity

- Validate all input on the server with Zod, including lengths. Normalise phones to international format. Default to +1, but accept other country codes, because some members use overseas numbers.
- Rate-limit request forms, sign-ups, link checks and logins using the `rate_limits` table. Store hashed keys, not raw IP addresses. Allow for many people sharing church Wi-Fi.
- Add a hidden honeypot field to public forms.
- **Never recognise someone from a typed phone number alone.** Do not reveal "you're already registered", do not prefill, and do not change the existing record. Create a new record and show the coordinator "Possible duplicate".
- Treat push subscriptions as untrusted input. The server later sends requests to the address inside, so accept only `https` addresses on the known push services of Google, Mozilla, Apple and Microsoft.
- Rely on React's escaping. Never use `dangerouslySetInnerHTML`.

### 11.7 Storing and deleting

- Encrypt phone, address, notes and push subscription details in the app with AES-256-GCM, using a fresh random IV each time. Store a key version with each value so keys can be rotated.
- Find duplicates with an HMAC of the normalised phone (`phone_lookup`), using the separate key.
- **30 days after a service:** erase address and note from its requests. Keep only what the counts and scores need.
- **After 12 months without activity:** delete the person's contact details.
- **Delete my information** on `/me`: cancel upcoming rides, end sessions, erase personal details. Keep anonymous counts only.
- The clean-up runs in the daily job, and as a backup when a new Sunday is created. It must be safe to run twice.

### 11.8 Headers, caching and logs

- Strict Content Security Policy, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, frame blocking, HSTS, and a Permissions Policy that turns off camera, microphone and location.
- `Cache-Control: private, no-store` on every page with personal data.
- `noindex` across the site.
- No analytics or third-party scripts. Self-host fonts through `next/font`.
- Never log form contents, tokens, phones, addresses or message text. Show people a friendly error with a short reference code.

### 11.9 Environments and recovery

- Preview deployments use a separate Neon branch with invented data, never production data.
- Neon's free plan keeps only a short restore history. Document how to take an encrypted backup before each migration and once a month, and where to keep it.
- Run a dependency audit before each release. Commit the lockfile. Never commit `.env` files.

### 11.10 Privacy page

Write it in plain words: what we collect, why, who sees it, how long we keep it, how to delete it, and who to contact. No legal jargon.

---

## 12. Design

### Feel

Modern, calm and friendly. It should feel like a well-made consumer app, not a church form or an admin template. Confident type, generous space, one strong colour, and very few boxes inside boxes.

**Signature element: seats.** Show capacity as a row of small rounded seat shapes, filled for people and outlined for empty. Use the same component on driver cards, the board and seat pickers. An empty seat is what this app is about, so let that carry the personality and keep everything else quiet.

### Colour

| Token | Value | Use |
|---|---|---|
| `ink` | `#10203A` | Main text |
| `ink-soft` | `#4A5A73` | Secondary text |
| `canvas` | `#F5F7FA` | Page background |
| `surface` | `#FFFFFF` | Cards |
| `line` | `#D9E0EA` | Dividers |
| `primary` | `#1D4ED8` | Main buttons, links, filled seats |
| `primary-soft` | `#E6EDFF` | Selected options |
| `sun` | `#FFC145` | Small highlights with ink text, never as text |
| `success` | `#13734B` | Confirmed |
| `warning` | `#8F5200` | Waiting, late |
| `danger` | `#B42318` | Backed out, cancel |

- Check all text against WCAG AA contrast.
- Never show a status by colour alone. Always include words.
- Light mode only for version 1.
- If the church has brand colours, replace `primary` and recheck contrast.

### Type and spacing

- One family: **Figtree**, through `next/font`.
- Body text 17 or 18px. Never smaller than 14px. Inputs at least 16px, so iPhones do not zoom in.
- Clear jump between page heading (28 to 32px, bold) and body.
- Spacing on a 4px scale. Card radius 16px, control radius 12px.
- Shadows only for things that float above the page.

### Interaction

- Design at 375px wide first. The board then expands to columns on a laptop.
- Tap targets at least 48px high. Put the main action within thumb reach.
- Show a response within 100ms: pressed state, then progress. Prevent double submission.
- Do not show a ride as taken until the server confirms it.
- Offer **Undo** where it is safe. Use a confirmation step for cancelling, releasing all rides and deleting.
- Use skeletons that match the final layout.
- Motion of 150 to 200ms, only to explain a change. Respect reduced-motion settings.

### Words

- Short, warm and specific. Reading level around Grade 6.
- Buttons say what happens: "Take this ride", not "Submit".
- Errors say how to fix the problem: "Enter a 10-digit phone number".
- Use "driver", "rider", "pickup" and "ride home". Avoid "leg", "request ID", "assignment" and "zone" in the interface.
- **No emojis.** Use one simple line-icon set, always with a label.

### Accessibility

- Meet WCAG 2.2 AA.
- Real labels on every field, visible focus, full keyboard use and sensible heading order.
- Announce errors and status changes to screen readers.
- Must work at 200% zoom and with large phone text.

---

## 13. Project structure and code standards

Keep it flat. Do not add layers such as repositories, services or factories.

```
church-rides/
  app/
    page.tsx              # Home
    layout.tsx
    globals.css           # Design tokens
    ride/page.tsx
    drive/page.tsx
    go/page.tsx
    me/page.tsx
    privacy/page.tsx
    manifest.ts           # App name and icons for the Home Screen
    api/daily/route.ts    # Daily job: reminders and clean-up
    board/
      page.tsx
      login/page.tsx
      people/page.tsx
      settings/page.tsx
  actions/                # Server Actions, one file per user type
    rider.ts
    driver.ts
    coordinator.ts
  components/             # Flat folder, no nesting
  lib/
    schema.ts             # Database tables
    db.ts                 # Database connection
    auth.ts               # Sessions, links, permission checks
    crypto.ts             # Encryption and hashing
    rides.ts              # Section 7 rules
    matching.ts           # Section 8 scoring
    messages.ts           # Section 9 wording
    push.ts               # Sending notifications
    service-worker.js     # Shows notifications, caches nothing
    validation.ts         # Zod schemas
    dates.ts              # Toronto time helpers
    env.ts                # Environment variable checks
  scripts/                # Seed, password hash and notification keys
  tests/
  drizzle/                # Generated migrations
  proxy.ts                # Security headers and simple redirects
  SPEC.md
  CLAUDE.md
  README.md
```

### Standards

- **Comments should teach.** Start each file with a short note on what it does and why it exists. Document every exported function. Explain *why* at each security check, transaction and business rule. Do not narrate obvious lines.
- Clear, full names. Small functions with one job.
- No `any`. No unexplained type assertions.
- Prefer Server Components. Use Client Components only for real interaction.
- Return expected failures as typed results. Throw only for unexpected ones.
- Add a dependency only when it clearly saves effort, and say why.
- ESLint, Prettier and a strict type check must pass.
- Small commits with clear messages.

### `CLAUDE.md`

Create this file in Phase 0:

```markdown
# RHP Rides

Read SPEC.md before any work. It is the source of truth.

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

## Never
- Add a paid or third-party service, map, SMS, analytics or emoji.
- Log or commit personal data or secrets.
- Show a rider's name, phone or note to a driver who has not taken the
  ride, or any address to someone who is not an approved driver.
- Put a phone number, full address or private link in a notification.

## Before saying a phase is done
Run lint, type check, tests and build. Report the real results,
including anything that failed or was not checked.
```

---

## 14. Testing

### Unit tests (Vitest)

- Every allowed and forbidden ride status change
- Seat counts by direction and trip, including offers
- Suggestion filters, scores and ties
- Dates across both daylight-saving changes, and either side of the cutoff
- Phone normalising, encryption round trip, and failure when encrypted data is altered
- Group messages and notifications contain no phone, address, note or private link
- Notification limits, quiet hours and who receives each one
- The daily job on each weekday, run twice, sends each notice once

### Database tests (against a test Neon branch or local Postgres)

- Two drivers take the same ride at the same moment: exactly one succeeds
- One driver takes two rides at the same moment that together exceed their seats: only one succeeds
- Two visitors create the same Sunday at once: one row results

### Permission tests

For every action, try it as: signed out, a different rider, a pending driver, a paused driver, an approved driver who has not taken the ride, and the coordinator. Check the **data returned**, not only what the screen shows.

### Browser tests (Playwright, phone size)

1. New rider requests a ride
2. Returning rider repeats in one tap
3. Driver signs up, is approved, says yes, and takes a ride
4. Rider sees the driver, and the driver now sees the rider's name and phone
5. Driver backs out, and the rider appears at the top of the board
6. Late request reaches the coordinator, who offers it and the driver accepts
7. A person deletes their information
8. A failed notification does not stop a driver taking a ride

### On real phones

Test notifications on at least one Android phone and one iPhone: turning on, receiving while locked, tapping to the right page, turning off, and staying signed in after adding to the iPhone Home Screen.

### With real people

Before launch, watch at least two riders (one older or less confident with phones), two drivers and the coordinator use it **without help**. Write down where they hesitate, and fix that first.

Targets:

- New rider finishes in under 90 seconds
- Returning rider in under 10 seconds
- Coordinator can name what needs attention within 5 seconds

---

## 15. Build phases

Each phase ends with something that works. Stop for review after each.

### Phase 0: Foundation

Project setup, tooling, `CLAUDE.md`, environment checks, database schema and migration, seed data, design tokens, core components (button, field, choice, seats, status, card), security headers.

**Done when:** the app runs locally, the seed works, the component preview looks right at 375px, and all checks pass.

### Phase 1: Riders and basic board

Rider form, remembered phone, repeat, edit, cancel and status page. Coordinator login. Board with the list of requests, plus **Add a request**. Sunday settings and landmarks.

**Done when:** a new rider can request on a real phone, a returning rider can repeat in one tap, late requests are held, and only the coordinator can see everyone.

### Phase 2: Drivers

Sign-up, approval, private links, availability, taking, releasing, offers, seats, and pickup and drop-off progress.

**Done when:** browser tests 3 to 6 pass, and so do both simultaneous-tap tests.

### Phase 3: Notifications

Manifest, icons, service worker, permission screens, iPhone guide and sign-in code, all events in section 9.3, limits, preferences, and the daily job.

**Done when:** the real-phone checks pass on Android and iPhone, and the app works fully with notifications off.

### Phase 4: Coordinator tools

"Needs you" list, suggestions, moving riders, sharing messages, merging duplicates and careful refreshing.

**Done when:** the coordinator can clear a seeded Sunday of 15 requests and 7 drivers in under 10 minutes on a phone.

### Phase 5: Security and polish

Data clean-up, delete my information, privacy page, full permission tests, accessibility check, loading, empty and error states, and backup instructions. Review the whole app against section 11 line by line.

**Done when:** every item in section 11 is marked done with evidence, or listed as an open risk.

### Phase 6: Launch

1. Coordinator confirms landmarks, times and church policies.
2. Invite and approve the current drivers first.
3. Run beside WhatsApp for two Sundays. WhatsApp stays the backup.
4. Help regular riders and drivers turn on notifications after church. iPhone users will need the most help.
5. Fix what people struggled with.
6. Then invite the wider church to offer seats.

### Later ideas

"Request a Ride" link on the church website, midweek services, French or Yoruba text, a private thank-you summary for drivers, individual coordinator logins.

---

## 16. Decisions for the church

These need an answer from church leadership before launch. They do not block building.

1. **Approving drivers:** what does the coordinator check, and how?
2. **Children:** can anyone under 18 ride without a parent or guardian? Until decided, these go to the coordinator.
3. **Insurance:** volunteer drivers should confirm with their own insurer that giving church rides is covered.
4. **Landmarks:** confirm the list and zones in section 8.
5. **Normal times:** confirm service time, pickup window and cutoff.
6. **Privacy contact:** who answers questions about people's information?
7. **Ownership:** who holds the Vercel, Neon and password-manager accounts if the developer is away?

---

## 17. First prompt for Claude Code

```text
Read SPEC.md in full. It is the source of truth for this project.

Do not write any code yet. First:

1. Summarise the app in five sentences, so I can check you understood it.
2. List anything in the spec that is unclear, contradictory or risky.
3. Check the current official docs for Next.js, Drizzle and Neon, and tell me
   which versions you will use and anything that affects the spec.
4. Give me a detailed plan for Phase 0 only: files, database tables,
   components, commands and how you will check it works.

Then wait for my approval. After I approve, build Phase 0, run every check,
show me the results and stop.

Keep the structure flat, and make the code clean and well explained.
```

---

## 18. Approved changes

Approved by the owner on 22 December 2026. Section 18.5 was added on 23 December 2026, when the owner asked for a quieter look, section 18.6 when the owner approved the Phase 1 plan, section 18.7 when the owner approved the Phase 2 plan, and section 18.8 when the owner approved the Phase 3 plan. Where this section differs from an earlier one, this section wins.

### 18.1 Database (section 10)

1. New table **`rider_skips`** (`service_id`, `person_id`, unique together) records a rider's "Not this week".
2. `ride_legs` gains **`on_my_way_at`**, so "On my way" is visible in the app as well as sent.
3. **`rider_ready_at` moves** from `ride_requests` to `ride_legs`, because each direction can have a different driver.
4. The unique rule on `ride_legs` (`request_id` + `direction`) **ignores cancelled legs**, so someone can cancel only their ride home and ask again.
5. `sessions` gains **`password_fingerprint`** for coordinators. Changing the password ends their sessions.
6. `people` gains **`link_failed_attempts`** for the "five tries, then a new link" rule.
7. Personal fields on `people` can be empty, and **`erased_at`** marks a deleted person whose anonymous counts are kept.

### 18.2 Tools (section 5)

- The database driver is **`pg`** with `attachDatabasePool`, which Neon now recommends on Vercel. It supports the transactions in section 7.3.
- TypeScript 6 and ESLint 9 until the lint plugins support newer versions. Drizzle 0.45 until version 1.0 is final.
- Cache Components stays off, because it does not work with the strict Content Security Policy.

### 18.3 Risks

- **Coordinator's number:** `COORDINATOR_WHATSAPP` stays on the server. **Contact the coordinator** appears only to people with a session. The public "Used this before on another phone?" help says to ask the coordinator at church or in the WhatsApp group, and shows no number.
- **Where data is kept:** Neon has no Canadian region. Use AWS US East (N. Virginia). The privacy page (11.10) must say, in plain words, that information is stored in the United States.
- **Database allowance:** set Neon's maximum compute size to 0.25 CU, so that it cannot scale up and use the free hours faster.
- **Vercel's free plan** allows personal or non-commercial use. The owner confirms with Vercel, before launch, that a free church app qualifies.
- **Borders:** a new colour, `line-strong`, is used for input borders and empty seats, which need 3:1 contrast. Its value is now in 18.5. `line` is for dividers only.
- **Addresses:** no change. Approved drivers see full addresses, as in section 11.1. The owner confirmed that driver vetting is strong enough for this.

### 18.4 Still to decide

Nothing. Both questions that were here are answered in 18.8.

### 18.5 Design direction (section 12)

Modern and minimal, after Ellie's Diner (plain black on white, lots of space) and Wealthsimple (warm off-white, medium weights, fully rounded buttons, rows with hairlines). This replaces "confident type" and "one strong colour" in section 12. Its rules on interaction, words and accessibility still stand.

| Token | Value | Use |
|---|---|---|
| `ink` | `#1B1C1E` | Main text |
| `ink-soft` | `#5F6066` | Secondary text |
| `canvas` | `#F6F6F4` | Page background |
| `surface` | `#FFFFFF` | Cards and fields |
| `line` | `#E5E5E1` | Hairlines, unavailable buttons |
| `line-strong` | `#83848A` | Field borders, empty seats |
| `primary` | `#1B1C1E` | Main buttons, filled seats |
| `success` | `#1A7A50` | Confirmed |
| `warning` | `#96590A` | Waiting, late |
| `danger` | `#B3362A` | Backed out, cancel, errors |

- `sun` and `primary-soft` are gone.
- **Colour only carries meaning.** A status is an ink sentence with a small coloured icon.
- **Two weights:** regular and medium. No bold. Page headings are 28px and card headings 19px.
- **One filled button per screen.** Others are outlined or plain text. Cancelling is outlined in red.
- **Rows with hairlines** instead of a box around each choice. Cards have no border and a 20px radius.
- **Seats** are small car seats seen from the side, with a headrest: near-black for people, outlined for empty. Always beside words such as "1 seat free".

### 18.6 Phase 1 decisions

1. **Shared phones (6.1):** a phone remembers up to four people. "Not Ada?" opens a list of first names to choose from. **Sign out of this phone** forgets one person.
2. **"Yes, same as usual" (6.2)** repeats last time's answers, including whether an adult is travelling, and shows them first: "2 people, adult travelling, near Trent University, both ways". It does not repeat the note.
3. **No adult travelling (7.4):** if a rider later says that no adult is travelling, the ride always goes back to the coordinator (`held`), even if a driver had taken it. Saying "yes" again does not skip the coordinator. The rider sees "We have your request. The coordinator will contact you."
4. **Cancelling a Sunday** warns the coordinator, then cancels all its rides. Riders see it in the app, and the board lists who to call.
5. **Requests the coordinator adds** after the cutoff open to drivers straight away. They are still held if no adult is travelling.
6. **Privacy page (11.10)** is written. The church must still name a contact, and its promises about deletion depend on Phase 5, so the app must not launch before that.
7. **"This Sunday"** moves on at midnight at the end of Sunday, Toronto time.
8. **Local database:** `npm run db:up` uses the Postgres already installed on the computer, on port 5433 with its own data folder. Docker is not needed.

9. **Coordinator password (11):** at least 8 characters instead of 16, at the owner's request on 23 December 2026.

Also added:

- **Pages (9):** `/switch`, `/board/add` and `/board/request/[id]`.
- **Database (10):** `services.cancelled_at`, to know who still needs telling, and `rate_limits.last_attempt_at`, for the growing password delay.
- **Password tries (11):** from the fifth wrong try, a connection waits 10 seconds, growing to 5 minutes. After 20 wrong tries overall, every connection that has already got it wrong waits at least 30 seconds. A correct first try never waits, so nobody can lock the coordinator out.
- **New requests:** at most 40 an hour from one connection, enough for everyone on the church's Wi-Fi.

### 18.7 Phase 2 decisions

1. **Proving who a driver is (11.6):** a phone shows drivers' rides and addresses only after it has opened the private link sent to that driver's number. This is one extra tap, once per phone. It protects addresses when someone signs up with another person's name and number. Approving a driver signs nobody out. Replacing a link signs out every phone that person uses.
2. **No adult travelling (7.4):** the coordinator can only offer this ride to one chosen driver. There is no **Open to drivers**. If that driver declines, backs out or is taken off, the ride goes back to the coordinator (`held`) and never to the open list.
3. **Pausing, declining or removing a driver (11):** they lose their coming rides and all addresses at once, but stay signed in, because they may also be a rider. Their rides go back to be filled.
4. **Rider details (11.1):** drivers lose names, phones, addresses and notes at midnight at the end of Sunday, Toronto time, instead of 24 hours after the service.
5. **Answers by phone:** the coordinator can record whether a driver can drive, and can mark a ride as already agreed, which confirms it straight away.
6. **Two trips:** a ride goes into the first trip with room for the whole group. The driver can move it to the other trip.
7. **Undo (7.1):** a driver can undo **On my way**, **Picked up** and **Dropped off** on the same day. Past confirmed rides that nobody finished count as completed. The coordinator can also withdraw an offer or take a driver off a ride.
8. **Opening a link (6.1)** shows "Continue as Ben" first. Nobody is signed in, and no ride changes, until they tap it.
9. **After the trip to church (6.3):** a finished ride says "You've arrived" while another ride is still to come, and "See you next Sunday" once there is none.
10. **Riding and driving on one Sunday (3, 7):** allowed, but not for the same way. Someone can ride to church and drive others home. A driver who asked for a ride that way is offered to cancel it when they say they can drive. A rider who is driving that way must change their driving answer first. The coordinator meets the same rule.

Also added:

- **Pages (9):** `/go`, where private links open, and `/board/people/[id]`. The secret part of a link comes after `#`, so browsers never send it to the server in an address.
- **Database (10):** `people.driver_agreed_at`, when a driver ticked the three promises. `ride_legs.offer_declined_at` and `ride_legs.last_driver_id`, so the board can say who declined or lost a ride.
- **Limits (11):** from one connection in an hour, at most 60 tries at opening links and 20 driver sign-ups.
- **Phase 4 still has** suggestions with scores, moving riders between cars, splitting large groups, merging duplicates, group messages and automatic refresh.

### 18.8 Phase 3 decisions

1. **Late-night notices about someone's own ride (9.3):** held until about 7 AM, then sent only if still true. On the Sunday itself they are sent from 6 AM until midnight.
2. **A driver backs out early on Sunday:** other drivers are told from 6 AM.
3. **Scheduled notices (9.4)** use Vercel Schedules at 6 PM and 7 AM, Toronto time, each up to 15 minutes late on the free plan. Schedules is in beta. `/api/daily` works out from the clock what is due, so it also works with Vercel Cron Jobs at 22:00 and 12:00 UTC.
4. **Shared phones:** each person turns notices on for themselves. When a phone is shared, each notice starts with who it is for. Tapping one opens the app as that person.
5. **The coordinator's device:** signing in still lasts 12 hours, but notices keep coming until someone signs out, the password changes, or 60 days pass without signing in there. Opening one still needs the password. Clean-up in Phase 5 must keep those expired session rows.
6. **The coordinator at night:** problems with this Sunday's rides come at any hour. New driver sign-ups wait until morning.
7. **Added to the table in 9.3:** riders and drivers hear when the coordinator cancels this Sunday or changes its times. A driver hears when the coordinator puts a ride in their car or takes one out.
8. **Testing on real phones** uses a private site on free Vercel and Neon plans, with invented data only.
9. **The coordinator may also drive on the same device,** with both kinds of notice. When a device has both, the coordinator's start with "Coordinator".
10. **Links between the two:** the home page shows "Open the board" only while that device is signed in as coordinator. The board shows "My driving" when the person using that device drives.

Also added:

- **How it decides:** after any change, the app compares how this Sunday stands with what people have already been told, and sends the difference (`lib/news.ts`, with the rules in `lib/notices.ts`). The morning run does the same, which is how held notices go out.
- **A driver who gave a ride back,** or turned it down, is not asked to take it again. Neither is anyone told about a change they made themselves.
- **Saturday's reminder** skips drivers whose car is already full.
- **Pages (9):** `/code`, to show or type the six-digit code, and `/open`, where notices lead.
- **Database (10):** one `push_subscriptions` row for each signed-in person on each device. `ride_legs.offered_at` and `by_coordinator`, `services.times_changed_at`, and `device_codes.phone_confirmed`.
- **Codes (9.2):** drivers also type the last four digits of their number, and one wrong answer ends the code. At most 20 tries an hour from one connection and 100 from everywhere.
