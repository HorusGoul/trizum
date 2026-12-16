import { MotionConfig } from "motion/react";
import type { Ref } from "react";
import { cn } from "@trizum/ui/utils";
import type { PartyWrappedResult } from "#src/lib/partyWrapped.ts";
import {
  TRIZUM_MARK_PATH,
  WRAPPED_STAGE_HEIGHT,
  WRAPPED_STAGE_WIDTH,
} from "#src/lib/wrappedShare.ts";
import { DEFAULT_PARTY_SYMBOL, type Party } from "#src/models/party.ts";
import type { WrappedFormatters } from "./wrappedContent.ts";
import { WRAPPED_SLIDE_COMPONENTS } from "./wrappedSlideRegistry.ts";
import { PaperGrain } from "./WrappedVisuals.tsx";
import { WrappedStaticContext } from "./wrappedStaticContext.ts";
import { WRAPPED_INK, type WrappedShareCard } from "./wrappedTheme.ts";

const { paper, ink, lime, vermilion } = WRAPPED_INK;

const noop = () => {};

/**
 * Renders the exact same React slide component used on the live story inside a fixed 9:16
 * container (`405×720`, rasterized at `1080×1920`), with reduced motion forced so every element
 * lands immediately in its final settled frame and story chrome is replaced by the share footer.
 */
export function WrappedShareStage({
  stageRef,
  wrapped,
  card,
  format,
  party,
}: {
  stageRef?: Ref<HTMLDivElement>;
  wrapped: PartyWrappedResult;
  card: WrappedShareCard;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
}) {
  const Slide = WRAPPED_SLIDE_COMPONENTS[card.slideId];
  const isSummary = card.slideId === "summary";
  const isCover = card.slideId === "cover";
  const showYearTag = !isCover && !isSummary;
  const badgeSurface = card.palette.canvas === ink ? "paper" : "ink";
  const symbol = party.symbol ?? DEFAULT_PARTY_SYMBOL;

  return (
    <WrappedStaticContext value={true}>
      <MotionConfig reducedMotion="always">
        <div
          ref={stageRef}
          className="[container-type:size] relative isolate overflow-hidden select-none"
          style={{
            width: WRAPPED_STAGE_WIDTH,
            height: WRAPPED_STAGE_HEIGHT,
            backgroundColor: card.palette.canvas,
            color: card.palette.text,
          }}
        >
          <PaperGrain />

          <article className="absolute inset-0 z-[1] pt-5">
            <Slide
              wrapped={wrapped}
              card={card}
              format={format}
              party={{ ...party, symbol }}
              variant="share"
              onReplay={noop}
              onShare={noop}
            />
          </article>

          <footer
            className={cn(
              "pointer-events-none absolute inset-x-5 bottom-4 z-10 flex items-center gap-2",
              isSummary ? "justify-center" : "justify-between",
            )}
          >
            {!isSummary ? (
              <div
                className="flex min-w-0 items-center gap-1.5 rounded-[9999px] border-2 py-0.5 pr-3.5 pl-0.5"
                style={{
                  backgroundColor: paper,
                  borderColor: ink,
                  color: ink,
                  filter: "drop-shadow(2px 2px 0 #111111)",
                }}
              >
                <span
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-sm"
                  style={{ backgroundColor: lime }}
                  aria-hidden="true"
                >
                  {symbol}
                </span>
                <span className="truncate text-sm leading-tight font-extrabold">{party.name}</span>
              </div>
            ) : null}

            <TrizumShareBadge
              surface={badgeSurface}
              yearTag={showYearTag ? `'${String(card.year).slice(-2)}` : undefined}
            />
          </footer>
        </div>
      </MotionConfig>
    </WrappedStaticContext>
  );
}

/** Chunky risograph brand badge with the trizum monogram SVG from `public/maskable.svg`. */
function TrizumShareBadge({ surface, yearTag }: { surface: "ink" | "paper"; yearTag?: string }) {
  const isPaper = surface === "paper";

  return (
    <div
      className="flex shrink-0 items-center gap-1.5 rounded-[9999px] border-2 py-0.5 pr-3 pl-0.5"
      style={{
        backgroundColor: isPaper ? paper : ink,
        borderColor: ink,
        color: isPaper ? ink : paper,
        filter: "drop-shadow(2px 2px 0 #111111)",
      }}
    >
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px]"
        style={{
          backgroundColor: isPaper ? ink : lime,
          borderColor: ink,
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 512 512" className="size-5">
          <path
            d={TRIZUM_MARK_PATH}
            fill="none"
            stroke={isPaper ? lime : ink}
            strokeWidth={42}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="text-[13.5px] leading-none font-black tracking-[-0.03em]">trizum</span>
      {yearTag ? (
        <span
          className="font-mono text-[10px] leading-none font-bold"
          style={{ color: isPaper ? vermilion : lime }}
        >
          {yearTag}
        </span>
      ) : null}
    </div>
  );
}
