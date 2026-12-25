import { trackUntouchedValues } from "./trackUntouchedValues.ts";
import { describe, expect, test } from "vite-plus/test";
import { Repo } from "@automerge/automerge-repo";
import { FormApi } from "@tanstack/react-form";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import type { PaymentMethods } from "#src/models/paymentMethod.ts";
import type { PartyParticipantsFormValues } from "./types.ts";
import { createPartyHelperFactory } from "#src/hooks/useParty.ts";
import { getParticipantChanges, toPartyParticipantRecord } from "./toPartyParticipantRecord.js";

describe("toPartyParticipantRecord", () => {
  test.each<{ label: string; paymentMethods?: PaymentMethods }>([
    { label: "legacy participant without payment methods" },
    { label: "explicitly empty payment methods", paymentMethods: {} },
    {
      label: "configured payment methods",
      paymentMethods: { paypal: "https://paypal.me/Alice123", other: "Wise: alice@example.com" },
    },
  ])("saves participant form edits with $label back to Automerge", async ({ paymentMethods }) => {
    const repo = new Repo({ network: [] });
    const alice: PartyParticipant = { id: "alice", name: "Alice", phone: "+34612345678" };

    if (paymentMethods !== undefined) alice.paymentMethods = paymentMethods;

    const handle = repo.create<{ participants: Party["participants"] }>({
      participants: {
        alice,
        bob: { id: "bob", name: "Bob" },
      },
    });

    const defaultValues: PartyParticipantsFormValues = {
      participants: Object.values(handle.doc().participants),
      friends: [{ id: "empty", name: "" }],
    };

    const form = new FormApi({ defaultValues });
    const unmount = form.mount();

    try {
      form.setFieldValue("participants[0].name", "Renamed Alice");
      form.setFieldValue("participants[1].isArchived", true);
      form.setFieldValue("friends", [
        { id: "charlie", name: " Charlie " },
        { id: "empty", name: "" },
      ]);

      const { added } = getParticipantChanges(defaultValues.participants, form.state.values);
      const participants = toPartyParticipantRecord([...form.state.values.participants, ...added]);

      handle.change((doc) => {
        doc.participants = participants;
      });

      const saved = handle.doc().participants;
      expect(saved.alice).toEqual({ ...alice, name: "Renamed Alice" });
      expect(Object.hasOwn(saved.alice!, "paymentMethods")).toBe(paymentMethods !== undefined);
      expect(saved.bob).toEqual({ id: "bob", name: "Bob", isArchived: true });
      expect(saved.charlie).toEqual({ id: "charlie", name: "Charlie" });
      expect(saved.empty).toBeUndefined();
    } finally {
      unmount();
      await repo.shutdown();
    }
  });

  test("preserves existing participant details", () => {
    const result = toPartyParticipantRecord([
      {
        id: "existing-participant",
        name: "Existing participant",
        phone: "612345678",
        isArchived: true,
      },
    ]);

    expect(result).toEqual({
      "existing-participant": {
        id: "existing-participant",
        name: "Existing participant",
        phone: "612345678",
        isArchived: true,
      },
    });
  });
});

describe("getParticipantChanges", () => {
  test.each([
    { saved: "Bob", typed: "Bob ", updated: {} },
    { saved: "Bob", typed: " Robert ", updated: { bob: { name: "Robert" } } },
    { saved: "Bob ", typed: "Bob ", updated: {} },
    { saved: "Bob ", typed: "Bob", updated: { bob: { name: "Bob" } } },
  ])("compares $typed typed over $saved without outer spaces", ({ saved, typed, updated }) => {
    const changes = getParticipantChanges([{ id: "bob", name: saved }], {
      participants: [{ id: "bob", name: typed }],
      friends: [],
    });

    expect(changes.updated).toEqual(updated);
  });

  test("saving a rename keeps a rename and archive synced to an untouched row", async () => {
    const repo = new Repo({ network: [] });

    try {
      // SAFETY: The allocated document ID replaces the placeholder right after creation.
      const handle = repo.create<Party>({
        id: "" as Party["id"],
        type: "party",
        name: "Trip",
        symbol: "🏝️",
        description: "",
        currency: "EUR",
        participants: {
          alice: { id: "alice", name: "Alice" },
          bob: { id: "bob", name: "Bob" },
        },
        chunkRefs: [],
      });

      handle.change((doc) => {
        doc.id = handle.documentId;
      });

      // Replica B starts from the same history, as another synced device would.
      const otherRepo = new Repo({ network: [] });
      const otherHandle = otherRepo.clone(handle);

      // Replica A opens the participants form, then the user renames Alice.
      const defaultValues: PartyParticipantsFormValues = {
        participants: Object.values(handle.doc().participants),
        friends: [{ id: "empty", name: "" }],
      };

      const form = new FormApi({ defaultValues });
      const unmount = form.mount();
      const baseline = form.state.values.participants;

      // Meanwhile, replica B renames and archives Bob.
      otherHandle.change((doc) => {
        doc.participants.bob!.name = "Robert";
        doc.participants.bob!.isArchived = true;
      });
      handle.merge(otherHandle);

      form.setFieldValue("participants[0].name", "Alicia");
      form.setFieldValue("friends", [
        { id: "carol", name: " Carol " },
        { id: "blank", name: "  " },
        { id: "dan", name: "Dan" },
        { id: "empty", name: "" },
      ]);

      const changes = getParticipantChanges(baseline, form.state.values);

      expect(changes).toEqual({
        added: [
          { id: "carol", name: "Carol" },
          { id: "dan", name: "Dan" },
        ],
        updated: { alice: { name: "Alicia" } },
      });

      const helpers = createPartyHelperFactory({ recalculateBalances: async () => true })(
        repo,
        handle,
      );

      await helpers.updateParticipants(changes);
      otherHandle.merge(handle);
      unmount();

      for (const merged of [handle.doc(), otherHandle.doc()]) {
        expect(merged.participants).toEqual({
          alice: { id: "alice", name: "Alicia" },
          bob: { id: "bob", name: "Robert", isArchived: true },
          carol: { id: "carol", name: "Carol" },
          dan: { id: "dan", name: "Dan" },
        });
      }

      await otherRepo.shutdown();
    } finally {
      await repo.shutdown();
    }
  });

  test("includes only the archive state when only that changed", () => {
    expect(
      getParticipantChanges(
        [
          { id: "alice", name: "Alice", isArchived: true },
          { id: "bob", name: "Bob" },
        ],
        {
          participants: [
            { id: "alice", name: "Alice" },
            { id: "bob", name: "Bob" },
          ],
          friends: [{ id: "empty", name: "" }],
        },
      ),
    ).toEqual({ added: [], updated: { alice: { isArchived: false } } });
  });

  test("renaming back a name synced while the form was untouched is a change", async () => {
    const repo = new Repo({ network: [] });

    try {
      // SAFETY: Tests never read the document ID of this party.
      const handle = repo.create<Party>({
        id: "" as Party["id"],
        type: "party",
        name: "Trip",
        symbol: "🏝️",
        description: "",
        currency: "EUR",
        participants: { bob: { id: "bob", name: "Bob" } },
        chunkRefs: [],
      });

      const toFormValues = (): PartyParticipantsFormValues => ({
        participants: Object.values(handle.doc().participants),
        friends: [{ id: "empty", name: "" }],
      });

      const form = new FormApi({ defaultValues: toFormValues() });
      const unmount = form.mount();
      let baseline: readonly PartyParticipant[] = [];

      const stopTracking = trackUntouchedValues(form, ({ participants }) => {
        baseline = participants;
      });

      // Another device renames Bob; the untouched form refreshes from the synced data, as
      // `useForm` does on the next render.
      handle.change((doc) => {
        doc.participants.bob!.name = "Robert";
      });
      form.update({ defaultValues: toFormValues() });

      expect(form.state.values.participants[0]?.name).toBe("Robert");

      form.setFieldValue("participants[0].name", "Bob");

      // Updates synced after the user started editing no longer move the baseline.
      form.update({
        defaultValues: { participants: [{ id: "bob", name: "Roberto" }], friends: [] },
      });

      const changes = getParticipantChanges(baseline, form.state.values);

      expect(changes).toEqual({ added: [], updated: { bob: { name: "Bob" } } });

      await createPartyHelperFactory({ recalculateBalances: async () => true })(
        repo,
        handle,
      ).updateParticipants(changes);

      expect(handle.doc().participants.bob).toEqual({ id: "bob", name: "Bob" });

      stopTracking();
      unmount();
    } finally {
      await repo.shutdown();
    }
  });

  test("an edit to a participant removed meanwhile does not bring them back", async () => {
    const repo = new Repo({ network: [] });

    try {
      // SAFETY: The allocated document ID replaces the placeholder right after creation.
      const handle = repo.create<Party>({
        id: "" as Party["id"],
        type: "party",
        name: "Trip",
        symbol: "🏝️",
        description: "",
        currency: "EUR",
        participants: {
          alice: { id: "alice", name: "Alice" },
          bob: { id: "bob", name: "Bob" },
        },
        chunkRefs: [],
      });

      const form = new FormApi({
        defaultValues: { participants: Object.values(handle.doc().participants), friends: [] },
      });

      const unmount = form.mount();
      const baseline = form.state.values.participants;

      form.setFieldValue("participants[1].name", "Robert");

      // Another device removes Bob before the user saves.
      handle.change((doc) => {
        delete doc.participants.bob;
      });

      await createPartyHelperFactory({ recalculateBalances: async () => true })(
        repo,
        handle,
      ).updateParticipants(getParticipantChanges(baseline, form.state.values));

      expect(handle.doc().participants).toEqual({ alice: { id: "alice", name: "Alice" } });

      unmount();
    } finally {
      await repo.shutdown();
    }
  });
});
