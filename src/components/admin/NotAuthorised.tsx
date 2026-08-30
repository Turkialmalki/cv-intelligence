import { ShieldX } from "lucide-react";

/**
 * Shown to a signed-in user whose email is not the configured administrator.
 *
 * Deliberately says nothing about who the administrator is, or whether one is
 * configured at all beyond what the deployment owner needs to debug it.
 */
export function NotAuthorised({ configured }: { configured: boolean }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-5">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-signal-critical/10 text-signal-critical">
          <ShieldX className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-xl font-bold text-ink-900">Not authorised</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-500">
          {configured
            ? "This account does not have administrator access."
            : "No ADMIN_EMAIL is configured for this deployment."}
        </p>
      </div>
    </div>
  );
}
