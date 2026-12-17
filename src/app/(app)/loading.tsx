/** Skeleton shown while a section loads. */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6" aria-busy="true">
      <div className="bg-muted h-8 w-40 animate-pulse rounded-md" />
      <div className="bg-muted/60 h-64 animate-pulse rounded-xl" />
    </div>
  );
}
