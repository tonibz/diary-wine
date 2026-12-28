export function AuthLoading({ label }: { label: string }) {
  return (
    <div className="paper flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6">
      <img src="/ink/candle.svg" alt="" className="h-[120px]" />
      <p className="hand hand-xs">{label}</p>
    </div>
  );
}
