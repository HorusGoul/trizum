import {
  type TextFieldProps as AriaTextFieldProps,
  type ValidationResult as AriaValidationResult,
  Text,
  composeRenderProps,
} from "react-aria-components";
import { cn } from "../utils.js";
import { FieldError, Label } from "./Field.js";
import { Input, TextArea, TextField } from "./TextFieldPrimitives.js";

export interface AppTextFieldProps extends AriaTextFieldProps {
  label?: string;
  description?: string;
  errorMessage?: string | ((validation: AriaValidationResult) => string);
  textArea?: boolean;
  /** Hint shown inside the empty input. Never a replacement for `label` or `aria-label`. */
  placeholder?: string;
}

export function AppTextField({
  label,
  description,
  errorMessage,
  textArea,
  placeholder,
  className,
  ...props
}: AppTextFieldProps) {
  return (
    <TextField
      className={composeRenderProps(className, (className) =>
        cn("group flex flex-col gap-2", className),
      )}
      {...props}
    >
      {label ? <Label>{label}</Label> : null}
      {textArea ? <TextArea placeholder={placeholder} /> : <Input placeholder={placeholder} />}
      {description && (
        <Text className="text-sm text-neutral-600 dark:text-neutral-400" slot="description">
          {description}
        </Text>
      )}
      <FieldError>{errorMessage}</FieldError>
    </TextField>
  );
}
