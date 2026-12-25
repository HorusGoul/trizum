import { set, unset } from "@opentf/std";
import type { DiffResult } from "@opentf/obj-diff";

export function patchMutate<T>(obj: T, patches: DiffResult[]) {
  for (const p of patches) {
    if (p.t === 1 || p.t === 2) {
      set(obj, p.p, p.v);
    }
  }

  // Deleting a list item shifts the ones after it, and a diff lists deletions in
  // ascending order with the original indexes. Remove them from the end.
  const deletions = patches.filter((p) => p.t === 0).reverse();

  for (const p of deletions) {
    unset(obj, p.p);
  }
}
