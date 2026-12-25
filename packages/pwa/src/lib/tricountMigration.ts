import { isCurrencyCode } from "./money";
import { normalizeParticipantName } from "#src/lib/normalizeParticipantName.ts";
import { getLogger } from "#src/lib/log.js";
import type { Expense } from "#src/models/expense.js";
import type {
  MigrationData,
  MigrationExpenseShare,
  MigrationParticipant,
} from "#src/models/migrationData.js";

const logger = getLogger("lib", "tricountMigration");

interface TricountMembership {
  id: number;
  alias: {
    display_name: string;
  };
}

interface TricountMembershipReference {
  id?: number;
  alias: {
    display_name: string;
  };
}

type TricountRegistry = TricountResponse["Response"][number]["Registry"];

type TricountRegistryMembership = TricountRegistry["memberships"][number];

type TricountRegistryEntry = TricountRegistry["all_registry_entry"][number];

type TricountEntry = TricountRegistryEntry["RegistryEntry"];

type TricountAllocation = TricountRegistryEntry["RegistryEntry"]["allocations"][number];

interface RatioAllocationSortMetadata {
  preliminaryAmountByAllocation: Map<TricountAllocation, number>;
  roundingError: number;
  sourceAmountByAllocation: Map<TricountAllocation, number>;
}

export interface TricountResponse {
  Response: Array<{
    Registry: {
      id: number;
      title: string;
      description: string | null;
      currency: string;
      memberships: Array<{
        RegistryMembershipNonUser: TricountMembership;
      }>;
      all_registry_entry: Array<{
        RegistryEntry: {
          id: number;
          amount: {
            currency: string;
            value: string;
          };
          amount_local?: { currency: string; value: string };
          exchange_rate?: string | number;
          description: string;
          date: string;
          type_transaction: string;
          membership_owned: {
            RegistryMembershipNonUser: TricountMembershipReference;
          };
          allocations: Array<{
            amount: {
              currency: string;
              value: string;
            };
            amount_local?: { currency: string; value: string };
            membership: {
              RegistryMembershipNonUser: TricountMembershipReference;
            };
            type: string;
            share_ratio?: number;
          }>;
          attachment: Array<{
            urls?: Array<{
              url: string;
            }>;
          }>;
          category: string;
        };
      }>;
    };
    Token: {
      token: string;
    };
    UserPerson: {
      id: number;
    };
  }>;
}

export function parseTricountData(data: TricountResponse): MigrationData {
  const registry = data?.Response?.[0]?.Registry;

  if (!registry) {
    throw new Error(
      "tricount could not be found. Check that the sharing link is correct and still available.",
    );
  }

  const registryEntries = registry.all_registry_entry.slice().sort(compareRegistryEntries);

  // Create photo mapping with temporary IDs
  const photoMap = new Map<string, string>();
  const photos: { id: string; url: string }[] = [];

  // Extract all photos from transactions
  for (const entry of registryEntries) {
    const transaction = entry.RegistryEntry;

    for (const attachment of transaction.attachment) {
      if (attachment.urls && attachment.urls.length > 0) {
        const url = attachment.urls[0].url;

        if (!photoMap.has(url)) {
          const tempId = `TCA_${photoMap.size + 1}`;
          photoMap.set(url, tempId);
          photos.push({ id: tempId, url });
        }
      }
    }
  }

  // Create participants mapping
  const participants: Record<string, MigrationParticipant> = {};
  const participantIdByMembershipId = new Map<number, string>();
  const participantIdByName = new Map<string, string>();
  const memberships = registry.memberships.slice().sort(compareMembershipEntries);
  const assignName = createParticipantNameAssigner(memberships);

  for (const membership of memberships) {
    const member = membership.RegistryMembershipNonUser;
    const memberName = member.alias.display_name;
    const participantId = createParticipantId(member.id);
    participants[participantId] = {
      id: participantId,
      ...assignName(memberName),
    };

    participantIdByMembershipId.set(member.id, participantId);

    // References without an ID still use the original Tricount alias.
    if (!participantIdByName.has(memberName)) {
      participantIdByName.set(memberName, participantId);
    }
  }

  // Transform expenses
  const expenses: (Omit<Expense, "id" | "__hash" | "paidAt" | "photos"> & {
    paidAt: string;
    photos: string[];
  })[] = [];

  for (const entry of registryEntries) {
    const transaction = entry.RegistryEntry;

    const totalAmountInCents = parseAmountInCents(transaction.amount.value);
    const paidByMember = transaction.membership_owned.RegistryMembershipNonUser;
    const paidByName = paidByMember.alias.display_name;

    const paidById = getParticipantId(
      paidByMember,
      participantIdByMembershipId,
      participantIdByName,
    );

    if (!paidById) {
      logger.warning("Could not find participant ID for payer {paidByName}", {
        paidByName,
      });
      continue;
    }

    // Check if this is a transfer transaction
    const isTransfer = transaction.type_transaction === "BALANCE";

    const isIncome = transaction.type_transaction === "INCOME";

    const incomeRepayments: Pick<
      MigrationData["expenses"][number],
      "paidBy" | "shares" | "originalAmount" | "exchangeRate"
    >[] = [];

    // Create paidBy record
    const paidBy: Record<string, number> = {};
    paidBy[paidById] = totalAmountInCents;

    // Create shares record
    const shares: Record<string, MigrationExpenseShare> = {};

    for (const allocation of transaction.allocations
      .slice()
      .sort(createAllocationComparator(transaction))) {
      const participantMember = allocation.membership.RegistryMembershipNonUser;
      const participantName = participantMember.alias.display_name;

      const participantId = getParticipantId(
        participantMember,
        participantIdByMembershipId,
        participantIdByName,
      );

      if (!participantId) {
        logger.warning("Could not find participant ID for participant {participantName}", {
          participantName,
        });
        continue;
      }

      const amountInCents = parseAmountInCents(allocation.amount.value);

      if (isIncome) {
        // The recipient holds everyone's part of the income. Record each other
        // person's part as paid by them for the recipient, who then owes it back.
        if (participantId !== paidById && amountInCents > 0) {
          incomeRepayments.push({
            paidBy: { [participantId]: amountInCents },
            shares: { [paidById]: { type: "divide", value: 1 } },
            ...getTricountConversion(
              {
                amount: allocation.amount,
                amount_local: allocation.amount_local,
                exchange_rate: transaction.exchange_rate,
              },
              registry.currency,
            ),
          });
        }

        continue;
      }

      if (allocation.type === "AMOUNT") {
        if (amountInCents === 0) {
          continue;
        }

        shares[participantId] = {
          type: "exact",
          value: amountInCents,
        };
      } else if (allocation.type === "RATIO") {
        shares[participantId] = {
          type: "divide",
          value: allocation.share_ratio ?? 1,
        };
      }
    }

    // Create photos array for this expense
    const expensePhotos: string[] = [];

    for (const attachment of transaction.attachment) {
      if (attachment.urls && attachment.urls.length > 0) {
        const url = attachment.urls[0].url;
        const photoId = photoMap.get(url);

        if (photoId) {
          expensePhotos.push(photoId);
        }
      }
    }

    // Parse date
    const paidAt = new Date(transaction.date);

    if (isIncome) {
      for (const repayment of incomeRepayments) {
        expenses.push({
          name: nameWithSuffix(transaction.description, " (income)"),
          paidAt: paidAt.toISOString(),
          photos: expensePhotos,
          isTransfer: false,
          ...repayment,
        });
      }

      continue;
    }

    const expense: MigrationData["expenses"][number] = {
      name: transaction.description,
      paidAt: paidAt.toISOString(),
      paidBy,
      shares,
      photos: expensePhotos,
      isTransfer,
      ...getTricountConversion(transaction, registry.currency),
    };

    if (isTransfer) {
      expense.transferKind = "settlement";
    }

    expenses.push(expense);
  }

  // Create party
  // SAFETY: The Tricount registry owns the ISO currency code; imported parties use the same code domain as MigrationData.
  const party: MigrationData["party"] = {
    type: "party",
    name: registry.title,
    description: registry.description || "",
    currency: registry.currency as MigrationData["party"]["currency"],
    participants,
  };

  // Skipped entries must not make the import download photos nobody will see.
  const usedPhotoIds = new Set(expenses.flatMap((expense) => expense.photos));

  return {
    party,
    expenses,
    photos: photos.filter((photo) => usedPhotoIds.has(photo.id)),
  };
}

/** Participant names and expense titles share the same 50-character limit. */
function nameWithSuffix(name: string, suffix = "") {
  // Leave room for the suffix without cutting a UTF-16 surrogate pair.
  const prefix = name
    .trim()
    .slice(0, 50 - suffix.length)
    .replace(/[\uD800-\uDBFF]$/u, "");

  return prefix.trimEnd() + suffix;
}

function createParticipantNameAssigner(memberships: TricountRegistryMembership[]) {
  // Reserve original names first so a later "Alex (2)" never has to be renamed.
  const reserved = new Set(
    memberships.map(({ RegistryMembershipNonUser: member }) =>
      normalizeParticipantName(nameWithSuffix(member.alias.display_name)),
    ),
  );

  const nextNumber = new Map<string, number>();

  return (name: string) => {
    const original = nameWithSuffix(name);
    const key = normalizeParticipantName(original);
    let number = nextNumber.get(key);

    if (number === undefined) {
      nextNumber.set(key, 2);

      return { name: original };
    }

    let candidate = nameWithSuffix(original, ` (${number})`);

    while (reserved.has(normalizeParticipantName(candidate))) {
      number++;
      candidate = nameWithSuffix(original, ` (${number})`);
    }

    reserved.add(normalizeParticipantName(candidate));
    nextNumber.set(key, number + 1);

    return { name: candidate, importedAlias: original };
  };
}

function createParticipantId(membershipId: number) {
  return `TCM_${membershipId}`;
}

function getParticipantId(
  member: TricountMembershipReference,
  participantIdByMembershipId: Map<number, string>,
  participantIdByName: Map<string, string>,
) {
  if (member.id !== undefined) {
    return participantIdByMembershipId.get(member.id);
  }

  return participantIdByName.get(member.alias.display_name);
}

function compareMembershipEntries(
  left: TricountRegistryMembership,
  right: TricountRegistryMembership,
) {
  return compareMemberships(left.RegistryMembershipNonUser, right.RegistryMembershipNonUser);
}

function createAllocationComparator(transaction: TricountEntry) {
  const ratioMetadata = getRatioAllocationSortMetadata(transaction);

  return (left: TricountAllocation, right: TricountAllocation) => {
    return compareAllocations(left, right, ratioMetadata);
  };
}

function compareAllocations(
  left: TricountAllocation,
  right: TricountAllocation,
  ratioMetadata: RatioAllocationSortMetadata,
) {
  const typeDifference = getAllocationTypeSortRank(left) - getAllocationTypeSortRank(right);

  if (typeDifference !== 0) {
    return typeDifference;
  }

  if (left.type === "RATIO" && right.type === "RATIO" && ratioMetadata.roundingError !== 0) {
    const leftPreliminaryAmount = ratioMetadata.preliminaryAmountByAllocation.get(left);
    const rightPreliminaryAmount = ratioMetadata.preliminaryAmountByAllocation.get(right);

    if (leftPreliminaryAmount !== undefined && rightPreliminaryAmount !== undefined) {
      const preliminaryAmountDifference =
        ratioMetadata.roundingError > 0
          ? leftPreliminaryAmount - rightPreliminaryAmount
          : rightPreliminaryAmount - leftPreliminaryAmount;

      if (preliminaryAmountDifference !== 0) {
        return preliminaryAmountDifference;
      }

      const leftSourceAmount = ratioMetadata.sourceAmountByAllocation.get(left) ?? 0;
      const rightSourceAmount = ratioMetadata.sourceAmountByAllocation.get(right) ?? 0;

      const sourceAmountDifference =
        ratioMetadata.roundingError > 0
          ? rightSourceAmount - leftSourceAmount
          : leftSourceAmount - rightSourceAmount;

      if (sourceAmountDifference !== 0) {
        return sourceAmountDifference;
      }
    }
  }

  return compareMemberships(
    left.membership.RegistryMembershipNonUser,
    right.membership.RegistryMembershipNonUser,
  );
}

function getAllocationTypeSortRank(allocation: TricountAllocation) {
  return allocation.type === "AMOUNT" ? 0 : 1;
}

function getRatioAllocationSortMetadata(transaction: TricountEntry): RatioAllocationSortMetadata {
  const preliminaryAmountByAllocation = new Map<TricountAllocation, number>();
  const sourceAmountByAllocation = new Map<TricountAllocation, number>();

  const ratioAllocations = transaction.allocations.filter(
    (allocation) => allocation.type === "RATIO",
  );

  const totalRatio = ratioAllocations.reduce(
    (total, allocation) => total + (allocation.share_ratio ?? 1),
    0,
  );

  if (totalRatio <= 0) {
    return {
      preliminaryAmountByAllocation,
      roundingError: 0,
      sourceAmountByAllocation,
    };
  }

  const exactAmountInCents = transaction.allocations.reduce((total, allocation) => {
    if (allocation.type !== "AMOUNT") {
      return total;
    }

    return total + parseAmountInCents(allocation.amount.value);
  }, 0);

  const amountLeftForRatioAllocations =
    parseAmountInCents(transaction.amount.value) - exactAmountInCents;

  let preliminaryTotal = 0;

  for (const allocation of ratioAllocations) {
    const preliminaryAmount = Math.round(
      amountLeftForRatioAllocations * ((allocation.share_ratio ?? 1) / totalRatio),
    );

    preliminaryAmountByAllocation.set(allocation, preliminaryAmount);
    sourceAmountByAllocation.set(allocation, parseAmountInCents(allocation.amount.value));
    preliminaryTotal += preliminaryAmount;
  }

  return {
    preliminaryAmountByAllocation,
    roundingError: amountLeftForRatioAllocations - preliminaryTotal,
    sourceAmountByAllocation,
  };
}

function compareMemberships(left: TricountMembershipReference, right: TricountMembershipReference) {
  const idDifference = (left.id ?? Number.MAX_SAFE_INTEGER) - (right.id ?? Number.MAX_SAFE_INTEGER);

  if (idDifference !== 0) {
    return idDifference;
  }

  return left.alias.display_name.localeCompare(right.alias.display_name);
}

function compareRegistryEntries(left: TricountRegistryEntry, right: TricountRegistryEntry) {
  const leftEntry = left.RegistryEntry;
  const rightEntry = right.RegistryEntry;
  const dateDifference = getDateTimestamp(leftEntry.date) - getDateTimestamp(rightEntry.date);

  if (dateDifference !== 0) {
    return dateDifference;
  }

  if (leftEntry.id !== rightEntry.id) {
    return leftEntry.id - rightEntry.id;
  }

  return leftEntry.description.localeCompare(rightEntry.description);
}

function getDateTimestamp(date: string) {
  const timestamp = Date.parse(date);

  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function parseAmountInCents(value: string) {
  return Math.round(Math.abs(parseFloat(value)) * 100);
}

/** Tricount's amount and allocations are already in the registry currency. */
function getTricountConversion(
  transaction: Pick<TricountEntry, "amount" | "amount_local" | "exchange_rate">,
  partyCurrency: string,
) {
  const original = transaction.amount_local;

  if (!original || original.currency === partyCurrency) return {};

  if (!isCurrencyCode(original.currency)) throw new Error("Unsupported original expense currency");
  const amount = parseAmountInCents(original.value);
  const converted = parseAmountInCents(transaction.amount.value);

  const rate =
    transaction.exchange_rate == null ? converted / amount : Number(transaction.exchange_rate);

  if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("Invalid foreign currency expense");
  }

  return { originalAmount: { amount, currency: original.currency }, exchangeRate: rate };
}
