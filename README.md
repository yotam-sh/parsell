# Parsell

A live stock treemap you can make your own. Open the page, see the market as tiles
sized by company value and colored by how much each stock moved, and add any stock
from any exchange with a single button. Sign up to keep your board at your own address.

> Status: **foundation stage.** Product decisions are recorded; no application code yet.
> See the [roadmap](docs/roadmap.md) for what comes next.

## What it does

- **Treemap first.** The homepage is the treemap, for guests and members alike.
  Guests get an example board they can customize right away; saving it requires an account.
- **One button to add a stock.** Search across exchanges (NYSE, Nasdaq, Tel Aviv and more)
  the way a trading-platform search works.
- **Every session, honestly labelled.** Pre-market, regular, after-hours and overnight
  (Blue Ocean ATS) prices, each tile marked with its session and how fresh its price is.
- **Your own address.** Members get a route such as `/yourname`, protected by a passkey.
  Each map is private by default and can be made public.
- **View only.** Parsell never places trades.

## Documentation

Start at the [documentation index](docs/README.md). Key entry points:

| Document | Read it to learn |
|---|---|
| [Vision and scope](docs/product/vision-and-scope.md) | What Parsell is and is not |
| [Decision records](docs/decisions/README.md) | Why every major choice was made |
| [Market sessions and data freshness](docs/domain/market-sessions.md) | How sessions, exchanges and price ages are modelled |
| [Team](docs/team.md) | The agent squad and who owns what |
| [Git workflow](docs/process/git-workflow.md) | Branches, commits and pull requests |

## Planned stack

Python 3.14 + FastAPI backend, Svelte 5 + TypeScript frontend, SQLite storage, passkey
login, deployed as one Docker container on TrueNAS SCALE behind a Cloudflare Tunnel.
The reasoning for each choice lives in the [decision records](docs/decisions/README.md).

## License

[MIT](LICENSE)
