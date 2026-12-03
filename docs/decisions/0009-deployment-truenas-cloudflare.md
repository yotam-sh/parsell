# 0009. Deployment: Portainer stack on TrueNAS SCALE behind Cloudflare Tunnel

- Status: Accepted
- Date: 2026-12-03
- Deciders: owner, lead

## Context

The owner hosts Parsell on **TrueNAS SCALE** (confirmed) with **Cloudflare** in front, and
manages containers on it with **Portainer**. SCALE runs apps on Docker; Portainer deploys
Docker Compose projects as "stacks" and can keep a stack in sync with a compose file in a Git
repository. Passkeys require HTTPS. Live quotes use a WebSocket. The database is a single
SQLite file.

## Options considered

| Option | For | Against |
|---|---|---|
| **Cloudflare Tunnel** (`cloudflared` connects outward to Cloudflare) | No inbound ports opened on the home network; Cloudflare provides HTTPS certificates; hides the home IP; proxies WebSockets. | Depends on Cloudflare's availability; Cloudflare sees traffic in clear text at its edge. |
| Port forward + Cloudflare proxy + local TLS (Caddy) | Independent TLS end to end. | Opens a port on the home network and exposes the home IP to scanning; certificate management on the NAS. |

## Decision

- **One Docker image** built in stages: a Node stage builds the frontend, a slim Python
  stage runs the backend and serves the built frontend. Runs as a non-root user and exposes
  a health endpoint (`/api/health`) for the container health check.
- **Compose project** (`deploy/compose.yaml`) with two services, `parsell` and `cloudflared`
  (tunnel token from an environment variable set in Portainer, never in the repository),
  deployed as a **Portainer stack**.
- **Updates through Portainer's Git polling**: the stack points at `deploy/compose.yaml` in
  this repository, and Portainer checks it periodically. A release changes the image tag in
  that file; Portainer notices and redeploys. Polling needs no inbound connection to the NAS,
  unlike a deploy webhook, which would have to be exposed to the internet.
- **Data** lives on a dedicated TrueNAS dataset mounted at `/data`. Backups are ZFS
  snapshots of that dataset. SQLite is crash-safe, so a snapshot taken mid-write restores
  like a power cut: consistent, with at most the last in-flight write lost.
- **Images** are built by GitHub Actions and published to GitHub Container Registry on
  tagged releases; the NAS pulls a tag. The image contains no secrets.
- **Cloudflare settings**: no caching for `/api`; long caching for fingerprinted static
  assets; WebSockets enabled; no HTML or JavaScript rewriting features (they break
  integrity and the single-page app).

## Consequences

- Deploying an update is: tag a release, let CI publish the image, commit the new tag to
  `deploy/compose.yaml`; Portainer redeploys on its next poll. Every deployment is therefore a
  reviewed commit, and rolling back is reverting it.
- Nothing on the home network is reachable except through the tunnel.
- If the NAS is in Israel, the reported Israel-only restriction on TASE's API stops mattering
  for a future real-time TASE source.
