import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { NewLeadForm } from "@/components/admin/NewLeadForm";
import { isAdmin } from "@/lib/admin/guard";

import { createLeadAction } from "../../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Add lead",
  robots: { index: false, follow: false },
};

export default async function NewLeadPage() {
  // The action re-checks authorisation itself; this only avoids rendering a
  // form that could never submit.
  if (!(await isAdmin())) redirect("/admin");

  return <NewLeadForm onCreate={createLeadAction} />;
}
