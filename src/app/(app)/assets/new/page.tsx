import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { AssetForm } from "../asset-form";

export const metadata: Metadata = { title: "New asset" };

export default async function NewAssetPage() {
  const { can } = await requirePageUser();
  if (!can("asset.write")) return <NoAccess what="asset creation" />;
  return (
    <>
      <PageHeader title="New asset" breadcrumb={<Link href="/assets" className="hover:text-fg">Assets</Link>} />
      <AssetForm initial={null} />
    </>
  );
}
