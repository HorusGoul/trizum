import { useLingui } from "@lingui/react/macro";
import { cn, type ClassName } from "./utils.js";

interface AvatarProps {
  alt?: string;
  url?: string;
  name?: string;
  className?: ClassName;
  style?: React.CSSProperties;
}

const colorSchemes = [
  { bg: "bg-accent-500 dark:bg-accent-600", text: "text-accent-50" },
  { bg: "bg-accent-500 dark:bg-accent-600", text: "text-accent-50" },
  { bg: "bg-red-500 dark:bg-red-600", text: "text-red-50" },
  { bg: "bg-green-500 dark:bg-green-600", text: "text-green-50" },
  { bg: "bg-yellow-500 dark:bg-yellow-600", text: "text-yellow-50" },
  { bg: "bg-blue-500 dark:bg-blue-600", text: "text-blue-50" },
  { bg: "bg-purple-500 dark:bg-purple-600", text: "text-purple-50" },
  { bg: "bg-pink-500 dark:bg-pink-600", text: "text-pink-50" },
  { bg: "bg-gray-500 dark:bg-gray-600", text: "text-gray-50" },
  { bg: "bg-orange-500 dark:bg-orange-600", text: "text-orange-50" },
  { bg: "bg-teal-500 dark:bg-teal-600", text: "text-teal-50" },
  { bg: "bg-violet-500 dark:bg-violet-600", text: "text-violet-50" },
  { bg: "bg-rose-500 dark:bg-rose-600", text: "text-rose-50" },
  { bg: "bg-amber-500 dark:bg-amber-600", text: "text-amber-50" },
  { bg: "bg-cyan-500 dark:bg-cyan-600", text: "text-cyan-50" },
  { bg: "bg-emerald-500 dark:bg-emerald-600", text: "text-emerald-50" },
  { bg: "bg-sky-500 dark:bg-sky-600", text: "text-sky-50" },
  { bg: "bg-lime-500 dark:bg-lime-600", text: "text-lime-50" },
  { bg: "bg-fuchsia-500 dark:bg-fuchsia-600", text: "text-fuchsia-50" },
  { bg: "bg-indigo-500 dark:bg-indigo-600", text: "text-indigo-50" },
];

export function Avatar({ alt, url, name, className, style }: AvatarProps) {
  const { t } = useLingui();
  const colorScheme = getColorScheme(name ?? "default");

  // If we have a URL, display the image
  if (url) {
    return (
      <div
        className={cn("flex items-center justify-center overflow-hidden rounded-full", className)}
        style={style}
      >
        <img
          src={url}
          alt={
            alt ??
            (name
              ? t({ id: "ui.avatar.named", message: `${name}'s avatar` })
              : t({ id: "ui.avatar.default", message: "Avatar" }))
          }
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Fallback to initials with color scheme
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-full text-xs font-bold",
        className,
        colorScheme.bg,
        colorScheme.text,
      )}
      style={style}
    >
      {name ? getInitials(name) : null}
    </div>
  );
}

function getInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(getFirstCharacter).join("");
}

/** The first character a reader sees, so flags and emoji with a skin tone stay whole. */
function getFirstCharacter(word: string) {
  // Not every supported browser has `Intl.Segmenter`.
  const Segmenter: typeof Intl.Segmenter | undefined = Intl.Segmenter;

  const [first] = Segmenter
    ? Array.from(
        new Segmenter(undefined, { granularity: "grapheme" }).segment(word),
        (part) => part.segment,
      )
    : Array.from(word);

  return first;
}

function getColorScheme(name: string) {
  // A blank name has no initials to pick a color from.
  const initials = getInitials(name) || "default";

  return colorSchemes[initials.charCodeAt(0) % colorSchemes.length];
}
