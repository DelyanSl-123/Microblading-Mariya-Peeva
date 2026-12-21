/**
 * "Not found" page: the address of a procedure the admin added after the last build
 * (procedure/<slug>/ has no built page yet) goes on to procedure.html?p=<slug>, which shows it.
 */
import { missingProcedureRedirect } from '../lib/procedure-page.ts';

export function redirectMissingProcedure(win: Window = window): void {
  const to = missingProcedureRedirect(win.location, import.meta.env.BASE_URL);
  if (to) win.location.replace(to);
}
