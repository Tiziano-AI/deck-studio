// The server renews this cookie at every sign-in and sign-out. It names nobody and opens nothing.
const current = () => /(?:^|; )decks_visit=([^;]*)/.exec(document.cookie)?.[1] ?? '';

/** Tell this tab when another one signs in or out. `act` receives "out" after a sign-out. */
export function onSessionChange(act) {
  const opened = current();
  const check = () => { if (current() !== opened) act(current()); };
  for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, check);
  document.addEventListener('visibilitychange', check);
  // Writing it here wakes the other open windows, which can't see a cookie change.
  try { localStorage.setItem('decks.visit', opened); } catch { /* They still look when someone returns to them. */ }
}
