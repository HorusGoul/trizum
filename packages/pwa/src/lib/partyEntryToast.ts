import { toast } from "sonner";

const partyEntryToastId = "party-entry";

export function showPartyEntryToast(message: string) {
  toast.success(message, { id: partyEntryToastId });
}

export function dismissPartyEntryToast() {
  toast.dismiss(partyEntryToastId);
}
