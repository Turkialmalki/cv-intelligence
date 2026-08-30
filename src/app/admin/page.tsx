import type { Metadata } from "next";

import { AdminLogin } from "@/components/admin/AdminLogin";
import { NotAuthorised } from "@/components/admin/NotAuthorised";
import { PipelineDashboard } from "@/components/admin/PipelineDashboard";
import { getPipeline } from "@/lib/admin/pipeline";
import { isSupabaseConfigured, serverEnv } from "@/lib/env";
import { listDueFollowUps } from "@/lib/followups/repository";
import { getSessionEmail } from "@/lib/supabase/server";

import { sendDueFollowUpAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pipeline",
  robots: { index: false, follow: false },
};

/**
 * The admin pipeline.
 *
 * Two gates, in order: a valid Supabase session, then an email that matches
 * ADMIN_EMAIL. Authentication alone is not authorisation — anyone can create
 * a Supabase user against a public project, so the email check is what
 * actually protects this page. Only after both pass is any service-role query
 * run.
 */
export default async function AdminPage() {
  const configured = isSupabaseConfigured();
  const adminEmail = serverEnv.adminEmail;
  const sessionEmail = configured ? await getSessionEmail() : null;

  if (!sessionEmail) {
    return <AdminLogin configured={configured} />;
  }

  if (!adminEmail || sessionEmail !== adminEmail) {
    return <NotAuthorised configured={Boolean(adminEmail)} />;
  }

  const [data, due] = await Promise.all([getPipeline(), listDueFollowUps()]);

  return (
    <PipelineDashboard
      data={data}
      due={due}
      adminEmail={sessionEmail}
      onSendFollowUp={sendDueFollowUpAction}
    />
  );
}
