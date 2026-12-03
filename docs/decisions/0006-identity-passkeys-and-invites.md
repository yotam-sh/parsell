# 0006. Identity: passkeys, chosen usernames, invite codes

- Status: Accepted
- Date: 2026-12-03
- Deciders: owner, lead

## Context

Members get a memorable route (`/<username>`) and must be able to return to it from any
device. The owner chose **chosen name + login**, with **passkeys** as the login method.
Sign-up is **invite-only while Parsell runs on free, personal-use data**, and must be
switchable to open sign-up later ([ADR 0002](0002-product-scope.md)).

## Options considered

| Option | For | Against |
|---|---|---|
| **Passkeys (WebAuthn)** | No password stored on the server, nothing to leak or reuse; phishing-resistant by design; synced across devices by iCloud Keychain, Google Password Manager and 1Password. | Users who lose every device and have no synced passkey need a recovery path. Requires HTTPS (already provided by Cloudflare). |
| Username + password | Familiar. | Password hashes to protect, credential stuffing to rate-limit, and no email server for resets. |
| Both | Most flexible. | Twice the code and attack surface for a small audience. |

## Decision

### Login
- **Passkeys only**, implemented with the `webauthn` Python library (Duo Labs).
- **Discoverable credentials** with user verification required, so "Sign in" is one tap,
  without typing a username.
- A member can register **several passkeys** (phone, laptop, security key).

### Recovery
- At sign-up the member receives **10 one-time recovery codes**, shown once and stored only
  as hashes. A recovery code signs them in so they can register a new passkey.
- The owner can reset an account from the admin command line as a last resort.

### Usernames
- 3 to 30 characters: lowercase ASCII letters, digits and single hyphens; must start with a
  letter. ASCII only, so lookalike Unicode characters cannot impersonate another member.
- A **reserved list** prevents collisions with app routes and confusing names
  (`api`, `assets`, `login`, `signup`, `settings`, `admin`, `about`, `help`, `guest`,
  `health`, `static`, `_app`, and similar). The list lives in code with a test.

### Sign-up gate
- Setting `SIGNUP_MODE` is `invite` (launch) or `open`.
- Invite codes are single-use, expire (default 14 days), and are created with an admin
  command (`parsell invites create`). No admin web UI at launch: one less surface to secure.

### Sessions
- Opaque random session token (256 bits) in a cookie marked `HttpOnly`, `Secure`,
  `SameSite=Lax`; stored hashed server-side; sliding expiry of 30 days; revocable.
- State-changing requests also require a matching `Origin` header.
- Login and sign-up endpoints are rate-limited per client IP, taken from Cloudflare's
  `CF-Connecting-IP` header, trusted only because traffic arrives through the tunnel.

### Configuration
- The passkey relying-party ID and origin come from configuration (`PUBLIC_ORIGIN`), not
  from request headers, because TLS terminates at Cloudflare and the app sees plain HTTP.

## Consequences

- No passwords anywhere in the system.
- Opening sign-up is a one-line configuration change.
- Recovery codes are the member's responsibility; the UI must make saving them clear.
- We would revisit if members report being locked out despite recovery codes.
