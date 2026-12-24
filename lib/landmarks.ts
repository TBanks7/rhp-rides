/** Landmarks: the well-known spots people choose instead of a map. */
import "server-only";
import { asc, count, eq, max } from "drizzle-orm";
import { requireCoordinator, type Viewer } from "./auth";
import { getDb, isUniqueViolation } from "./db";
import { auditLog, landmarks, type zone } from "./schema";

type Zone = (typeof zone.enumValues)[number];

/** SPEC.md section 8. A draft: the coordinator must confirm names and zones before launch. */
export const STARTER_LANDMARKS: [name: string, zone: Zone][] = [
  ["Trent University", "north"],
  ["Portage Place", "north"],
  ["Fleming College (Sutherland Campus)", "west"],
  ["Severn Court", "west"],
  ["Peterborough Regional Health Centre", "west"],
  ["Downtown bus terminal", "downtown"],
  ["Lansdowne Place Mall", "south"],
  ["Peterborough Memorial Centre", "south"],
  ["Peterborough Lift Lock", "east"],
];

export type LandmarkChoice = { id: string; name: string };

/** The names on the public form. Zones stay behind the scenes. */
export function listLandmarks(): Promise<LandmarkChoice[]> {
  return getDb()
    .select({ id: landmarks.id, name: landmarks.name })
    .from(landmarks)
    .where(eq(landmarks.isActive, true))
    .orderBy(asc(landmarks.sortOrder), asc(landmarks.name));
}

/** Everything, including hidden ones, for the settings page. */
export async function listAllLandmarks(viewer: Viewer) {
  requireCoordinator(viewer);
  return getDb()
    .select({
      id: landmarks.id,
      name: landmarks.name,
      zone: landmarks.zone,
      isActive: landmarks.isActive,
    })
    .from(landmarks)
    .orderBy(asc(landmarks.sortOrder), asc(landmarks.name));
}

const record = (action: string, targetId?: string) =>
  getDb()
    .insert(auditLog)
    .values({ actorRole: "coordinator", action, targetType: "landmark", targetId });

/** Adds a landmark at the end, or changes one. Returns false when the name is taken. */
export async function saveLandmark(
  viewer: Viewer,
  id: string | null,
  input: { name: string; zone: Zone },
): Promise<boolean> {
  requireCoordinator(viewer);
  const db = getDb();
  try {
    if (id) {
      await db.update(landmarks).set(input).where(eq(landmarks.id, id));
    } else {
      const [last] = await db.select({ order: max(landmarks.sortOrder) }).from(landmarks);
      await db.insert(landmarks).values({ ...input, sortOrder: (last?.order ?? -1) + 1 });
    }
  } catch (error) {
    if (isUniqueViolation(error, "landmarks_name_unique")) return false;
    throw error;
  }
  await record(id ? "landmark_changed" : "landmark_added", id ?? undefined);
  return true;
}

/** Hidden landmarks leave the forms but stay on past requests, so none is ever deleted. */
export async function setLandmarkShown(viewer: Viewer, id: string, isActive: boolean) {
  requireCoordinator(viewer);
  await getDb().update(landmarks).set({ isActive }).where(eq(landmarks.id, id));
  await record(isActive ? "landmark_shown" : "landmark_hidden", id);
}

/** Moves a landmark one place up or down the list. */
export async function moveLandmark(viewer: Viewer, id: string, step: -1 | 1) {
  requireCoordinator(viewer);
  await getDb().transaction(async (tx) => {
    const rows = await tx
      .select({ id: landmarks.id })
      .from(landmarks)
      .orderBy(asc(landmarks.sortOrder), asc(landmarks.name))
      .for("update");
    const from = rows.findIndex((row) => row.id === id);
    const moved = rows[from];
    const other = rows[from + step];
    if (!moved || !other) return;
    rows[from] = other;
    rows[from + step] = moved;
    // Numbering them all again also repairs any two that share a number.
    for (const [sortOrder, row] of rows.entries()) {
      await tx.update(landmarks).set({ sortOrder }).where(eq(landmarks.id, row.id));
    }
  });
}

/** Fills an empty list, so a new site is not started from nothing. */
export async function addStarterLandmarks(viewer: Viewer) {
  requireCoordinator(viewer);
  const [existing] = await getDb().select({ total: count() }).from(landmarks);
  if (existing?.total) return;
  await getDb()
    .insert(landmarks)
    .values(STARTER_LANDMARKS.map(([name, zone], sortOrder) => ({ name, zone, sortOrder })))
    .onConflictDoNothing();
  await record("starter_landmarks_added");
}
