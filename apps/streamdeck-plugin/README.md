# Stream Deck+ Plugin

This plugin now follows the official Stream Deck SDK getting-started layout:

- `com.shiron.monitor-control.sdPlugin/`: compiled plugin payload consumed by Stream Deck
- `src/`: TypeScript source for the plugin runtime
- `rollup.config.mjs`: build pipeline for the plugin runtime
- `package.json`: scripts for `build`, `watch`, and `link`

## Setup

The official SDK documentation currently recommends:

- `Node.js` 24 or higher
- Stream Deck 7.1 or higher
- `@elgato/cli`

Typical workflow:

```powershell
npm install
npm install -g @elgato/cli
streamdeck link .\com.shiron.monitor-control.sdPlugin
npm run watch
```

## Behavior

- encoder rotation: adjust brightness in small steps
- key press: bump brightness by a larger step
- property inspector: configure local host URL and monitor id
- selecting `All displays` adjusts every reachable monitor together
- monitor control is still delegated to the local desktop host API
