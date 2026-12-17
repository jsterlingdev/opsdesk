"use client";

import { Button, Card, EmptyState } from "@/components/ui/primitives";
import { AlertTriangle } from "lucide-react";

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card>
      <EmptyState
        icon={<AlertTriangle className="size-6" />}
        title="This page couldn't load"
        description={error.digest ? `Something went wrong on the server. Reference: ${error.digest}` : "Something went wrong. Try again, and check the server log if it keeps happening."}
        action={<Button onClick={reset}>Try again</Button>}
      />
    </Card>
  );
}
