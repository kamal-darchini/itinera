# Next small build after HOTEL-1 (Kamal, live 2026-11-23)
Passed Kamal's live test on rev 00210/00212: reopen keeps picks, total answered, premium economy check.
- Feature: a close (×) on each compared version (tile and board column) to drop it, free, undoable.
- Feature: the selected flight or hotel is always the first card in every group/tab (flights too, each leg).
- Bug: on Your plan the flights appeared at the bottom of the page; flights stay at the top of the plan (the AI may order the other parts).
- Bug: no Itinera icon in the browser tab (favicon). Add the Itinera mark as app/icon.svg (+ a PNG/ICO fallback and apple-touch icon), served past the sign-in proxy (/login must show it too).
  (PL check: /favicon.ico and /icon.svg both return 200 past the sign-in; icon.svg is the proper mark, but favicon.ico is only 229 bytes, likely a near-empty image Chrome picks first. Regenerate favicon.ico (16/32/48) and an apple-icon.png from icon.svg, or drop the .ico.)
