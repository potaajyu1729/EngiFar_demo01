# EngiFar Team Skill Check

チーム全員で Web 開発技術をチェックし、技術のバランスをロケットの飛距離として可視化する Deno アプリです。

## 起動

```sh
deno run --allow-net --allow-read --allow-env server.js
```

`http://localhost:8000` を開きます。Supabase 未設定でもメモリ保存で動くため、画面確認ができます。

## Deno Deploy

GitHub リポジトリを Deno Deploy に接続し、エントリーポイントに `server.js` を指定します。次の環境変数を設定すると Supabase に保存されます。

- `SUPABASE_URL`: Supabase プロジェクト URL
- `SUPABASE_SERVICE_ROLE_KEY`: サーバー専用キー。ブラウザへ公開しないでください

API キーは `server.js` や `public/` に書かず、Deno Deploy の **Settings > Environment Variables** に登録してください。`.env` や実際のキーを GitHub にコミットしないでください。

Supabase SQL Editor で以下を実行してください。

```sql
create table rooms (room_id text primary key, code text unique not null, phase text not null default 'lobby', created_at timestamptz not null default now());
create table members (room_id text references rooms(room_id) on delete cascade, user_id text primary key, name text not null, entered boolean not null default false, created_at timestamptz not null default now());
create table answers (room_id text references rooms(room_id) on delete cascade, user_id text references members(user_id) on delete cascade, quiz_id text not null, value text not null, correct boolean not null, domain text not null, primary key (room_id, user_id, quiz_id));
```

## API

- `POST /createRoom`: 部屋を作成
- `POST /joinRoomID`: `code` または `roomId` と `name` で参加
- `POST /entry`: 入室後の参加確定
- `POST /start`: 全員 entry 済みなら開始
- `GET /getQuiz`: 問題取得
- `POST /answerQuiz`: クイズ回答
- `GET /result`: 個人・チーム結果取得
- `GET /state`: 画面更新用の状態取得

問題は `server.js` の `quizzes` 配列を編集してください。正解判定はサーバー側で行います。

## クイズの進行

1. 1問につき10秒間、画面のタイマーが進みます。
2. 選択肢を押すと仮回答になり、10秒以内は変更できます。時間切れの瞬間に自動確定し、正誤と正答を5秒表示します。
3. 回答済みのメンバーはロケット待機画面で、未回答メンバーを待ちます。
4. 全員の entry がそろった後、ホストがクイズ開始を押すと全員が同時に開始します。
5. 全員の回答がそろうと5秒のカウントダウンが始まり、チームの飛距離に応じてロケットが発射されます。
6. 発射アニメーション後に個人結果とチーム結果を表示します。
