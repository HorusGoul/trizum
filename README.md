# trizum

[![All Contributors](https://img.shields.io/github/all-contributors/HorusGoul/trizum?color=ee8449&style=flat-square)](#contributors)

**Split expenses for trips, groups, and couples.** Add costs together, see who owes what, and settle up without the awkward math.

<p>
  <a href="https://apps.apple.com/app/trizum/id6755971747">
    <img src="./assets/download-on-the-app-store.svg" alt="Download on the App Store" height="40">
  </a>
  <a href="https://play.google.com/store/apps/details?id=app.trizum.capacitor">
    <img src="./assets/get-it-google-play.svg" alt="Get it on Google Play" height="40">
  </a>
  <a href="https://trizum.app">
    <img src="./assets/launch-now-pwa.png" alt="Launch as PWA" height="40">
  </a>
</p>

## ✨ Features

- **Collaborative groups**. Share a link or QR code to add expenses together, with no account needed.
- **Built for trips, groups & couples**. Split equally, by shares, or exact amounts with a built-in calculator, multi-currency conversion, receipt photos, and reusable templates.
- **Easy settling up**. See who should pay whom, mark debts paid, share payment details or supported payment links, and move a debt to another same-currency group.
- **Import from Tricount**. Bring existing groups over in a few taps.
- **Web & mobile**. Available on iOS, Android, and the web in English and Spanish.

## 🚀 Getting Started

Development, CI, and server containers use Node.js 26. Use pnpm through Vite+
(`vp`). Install Vite+ and the Node version recorded in
[`.node-version`](./.node-version), then run from the repository root:

```bash
vp install
vp run dev
```

- **Check or build:** `vp run check`, `vp run test`, and `vp run build`.
- **Set up or troubleshoot tooling:** [Toolchain guide](./docs/agents/toolchain.md).
- **Run native apps:** [Mobile setup](./packages/mobile/docs/development.md).
- **Understand the data flow:** [Architecture](./docs/architecture.md).

## 🤝 Contributing

We welcome contributions! See our [Contributing Guide](./CONTRIBUTING.md) for details on:

- Development setup and workflow
- Code style guidelines
- Testing requirements
- Pull request process

## 📦 Packages

| Package                                                     | Description                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| [`@trizum/pwa`](./packages/pwa)                             | Main web application. React + Vite PWA for iOS, Android, and web |
| [`@trizum/mobile`](./packages/mobile)                       | Native mobile apps wrapper using Capacitor (Android & iOS)       |
| [`@trizum/server`](./packages/server)                       | Sync server. Hono + Automerge repo for WebSocket synchronization |
| [`@trizum/screenshots`](./packages/screenshots)             | Automated screenshot generation for app stores using Playwright  |
| [`@trizum/receipt-benchmark`](./packages/receipt-benchmark) | Compare receipt extraction and verification pipelines            |
| [`@trizum/logging`](./packages/logging)                     | Shared LogTape logging conventions and configuration helpers     |
| [`@trizum/tsconfig`](./packages/tsconfig)                   | Shared TypeScript configuration                                  |

## 📝 License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details.

## Contributors

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://horus.dev/"><img src="https://avatars.githubusercontent.com/u/6759612?v=4?s=100" width="100px;" alt="Horus Lugo"/><br /><sub><b>Horus Lugo</b></sub></a><br /><a href="#infra-HorusGoul" title="Infrastructure (Hosting, Build-Tools, etc)">🚇</a> <a href="#maintenance-HorusGoul" title="Maintenance">🚧</a> <a href="https://github.com/HorusGoul/trizum/commits?author=HorusGoul" title="Code">💻</a> <a href="https://github.com/HorusGoul/trizum/commits?author=HorusGoul" title="Documentation">📖</a> <a href="#design-HorusGoul" title="Design">🎨</a> <a href="#security-HorusGoul" title="Security">🛡️</a> <a href="#tool-HorusGoul" title="Tools">🔧</a> <a href="https://github.com/HorusGoul/trizum/commits?author=HorusGoul" title="Tests">⚠️</a> <a href="#platform-HorusGoul" title="Packaging/porting to new platform">📦</a> <a href="https://github.com/HorusGoul/trizum/issues?q=author%3AHorusGoul" title="Bug reports">🐛</a> <a href="#ideas-HorusGoul" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://mario.nachbaur.dev/contact/"><img src="https://avatars.githubusercontent.com/u/598416?v=4?s=100" width="100px;" alt="Mario Nachbaur"/><br /><sub><b>Mario Nachbaur</b></sub></a><br /><a href="#ideas-marionauta" title="Ideas, Planning, & Feedback">🤔</a> <a href="https://github.com/HorusGoul/trizum/commits?author=marionauta" title="Code">💻</a> <a href="#design-marionauta" title="Design">🎨</a> <a href="https://github.com/HorusGoul/trizum/commits?author=marionauta" title="Tests">⚠️</a> <a href="https://github.com/HorusGoul/trizum/pulls?q=is%3Apr+reviewed-by%3Amarionauta" title="Reviewed Pull Requests">👀</a> <a href="https://github.com/HorusGoul/trizum/issues?q=author%3Amarionauta" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/ddavestic"><img src="https://avatars.githubusercontent.com/u/322580291?v=4?s=100" width="100px;" alt="ddavestic"/><br /><sub><b>ddavestic</b></sub></a><br /><a href="https://github.com/HorusGoul/trizum/issues?q=author%3Addavestic" title="Bug reports">🐛</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->
