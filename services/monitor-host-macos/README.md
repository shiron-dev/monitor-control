# macOS Host Placeholder

This directory is intentionally reserved for the future `macOS` monitor host.

The desktop UI and Stream Deck+ plugin already target the shared local HTTP API, so a future macOS host only needs to implement the same endpoints:

- `GET /health`
- `GET /monitors`
- `GET /monitors/{id}`
- `POST /monitors/{id}/brightness`
