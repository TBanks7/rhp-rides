/** The coordinator's one shared password. */
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signIn } from "@/actions/coordinator";
import { PasswordForm } from "@/components/password-form";
import { getCoordinator } from "@/lib/auth";

export const metadata: Metadata = { title: "Coordinator" };

export default async function LoginPage() {
  if (await getCoordinator()) redirect("/board");
  return (
    <>
      <h1 className="text-heading">Coordinator</h1>
      <p className="mt-2 mb-8 text-ink-soft">This page is for the ride coordinator only.</p>
      <PasswordForm action={signIn} />
    </>
  );
}
