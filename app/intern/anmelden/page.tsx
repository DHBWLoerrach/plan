import { redirect } from "next/navigation";
import { connection } from "next/server";

import { SignInForm } from "@/components/sign-in-form";
import { SiteShell } from "@/components/site-shell";
import { berlinCalendarDay } from "@/lib/domain/calendar-day";
import { getActiveAccount } from "@/lib/internal-auth";

import { dayPageHref, requestedDay, requestedView } from "../heute/day-address";
import { searchParam } from "../search-params";

export default async function SignInPage({ searchParams }: PageProps<"/intern/anmelden">) {
  await connection();
  const raw = await searchParams;
  // Only a valid day and view are carried through: the destination is built here, never taken from the address as it
  // stands.
  const today = berlinCalendarDay();
  // A day asked for stays named: the form may be sent after midnight, when it is no longer today.
  const asked = requestedDay(searchParam(raw, "datum"));
  const destination = dayPageHref({ day: asked ?? today, view: requestedView(searchParam(raw, "ansicht")) }, asked ? null : today);
  // A valid session belongs in the internal area, not in front of the sign-in form again — whoever returns from the
  // public pages stays signed in.
  if (await getActiveAccount()) redirect(destination);
  const passwort = searchParam(raw, "passwort");
  return <SiteShell><section className="search-panel narrow-panel" aria-labelledby="sign-in-heading">
    <p className="eyebrow">Interner Bereich</p><h1 id="sign-in-heading">Anmelden</h1>
    <p>Nutzen Sie Ihre dienstliche E-Mail-Adresse und Ihr lokales Passwort.</p>
    {passwort === "gesetzt" ? <p role="status">Ihr Passwort wurde gespeichert. Sie können sich jetzt anmelden.</p> : null}
    <SignInForm destination={destination} />
  </section></SiteShell>;
}
