import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { isUuid } from "@/server/page-helpers";
import { AssetForm } from "../../asset-form";

export const metadata: Metadata = { title: "Edit asset" };

export default async function EditAssetPage({ params }: PageProps<"/assets/[id]/edit">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { ctx, can } = await requirePageUser();
  if (!can("asset.write")) return <NoAccess what="asset editing" />;
  const asset = await ctx.store.assets.get(id);
  if (!asset) notFound();
  return (
    <>
      <PageHeader title={`Edit ${asset.name}`} breadcrumb={<><Link href="/assets" className="hover:text-fg">Assets</Link> / <Link href={`/assets/${asset.id}`} className="hover:text-fg">{asset.name}</Link></>} />
      <AssetForm initial={asset} />
    </>
  );
}
