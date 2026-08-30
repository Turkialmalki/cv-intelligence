import { createClient } from "@supabase/supabase-js";

/**
 * Creates the administrator account.
 *
 * The admin surface authenticates against Supabase Auth and then authorises
 * against ADMIN_EMAIL — so a project with no auth users has a sign-in form
 * that can never succeed, which is a confusing wall to hit on first run.
 *
 *   pnpm create:admin 'your-password'
 *
 * The password is taken from the argument rather than prompted or generated,
 * so it is yours alone and never lands in a file. The email always comes from
 * ADMIN_EMAIL: an account created under any other address would authenticate
 * and then be denied, which is worse than not existing.
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.argv[2];

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!email) {
  console.error("ADMIN_EMAIL is not set in .env.local — set it first.");
  process.exit(1);
}
if (!password || password.length < 8) {
  console.error(
    "Usage: pnpm create:admin '<password>'\n" +
      "The password must be at least 8 characters.",
  );
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const { data: existing } = await supabase.auth.admin.listUsers();
  const already = existing?.users.find(
    (user) => user.email?.toLowerCase() === email,
  );

  if (already) {
    // Re-running should fix a forgotten password rather than fail.
    const { error } = await supabase.auth.admin.updateUserById(already.id, {
      password,
      email_confirm: true,
    });
    if (error) {
      console.error("Could not update the existing admin user:", error.message);
      process.exit(1);
    }
    console.log(`Password updated for ${email}.`);
    console.log("Sign in at /admin");
    return;
  }

  const { error } = await supabase.auth.admin.createUser({
    email,
    password,
    // Confirmed on creation: there is no inbox round trip to wait on for the
    // account that administers the deployment.
    email_confirm: true,
  });

  if (error) {
    console.error("Could not create the admin user:", error.message);
    process.exit(1);
  }

  console.log(`Admin user created: ${email}`);
  console.log("Sign in at /admin");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
