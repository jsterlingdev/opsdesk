import { Lock } from "lucide-react";
import { Card, EmptyState } from "./ui/primitives";

export function NoAccess({ what }: { what: string }) {
  return (
    <Card>
      <EmptyState icon={<Lock className="size-6" />} title="You don't have access to this page" description={`Your role can't view ${what}. Ask an administrator if you need access.`} />
    </Card>
  );
}
