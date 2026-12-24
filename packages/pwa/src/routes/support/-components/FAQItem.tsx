import { Icon } from "@trizum/ui/Icon";

interface FAQItemProps {
  question: string;
  answer: string;
}

export function FAQItem({ question, answer }: FAQItemProps) {
  return (
    <details className="group">
      <summary className="focus-visible:ring-accent-500 flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-medium outline-hidden hover:bg-neutral-950/5 focus-visible:ring-2 focus-visible:ring-inset active:bg-neutral-950/10 dark:hover:bg-white/10 dark:active:bg-white/15 [&::-webkit-details-marker]:hidden">
        {question}
        <Icon
          icon="lucide.chevron-down"
          width={18}
          height={18}
          className="shrink-0 text-neutral-500 group-open:rotate-180 dark:text-neutral-400"
        />
      </summary>
      <p className="px-4 pb-4 leading-relaxed text-neutral-600 dark:text-neutral-400">{answer}</p>
    </details>
  );
}
