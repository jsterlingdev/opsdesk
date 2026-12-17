import { ButtonLink, Card, EmptyState } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <Card>
      <EmptyState title="Not found" description="The record you're looking for doesn't exist or was removed." action={<ButtonLink href="/dashboard">Back to dashboard</ButtonLink>} />
    </Card>
  );
}
