// The server renews this cookie at every sign-in and sign-out. It names nobody and opens nothing.
export const visit = () => /(?:^|; )decks_visit=([^;]*)/.exec(document.cookie)?.[1] ?? '';

/** Tell this tab when another one signs in or out. `act` receives "out" after a sign-out.
    Each change is told once, and again when someone returns to the tab if `act` answers false. */
export function onSessionChange(act) {
  let seen = visit();
  // Not at once: Safari drops a reload asked for while it is still bringing back a page it kept.
  const check = () => setTimeout(async () => {
    const now = visit();
    if (now === seen) return;
    const before = seen;
    seen = now;
    if (await act(now) === false && seen === now) seen = before;
  });
  for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, check);
  document.addEventListener('visibilitychange', check);
  // Writing it here wakes the other open windows, which can't see a cookie change.
  try { localStorage.setItem('decks.visit', seen); } catch { /* They still look when someone returns to them. */ }
}
