import { trackEvent } from "#src/lib/analytics.ts";
import type { ReactNode } from "react";
import { TextButton } from "@trizum/ui/TextButton";
import { textLinkClassName } from "@trizum/ui/TextButton.styles";
import { TileButton } from "@trizum/ui/TileButton";
import { cn } from "@trizum/ui/utils";
import { getStoreRedemptionUrl } from "#src/lib/premium/premiumRedemption.ts";
import { checkRedemptionConnection } from "#src/lib/premium/redemptionConnection.ts";
import type { RevenueCatPlatform } from "#src/lib/premium/revenueCatConfig.ts";

const tileLayoutClassName = "min-h-18 justify-start gap-4 px-4 py-3 text-left";

// The fallback is a real link to the store, so it stays a native anchor with the tile's look.
const tileAnchorClassName = cn(
  "flex items-center rounded-2xl bg-neutral-950/5 text-neutral-950 outline-hidden transition-colors hover:bg-neutral-950/10 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500 dark:bg-white/10 dark:text-neutral-50 dark:hover:bg-white/15 dark:focus-visible:outline-accent-400",
  tileLayoutClassName,
);

export function StoreRedemptionAction({
  platform,
  code,
  redeemAction,
  isDisabled = false,
  children,
  variant,
  "aria-label": ariaLabel,
}: {
  platform: RevenueCatPlatform;
  code: string;
  redeemAction?: () => Promise<void>;
  isDisabled?: boolean;
  children: ReactNode;
  /** `tile` is a store row; `text` is a link written inline in prose. */
  variant: "tile" | "text";
  "aria-label"?: string;
}) {
  if (redeemAction) {
    const pressAction = async () => {
      if (checkRedemptionConnection()) await redeemAction();
    };

    return variant === "text" ? (
      <TextButton aria-label={ariaLabel} isDisabled={isDisabled} pressAction={pressAction}>
        {children}
      </TextButton>
    ) : (
      <TileButton
        className={tileLayoutClassName}
        aria-label={ariaLabel}
        isDisabled={isDisabled}
        pressAction={pressAction}
      >
        {children}
      </TileButton>
    );
  }

  return (
    <a
      className={variant === "text" ? textLinkClassName : tileAnchorClassName}
      aria-label={ariaLabel}
      aria-disabled={isDisabled || undefined}
      href={getStoreRedemptionUrl(platform, code)}
      onClick={(event) => {
        if (isDisabled || !checkRedemptionConnection()) {
          event.preventDefault();

          return;
        }

        trackEvent("premium_redemption_requested");
      }}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}
