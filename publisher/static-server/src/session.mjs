// The server renews this cookie at every sign-in and sign-out. It names nobody and opens nothing.
const current = () => /(?:^|; )decks_visit=([^;]*)/.exec(document.cookie)?.[1] ?? '';

/** Tell this tab when another one signs in or out. `act` receives "out" after a sign-out.
    Each change is told once, and again when someone returns to the tab if `act` answers false. */
export function onSessionChange(act) {
  let seen = current();
  const check = async () => {
    const visit = current();
    if (visit === seen) return;
    const before = seen;
    seen = visit;
    if (await act(visit) === false && seen === visit) seen = before;
  };
  for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, check);
  document.addEventListener('visibilitychange', check);
  // Writing it here wakes the other open windows, which can't see a cookie change.
  try { localStorage.setItem('decks.visit', seen); } catch { /* They still look when someone returns to them. */ }
}
