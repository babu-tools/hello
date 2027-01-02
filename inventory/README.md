# 在庫管理システム

> **このフォルダは STOCKROOM の旧版（v30）です。** 今後の機能追加・改良・不具合修正は、メインの [STOCKROOM v32（じゃんけん ✊）](https://github.com/babu-tools/stockroom-v32) で行います。

Sites バージョン30のソースコードを公開したものです。
元のソースコミット: `57e9626b7ad473875fb6357b69fe25a1842b84b3`
公開日: 2026-10-11

## 機能

- 倉庫在庫、品目、発注元の管理
- 発注、入荷、一部入荷、取消、完了履歴
- ケースとバラの数量管理、帳票印刷
- 音声入力による複数品目の持ち出し
- 同時更新と二重登録への対策、在庫変更履歴
- 完了した発注履歴の14日保存

## 実行環境

React / TypeScript / Vinext / Cloudflare Workers / D1 を使用します。
GitHub Pages は静的ファイルのみを配信するため、このソースを置くだけでは在庫管理は動作しません。実行には別途サーバーとD1の設定が必要です。

Node.js 22.13.0以上とpnpmが必要です。開発・ビルドの詳細は [DEVELOPMENT.md](DEVELOPMENT.md) を参照してください。

```sh
cd inventory
pnpm install --frozen-lockfile
pnpm test
pnpm dev
```

データベースを利用する操作には、DEVELOPMENT.mdの手順でローカルD1へSQLマイグレーションを適用してください。

## 公開内容

アプリ本体、共通UI部品、SQLマイグレーション、テスト、ビルド設定を含みます。実際の在庫データ、認証情報、ローカル実行状態、ビルド成果物は含みません。
Sites固有のプロジェクトIDは公開用設定から削除しています。

## 主なファイル

| ファイル | 役割 |
|---|---|
| app/page.tsx | メイン画面 |
| app/api/route.ts | 在庫・発注・入荷の処理 |
| app/print-report.tsx | 印刷帳票 |
| app/voice-withdraw.tsx | 音声持ち出し画面 |
| lib/voice-withdraw.ts | 発話の品目・数量解析 |
| lib/bulk-withdraw.ts | 一括持ち出し |
| lib/mutations.ts | 同時更新、再送防止、在庫変更記録 |
| lib/retention.ts | 完了履歴の保存期限管理 |
| db/schema.ts | データベース定義 |
| drizzle/ | データベース更新SQL |
| tests/inventory.test.mjs | 在庫処理のテスト |

