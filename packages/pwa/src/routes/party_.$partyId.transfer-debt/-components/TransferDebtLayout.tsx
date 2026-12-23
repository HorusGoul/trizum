import { ScreenHeader } from "#src/components/ScreenHeader.tsx";

export function TransferDebtLayout({
  title,
  children,
  onBackPress,
}: {
  title?: string;
  children: React.ReactNode;
  onBackPress?: () => void;
}) {
  return (
    <div className="pb-safe flex min-h-full flex-col">
      {title && <ScreenHeader title={title} onBackPress={onBackPress} />}
      {children}
    </div>
  );
}
