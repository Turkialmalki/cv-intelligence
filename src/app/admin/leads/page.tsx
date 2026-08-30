import type { Metadata } from "next";

import { AdminLogin } from "@/components/admin/AdminLogin";
import { CareerCommandCenter } from "@/components/admin/CareerCommandCenter";
import { NotAuthorised } from "@/components/admin/NotAuthorised";
import { getCareerPipeline } from "@/lib/admin/careerPipeline";
import { isSupabaseConfigured, serverEnv } from "@/lib/env";
import { getSessionEmail } from "@/lib/supabase/server";

import { generateFromLinkedInAction } from "../career-actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Leads",
  robots: { index: false, follow: false },
};

/**
 * The revenue command centre.
 *
 * Two gates, in order, exactly as the pipeline page does it: a valid Supabase
 * session, then an email matching ADMIN_EMAIL. Authentication alone is not
 * authorisation — anyone can create a user against a public Supabase project
 * — so only after both pass is any service-role query run.
 */
export default async function CareerLeadsPage() {
  const configured = isSupabaseConfigured();
  const adminEmail = serverEnv.adminEmail;
  const sessionEmail = configured ? await getSessionEmail() : null;

  if (!sessionEmail) {
    return <AdminLogin configured={configured} />;
  }

  if (!adminEmail || sessionEmail !== adminEmail) {
    return <NotAuthorised configured={Boolean(adminEmail)} />;
  }

  const data = await getCareerPipeline();

  return (
    <CareerCommandCenter data={data} onGenerate={generateFromLinkedInAction} />
  );
}
