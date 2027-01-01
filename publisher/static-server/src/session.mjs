// The server renews this cookie at every sign-in and sign-out. It names nobody and opens nothing.
export const visit = () => /(?:^|; )decks_visit=([^;]*)/.exec(document.cookie)?.[1] ?? '';
/** Whether it was a sign-out that began this visit. */
export const signedOut = value => value.startsWith('out');

/** Wake the other open windows, which can't see a cookie change. */
export function announce() {
  try { localStorage.setItem('decks.visit', visit()); } catch { /* They still look when someone returns to them. */ }
}

/** Tell this tab when another one signs in or out: `act` receives the new visit.
    Each change is told once, and again when someone returns to the tab if `act` answers false.
    Returns the function that looks for a change. */
export function onSessionChange(act) {
  // The page names the visit it was made for: another may have begun while it was loading. One that refuses another
  // site's form can't name it, and counts from now.
  const made = document.documentElement.dataset.visit ?? visit();
  let seen = visit() && made;
  // If loading it again didn't help, something keeps this cookie from the server, and the page must not go on trying.
  if (seen !== visit()) try {
    const tried = `${made} ${visit()}`;
    if (sessionStorage.getItem('decks.tried') === tried) seen = visit();
    sessionStorage.setItem('decks.tried', tried);
  } catch { seen = visit(); } // Without storage nobody can tell whether it was tried.
  // Not at once: Safari drops a reload asked for while it is still bringing back a page it kept.
  const check = () => setTimeout(async () => {
    const now = visit();
    if (now === seen) return;
    seen = now;
    // A page made after a sign-out shows nobody signed in. That stays true when the cookie runs out.
    if (!now && signedOut(made)) return;
    if (await act(now) === false && seen === now) seen = undefined;
  });
  for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, check);
  document.addEventListener('visibilitychange', check);
  check();
  announce();
  return check;
}
