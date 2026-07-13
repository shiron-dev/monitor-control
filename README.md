# Monitor Control

Windows で動くモニター明るさ制御ホストと、同じ API を利用する `Tauri` デスクトップ UI / `Stream Deck+` プラグインを持つプロジェクトです。  
現時点の完成対象は `Windows` で、`macOS` は将来同じローカル HTTP API を実装する形で拡張できる構成にしています。

## 構成

- `services/monitor-host-windows`
  Windows 用のローカル常駐ホストです。`DDC/CI` で外部モニターの明るさを操作します。
- `services/monitor-host-macos`
  将来の `macOS` 実装用プレースホルダです。
- `apps/desktop-ui`
  `Tauri` ベースのデスクトップ UI です。ローカルホスト API に接続してモニター一覧と明るさ変更を行います。
- `apps/streamdeck-plugin`
  `Stream Deck+` プラグインです。モニター制御自体は行わず、ローカルホスト API を呼び出します。
- `packages/core`
  `.NET` / `TypeScript` で共有する型と API 契約です。
- `scripts`
  セットアップと起動を簡単にする PowerShell スクリプトです。

## 前提条件

### Windows ホストのみ使う場合

- `Windows 10/11`
- `.NET 8 SDK` 以降

### Tauri UI まで使う場合

- `Node.js 20` 以降
- `npm`
- `Rust / cargo`
- `Visual Studio Build Tools` の `Desktop development with C++`
- Rust は `x86_64-pc-windows-msvc` を推奨

### Stream Deck+ プラグインも使う場合

- `Elgato Stream Deck`
- `Stream Deck+`
- `Node.js 24` 以降
- `@elgato/cli`

## セットアップ

まず PowerShell でリポジトリのルートへ移動して、次を実行してください。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

Tauri の Windows 前提を `Chocolatey` でまとめて入れる場合は、管理者権限の PowerShell で次を実行してください。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-prereqs.ps1
```

このスクリプトは次を行います。

- `.NET SDK` の存在確認
- ソリューションの `restore`
- ソリューションの `build`
- `node` / `npm` の存在確認
- `npm install`
- `cargo` がない場合の警告表示

`Windows` ホストだけ先に試したい場合は、フロントエンド依存の確認を省略できます。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -SkipDesktopDependencies
```

ビルドだけ後回しにしたい場合:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -SkipBuild
```

## Windows ホストの起動

セットアップ後、ローカル API ホストは次で起動できます。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-host.ps1
```

起動後の既定 URL は `http://127.0.0.1:45683` です。

### Windows ログオン時に自動起動する

ホストを一度起動し、現在の Windows ユーザーのスタートアップに登録する場合:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\register-host-startup.ps1
```

登録解除:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\register-host-startup.ps1 -Unregister
```

登録先は `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` です。ログオン時は `scripts\start-host-hidden.ps1` が実行され、既に `127.0.0.1:45683` が Listen 済みなら二重起動しません。

## デスクトップ UI の起動

`Node.js` と `Rust` を入れてセットアップ済みなら、次で `Tauri` UI を起動できます。

```powershell
Set-Location .\apps\desktop-ui
npm run tauri dev
```

`cl.exe` や `link.exe` が見つからない環境では、Visual Studio 開発者環境を読み込んでから起動するため、次のスクリプトを使ってください。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-tauri-dev.ps1
```

### Tauri ビルドで `dlltool.exe` エラーが出る場合

現在の環境で `cargo -vV` を確認したところ、Rust のホストが `x86_64-pc-windows-gnu` になっていました。  
この状態だと `dlltool.exe` 不足で `Tauri` の Windows ビルドに失敗しやすいです。

推奨対応:

1. `Visual Studio Build Tools` をインストールする
2. `Desktop development with C++` を有効にする
3. Rust を `x86_64-pc-windows-msvc` で使う

このプロジェクトには `apps/desktop-ui/src-tauri/.cargo/config.toml` を追加してあり、Tauri 側は `msvc` ターゲットを使う前提にしています。

## Stream Deck+ プラグイン

`apps/streamdeck-plugin` にプラグイン本体があります。

- `com.shiron.monitor-control.sdPlugin`
- `src`
- `rollup.config.mjs`
- `package.json`

このプラグインはモニターを直接制御せず、ローカルホスト API に接続します。  
そのため、使用前に必ず `scripts/run-host.ps1` でホストを起動してください。

公式の Getting Started ベースで使う場合の流れ:

```powershell
Set-Location .\apps\streamdeck-plugin
npm install
npm install -g @elgato/cli
streamdeck link .\com.shiron.monitor-control.sdPlugin
npm run watch
```

## ローカル API

- `GET /health`
- `GET /monitors`
- `GET /monitors/{id}`
- `POST /monitors/{id}/brightness` - 指定モニターの brightness 値を直接設定
- `POST /monitors/brightness` - 全モニターを指定割合に設定し、各モニターの `min` / `max` に合わせてスケール

ホストは `127.0.0.1` に bind し、loopback からのアクセスだけを許可します。  
同じコンピューター上のデスクトップ UI と Stream Deck+ プラグインはトークン入力なしで接続できます。
