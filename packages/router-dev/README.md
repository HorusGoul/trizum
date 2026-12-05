# @trizum/router-dev

Shared tooling for the router packages: [`@trizum/router`](../router), `@trizum/router-core`,
`@trizum/router-history` and `@trizum/router-plugin`. Nothing here ships.

| Task                                         | Command                |
| -------------------------------------------- | ---------------------- |
| Build all four packages, in dependency order | `vp run build`         |
| Their own tests                              | `vp run test`          |
| TanStack conformance tests                   | `vp run test:tanstack` |
| Type tests                                   | `vp run test:types`    |

The conformance tests in `tests/` are TanStack Router's own tests, run against this implementation.

See [`@trizum/router`](../router/README.md) for what the router is and how it differs from upstream,
and [NOTICE](./NOTICE) for attribution.
