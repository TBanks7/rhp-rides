/** Shortcuts for reading the invented Sunday, shared by the driver tests. */
import { eq, sql } from "drizzle-orm";
import type { CoordinatorViewer, PersonViewer } from "@/lib/auth";
import type { Database } from "@/lib/db";
import { changeRequest } from "@/lib/requests";
import { answersOf, getMyRequest } from "@/lib/rider";
import { landmarks, people, rideLegs } from "@/lib/schema";
import { getThisSunday } from "@/lib/sundays";
import type { AvailabilityInput, RideInput } from "@/lib/validation";

export const coordinator: CoordinatorViewer = { role: "coordinator", sessionId: "test" };

/** Takes a function because the database only exists once the tests have started. */
export function shortcuts(getDb: () => Database) {
  const personNamed = async (firstName: string) => {
    const [person] = await getDb().select().from(people).where(eq(people.firstName, firstName));
    if (!person) throw new Error(`No ${firstName}`);
    return person;
  };
  const viewerFor = async (firstName: string): Promise<PersonViewer> => ({
    role: "person",
    personId: (await personNamed(firstName)).id,
    sessionId: "test",
    isLinked: true,
  });
  const requestOf = async (firstName: string) =>
    (await getMyRequest(await viewerFor(firstName), await getThisSunday()))!.id;
  const legsOf = async (firstName: string) => {
    const legs = await getDb()
      .select()
      .from(rideLegs)
      .where(eq(rideLegs.requestId, await requestOf(firstName)));
    return Object.fromEntries(legs.map((leg) => [leg.direction, leg]));
  };
  const statusesOf = async (firstName: string) =>
    Object.values(await legsOf(firstName))
      .map((leg) => leg.status)
      .sort();
  const landmarkId = async (name: string) =>
    (await getDb().select().from(landmarks)).find((landmark) => landmark.name === name)!.id;
  const yes = async (change: Partial<AvailabilityInput> = {}): Promise<AvailabilityInput> => ({
    seats: 4,
    landmarkId: await landmarkId("Trent University"),
    toChurch: true,
    fromChurch: true,
    twoTrips: false,
    ...change,
  });
  /** Changes one thing about a rider's request, as the rider. */
  async function change(firstName: string, input: Partial<RideInput>) {
    const viewer = await viewerFor(firstName);
    const id = await requestOf(firstName);
    const answers = (await answersOf(viewer, id))!;
    return changeRequest(viewer, id, await getThisSunday(), { ...answers, ...input });
  }

  return { personNamed, viewerFor, requestOf, legsOf, statusesOf, landmarkId, yes, change };
}

/** The whole database as text, to prove that nothing changed. Attempt counts may. */
export async function everythingIn(db: Database) {
  const { rows } = await db.execute<{ table_name: string }>(
    sql`select table_name from information_schema.tables where table_schema = 'public' and table_name not in ('rate_limits', 'sessions') order by 1`,
  );
  const contents = [];
  for (const { table_name } of rows) {
    const found = await db.execute(
      sql`select coalesce(json_agg(t order by t::text), '[]')::text as data from ${sql.identifier(table_name)} t`,
    );
    contents.push(table_name, found.rows[0]?.data);
  }
  return contents.join("\n");
}
