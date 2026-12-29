import type { Party } from "../../src/models/party";

export const defaultParticipants = {
  alex: {
    id: "participant-alex",
    name: "Alex",
  },
  blair: {
    id: "participant-blair",
    name: "Blair",
  },
  casey: {
    id: "participant-casey",
    name: "Casey",
  },
} as const;

export const createPartyActivationScenario = {
  partyName: "Harness road trip",
  participants: ["Morgan", "Riley", "Taylor"],
} as const;

export const expenseEntryJourney = {
  selectedParticipantName: defaultParticipants.blair.name,
  title: "Harness coffee run",
  amount: 42.5,
  participantNames: [defaultParticipants.blair.name, defaultParticipants.casey.name],
} as const;

export const expenseLogJourney = {
  expenseCount: 503,
  seededExpenseAmountCents: 1234,
  selectedParticipantName: defaultParticipants.blair.name,
  memberParticipantId: defaultParticipants.blair.id,
  newExpenseTitle: "Late checkout snacks",
} as const;

export const debtTransferJourney = {
  originPartyName: "Weekend trip",
  destinationPartyName: "City break",
  originMemberParticipantId: defaultParticipants.blair.id,
  destinationMemberParticipant: {
    id: "participant-blair-city",
    name: "Blair Downtown",
  },
  destinationCreditorParticipant: {
    id: "participant-alex-smith",
    name: "Alex Smith",
  },
} as const;

export function createPartyFixture() {
  return {
    party: {
      type: "party" as const,
      name: "Weekend trip",
      symbol: "🏕️",
      description: "Shared costs for the lake house weekend.",
      currency: "EUR" as const,
      participants: {
        [defaultParticipants.alex.id]: {
          ...defaultParticipants.alex,
        },
        [defaultParticipants.blair.id]: {
          ...defaultParticipants.blair,
        },
        [defaultParticipants.casey.id]: {
          ...defaultParticipants.casey,
        },
      },
    },
    expenses: [],
    photos: [],
  };
}

/** A party where only its creator is a participant, as /new makes it when no one else is added. */
export function createCreatorOnlyPartyFixture() {
  const fixture = createPartyFixture();

  return {
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        [defaultParticipants.alex.id]: {
          ...defaultParticipants.alex,
        },
      },
    },
  };
}

export function createImbalancedPartyFixture() {
  return {
    ...createPartyFixture(),
    expenses: [
      {
        name: "Cabin groceries",
        paidAt: "2026-02-14T18:30:00.000Z",
        paidBy: {
          [defaultParticipants.alex.id]: 9000,
        },
        shares: {
          [defaultParticipants.alex.id]: {
            type: "divide" as const,
            value: 1,
          },
          [defaultParticipants.blair.id]: {
            type: "divide" as const,
            value: 1,
          },
          [defaultParticipants.casey.id]: {
            type: "divide" as const,
            value: 1,
          },
        },
        photos: [],
      },
    ],
  };
}

export function createPaymentPartyFixture() {
  const fixture = createSettlementPartyFixture();

  return {
    ...fixture,
    party: {
      ...fixture.party,
      participants: {
        ...fixture.party.participants,
        [defaultParticipants.alex.id]: {
          ...defaultParticipants.alex,
          phone: "+34612345678",
          paymentMethods: {
            bizum: "+34612345678",
            venmo: "https://venmo.com/u/alex",
            "bank-transfer": "Alex\nIBAN: ES00 1234",
            other: "Ask me for Wise",
          },
        },
      },
    },
  };
}

export function createSettlementPartyFixture() {
  return {
    ...createPartyFixture(),
    expenses: [
      {
        name: "Cabin groceries",
        paidAt: "2026-02-14T18:30:00.000Z",
        paidBy: {
          [defaultParticipants.alex.id]: 6000,
        },
        shares: {
          [defaultParticipants.alex.id]: {
            type: "divide" as const,
            value: 1,
          },
          [defaultParticipants.blair.id]: {
            type: "divide" as const,
            value: 1,
          },
        },
        photos: [],
      },
    ],
  };
}

export function createExpenseLogTitle(index: number) {
  return `Seeded expense ${String(index).padStart(3, "0")}`;
}

export function createExpenseLogFixture(expenseCount: number = expenseLogJourney.expenseCount) {
  return {
    ...createPartyFixture(),
    expenses: Array.from({ length: expenseCount }, (_, index) => ({
      name: createExpenseLogTitle(index),
      paidAt: new Date(Date.UTC(2025, 0, 1, 0, index)).toISOString(),
      paidBy: {
        [defaultParticipants.alex.id]: expenseLogJourney.seededExpenseAmountCents,
      },
      shares: {
        [defaultParticipants.alex.id]: {
          type: "divide" as const,
          value: 1,
        },
        [defaultParticipants.blair.id]: {
          type: "divide" as const,
          value: 1,
        },
        [defaultParticipants.casey.id]: {
          type: "divide" as const,
          value: 1,
        },
      },
      photos: [],
    })),
  };
}

export function createDebtTransferDestinationFixture({
  includeCreditor = true,
  includeExtraParticipant = true,
}: {
  includeCreditor?: boolean;
  includeExtraParticipant?: boolean;
} = {}) {
  const participants: Party["participants"] = {
    [debtTransferJourney.destinationMemberParticipant.id]: {
      ...debtTransferJourney.destinationMemberParticipant,
    },
  };

  if (includeCreditor) {
    participants[debtTransferJourney.destinationCreditorParticipant.id] = {
      ...debtTransferJourney.destinationCreditorParticipant,
    };
  }

  if (includeExtraParticipant) {
    participants[defaultParticipants.casey.id] = { ...defaultParticipants.casey };
  }

  return {
    party: {
      type: "party" as const,
      name: debtTransferJourney.destinationPartyName,
      symbol: "🌆",
      description: "Costs for the city break.",
      currency: "EUR" as const,
      participants,
    },
    expenses: [],
    photos: [],
  };
}
