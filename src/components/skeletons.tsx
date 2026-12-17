import { Card, Skeleton } from "./ui/primitives";

export function PageHeaderSkeleton() {
  return (
    <div className="mb-5">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
    </div>
  );
}

export function TableSkeleton({ rows = 10, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <Card>
      <div className="border-b border-line bg-surface-2 px-3 py-2.5">
        <Skeleton className="h-3 w-40" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-3 py-3 last:border-0">
          {Array.from({ length: cols }, (_, j) => (
            <Skeleton key={j} className={j === 1 ? "h-3.5 flex-1" : "h-3.5 w-20"} />
          ))}
        </div>
      ))}
    </Card>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Card key={i} className="p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-7 w-16" />
            <Skeleton className="mt-2 h-3 w-28" />
          </Card>
        ))}
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card className="h-80 p-4 xl:col-span-2">
          <Skeleton className="h-full w-full" />
        </Card>
        <Card className="h-80 p-4">
          <Skeleton className="h-full w-full" />
        </Card>
      </div>
    </>
  );
}

export function DetailSkeleton() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex flex-col gap-3 xl:col-span-2">
          <Card className="space-y-3 p-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </Card>
          <Card className="h-64 p-4">
            <Skeleton className="h-full w-full" />
          </Card>
        </div>
        <Card className="h-96 p-4">
          <Skeleton className="h-full w-full" />
        </Card>
      </div>
    </>
  );
}
