import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { cardClassName } from "./Card.styles.js";
import { cn } from "./utils.js";

/** A standalone card that performs an action. Use `CardLink` when it navigates. */
export function CardButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, cardClassName(state), className),
      )}
      {...props}
    />
  );
}
