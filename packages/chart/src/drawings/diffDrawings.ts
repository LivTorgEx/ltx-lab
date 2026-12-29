import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";

/** A drawing the diff compares (a saved drawing). */
type DiffedDrawing = JsonObject & {
  id: string;
  tool: string;
  updatedAt: number;
};

/** How the drawn overlays change to show `next`. */
export type DrawingsDiff<Drawn extends DiffedDrawing> = {
  /** New drawings, and drawings whose tool or pane changed (also in `remove`). */
  create: Drawn[];
  /** Drawings whose points, lock, properties or other fields changed. */
  update: Drawn[];
  /** Ids no longer drawn. */
  remove: string[];
};

function sameJson(
  left: JsonValue | undefined,
  right: JsonValue | undefined
): boolean {
  if (left === right) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameJson(value, right[index]))
    );
  }
  const leftObject = jsonObject(left);
  const rightObject = jsonObject(right);
  if (leftObject === null || rightObject === null) {
    return false;
  }
  const keys = Object.keys(leftObject);
  return (
    keys.length === Object.keys(rightObject).length &&
    keys.every((key) => sameJson(leftObject[key], rightObject[key]))
  );
}

/** Every field but the change time is the same. */
function sameExceptChangeTime(
  left: DiffedDrawing,
  right: DiffedDrawing
): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  keys.delete("updatedAt");
  return [...keys].every((key) => sameJson(left[key], right[key]));
}

/**
 * Compares the drawn drawings with a loaded list by id, so a reload touches only what
 * changed and never clears the whole group (an overlay in progress or a selection stays).
 * A drawing whose tool or pane changed is created again.
 */
export function diffDrawings<Drawn extends DiffedDrawing>(
  current: ReadonlyMap<string, Drawn>,
  next: readonly Drawn[]
): DrawingsDiff<Drawn> {
  const diff: DrawingsDiff<Drawn> = { create: [], update: [], remove: [] };
  const nextIds = new Set<string>();

  next.forEach((drawing) => {
    nextIds.add(drawing.id);
    const drawn = current.get(drawing.id);
    if (drawn === undefined) {
      diff.create.push(drawing);
    } else if (
      drawn.tool !== drawing.tool ||
      !sameJson(drawn["pane"], drawing["pane"])
    ) {
      diff.remove.push(drawing.id);
      diff.create.push(drawing);
    } else if (!sameExceptChangeTime(drawn, drawing)) {
      diff.update.push(drawing);
    }
  });

  current.forEach((_drawing, id) => {
    if (!nextIds.has(id)) {
      diff.remove.push(id);
    }
  });

  return diff;
}
