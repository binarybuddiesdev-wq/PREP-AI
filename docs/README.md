# Documentation map

Where each kind of document lives. Add new docs to the folder that already
holds that kind; do not create a new top-level folder.

| Need                                    | Look in                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| Why a design choice was made            | [`adr/`](adr/0000-index.md) (the source of truth for architecture)                 |
| System diagrams, services, NFRs         | [`architecture/`](architecture/README.md)                                          |
| Architecture docs still to be written   | [`architecture/TODO.md`](architecture/TODO.md)                                     |
| Per-endpoint API contracts              | [`../routes/`](../routes/) and [`../routes.md`](../routes.md) (index)              |
| Supplementary API/idempotency contracts | [`routes/`](routes/)                                                               |
| Earlier product/UX decisions (pre-ADR)  | [`decisions/`](decisions/)                                                         |
| Background concepts (auth, webhooks)    | [`concepts/`](concepts/)                                                           |
| Day-by-day work log and open items      | [`WORKLOG.md`](WORKLOG.md)                                                         |
| What the backend implements today       | [`backend-status.md`](backend-status.md)                                           |
| Local containers and Piston             | [`development-containers.md`](development-containers.md), [`runbooks/`](runbooks/) |
| Tests and observability                 | [`testing/`](testing/), [`observability.md`](observability.md)                     |
| Specs and plans for individual features | [`superpowers/`](superpowers/)                                                     |

`../routes/` holds the full endpoint specs and `routes/` here holds shorter
supplements that link back to them. Keep that split rather than moving files,
because skills, ADRs and server docs link to both locations.
