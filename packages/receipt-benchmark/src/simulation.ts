import type { Sample } from "./dataset";
import type { Transport } from "./transport";
import { getPrintedReceiptCurrency } from "../../pwa/src/lib/receiptCurrency";

// Deliberately imperfect canned readings. These never read the scoring labels.
const readings = new Map<string, [string, string, string, string]>([
  ["cafe", ["Cafe Mirador", "Cafes", "7.60", "EUR"]],
  ["market", ["Pine Market", "Apples", "5.87", "US$"]],
  ["shared", ["River Diner", "Pasta", "21.20", "$"]],
  ["discount", ["La Huerta", "Sopa", "6.80", "EUR"]],
  ["taxi", ["East Taxi", "Taxi", "1800", "JPY"]],
  ["partial", ["City Hotel", "Room", "80.00", "EUR"]],
  ["poster", ["SUMMER FESTIVAL", "Tickets", "20.00", "EUR"]],
  ["duplicate", ["Books and More", "Books", "19.98", "EUR"]],
]);

export function simulatedOCR(sample: Sample) {
  return (sample.lines ?? []).map((text, i) => ({ text, x: 0.1, y: (i + 1) / 50, height: 0.015 }));
}

export function simulation(id: string, items: boolean): Transport {
  const reading = readings.get(id);

  if (!reading) throw new Error("Missing simulation");
  const [merchantName, purchaseTitle, printed, currencyMarker] = reading;
  const currency = getPrintedReceiptCurrency(currencyMarker) ?? null;

  const lines =
    items && id === "market"
      ? [{ name: "Apples", quantity: "0.750 kg", unitPrice: "2.490", lineTotal: "1.87" }]
      : [];

  return async (_model, input): ReturnType<Transport> => {
    if ("questions" in input) {
      const answers = Object.fromEntries(
        Object.keys(input.questions).map((key) => {
          const reject =
            id === "poster" ||
            (key === "total" && (id === "partial" || input.state.receipt.total === "6.80"));

          return [
            key,
            {
              type: "choice",
              choice: reject ? "unsupported" : "supported",
              probabilities: { supported: reject ? 0 : 1, unsupported: reject ? 1 : 0, unclear: 0 },
              confidence: 1,
            },
          ];
        }),
      );

      return { model: input.model, answers };
    }

    if ("messages" in input || "task" in input) {
      const receipt = {
        merchantName,
        titleSuggestions: [purchaseTitle],
        currency,
        currencyEvidence: currency ? currencyMarker : null,
        currencyEvidenceSource: currency ? "printed" : null,
        total: currency ? printed : null,
        items: lines,
      };

      if ("task" in input)
        return { result: { answer: JSON.stringify(receipt), finish_reason: "stop" } };

      const body =
        input.response_format.json_schema.name === "compact"
          ? {
              merchant: merchantName,
              title: purchaseTitle,
              currency,
              evidence: currencyMarker,
              amount: printed,
            }
          : receipt;

      return {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(body) } }],
      };
    }

    if ("merchant" in input.fields) {
      const field = { type: "text", valid: true, complete: true };

      return {
        model: input.model,
        truncated: false,
        answers: {
          total: {
            ...field,
            value:
              "state" in input
                ? id === "cafe"
                  ? "7,60"
                  : printed
                : printed + " " + currencyMarker,
          },
          merchant: { ...field, value: merchantName },
        },
      };
    }

    return {
      model: input.model,
      truncated: false,
      answers: {
        total: {
          type: "number",
          valid: true,
          complete: true,
          value: Number(printed),
          printed_value: printed,
        },
        details: {
          type: "object",
          valid: true,
          complete: true,
          value: { currencyMarker, merchantName, purchaseTitle },
        },
        items: { type: "list", valid: true, complete: true, value: lines },
      },
    };
  };
}
