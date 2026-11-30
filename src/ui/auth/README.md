# Login & OAuth

## Flow

1. Visit `/` without a valid session cookie → client auto-mints a guest session
   via `POST /api/session` and starts chatting immediately (guest-first)
2. Guest users get the allowance set by `guestTurnLimit` in
   `src/config/guest-turns.ts`, tracked via a signed `socratink-guest-turns` cookie.
   Only a send the tutor admits (202) counts; a busy, invalid or failed send
   does not. Past the limit, answers to an open question card (and its Hint or
   I don't know) are still admitted for `guestCardGrace` more turns, so a guest
   can finish the question they are in. Any other send in that window gets a
   `guest_card_only` 403; past the grace every send gets `guest_turn_limit`
   Each admitted guest turn returns the new count in `X-Socratink-Guest-Turns`.
   A Cancel that stops a reply gives that turn back and returns the lowered
   count the same way; the tutor never reads the canceled message or its
   partial reply.
   For the last three turns, a quiet line above the composer says how many are
   left, then that the guest turns are used. It hides under an open card and
   when the gate card shows. A reload shows no line until the next turn
3. When a send exceeds the allowance, typed text returns to the locked composer
   and an inline auth gate card appears
   with sign-in buttons for the configured providers (`/api/auth/providers`);
   with no provider configured the generic failed-request turn shows instead.
   On `guest_card_only` with a card open, the card stays usable and the gate
   card says so.
   A card or steering answer stays out of the composer; the gate card says it
   wasn't sent, and the card is still there after sign-in
4. Clicking a sign-in button navigates to `/api/auth/:provider/login`, which
   initiates PKCE OAuth with the provider
5. On successful callback, the server resolves the account (new signup or
   returning user), sets the session cookie, and redirects to `/`
6. `/login.html` remains for explicit OAuth sign-in (no email field until magic-link ships)
7. Menu **Sign out** goes to `/api/session/logout`, which clears the cookie

## Session Re-keying

- **New signup**: guest UUID becomes the durable `socratink_users.id`. Zero re-keying.
- **Returning user**: session cookie updates to the durable UUID. A
  `socratink_user_aliases` row maps the guest UUID so existing conversations remain
  accessible, `GET /api/session` reports the aliases so the client keeps the
  stored conversation id. Model routing stays on the operator route.

Chat conversation ids are `${userId}:${nonce}`. The chat-access middleware
checks aliases for returning users. Foreign ids return 403.

## Accepted limits

- The turn counter is a signed client cookie, so clearing cookies restarts
  the guest allowance. The gate is a conversion nudge, not abuse control.
- The server trusts the send's shape for the card grace: a send that looks
  like a card answer may use it, whether or not a card is open. The grace is
  capped, and clearing cookies restarts the allowance anyway.

## Files

- `../login.html`, `../login.tsx`, `../login.css` — explicit login page
- `../session.ts` — browser session helpers
- `../chat-gate.tsx`, `../chat-gate.css` — inline auth gate card
- `../brand-wordmark.png` — shared product wordmark
- `../../server/oauth.ts` — in-tree OAuth module (PKCE, Google, GitHub)
- `../../server/auth-db.ts` — user, account, and alias storage
- `../../server/guest-turns.ts` — turn cap middleware
- `../../config/auth.ts` — OAuth environment configuration
