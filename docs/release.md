# GitHub Pages 公開・ロールバック手順（担当 Muse）

## 公開前

開発ブランチは redesign/v2。作業コピーでは旧版のルートに手を加えず、新版を v2/ に配置した。ソース保存用ローカルタグは archive/pre-conversation-v2。元コミットは 960d101b4242aae0d45e76519ca8e982e9a407ef。リポジトリの保存と端末JSONの保存をそれぞれ行う。

1. リリースZIPを別フォルダに展開する。index.html、sw.js、.nojekyll、.gitignore が直下にあることを確認する。
2. ローカルHTTPで起動し、匿名データで旧版移行・バックアップ・ロック・オフライン・更新を試す。Safariとホーム画面版をそれぞれ確認する。クラウド同期を案内する場合は docs/cloud.md の実サービス試験を行う。
3. ChatGPTによるソース審査とユーザー承認を得る。Museが本番ブランチとPagesの実際の配信設定を確認し、切替直前のコミットと旧ソースタグをリモートに保存する。審査前に main にマージしない。
4. まず既存アプリと別パスで確認し、切替時はZIP直下の静的ファイルを配信元直下に配置する。ZIP・実データ・バックアップJSON・トークンをコミットしない。SQLは管理者がSupabase側でのみ実行する。GitHub Pagesの配信元を既存設定に合わせる。
5. HTTPSの公開URLで相対パス、manifestのスコープ、初回取得、更新を確認する。新規インストールはiOS Safariの共有メニューから「ホーム画面に追加」。既存のホーム画面アイコンからも確認する。

## 旧版への復旧

1. 新版で追加したデータを新版JSONに保存する。旧版は新版JSONを直接読めない。自動的な逆変換は提供していない。
2. Museが直前の公開変更を revert し、保存した旧版コミットのアプリをPagesへ配信する。旧サイトの記録は旧DBを開いて確認する。
3. 新版を旧版と同じパスに配信した場合、旧版にはService Worker更新コードがない。復旧リリースに下記の一時的な sw.js を同じパスに置く。静的キャッシュのみ解放し、登録を解除する。対象スコープの新版をオンラインで開き、更新確認後にタブ・ホーム画面版を閉じて開き直す。

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const prefix = 'conversation-shell-' + self.registration.scope + '-';
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix)) await caches.delete(key);
  }
  await self.registration.unregister();
})()));
```

サイトデータ削除は旧DB・新版DBを両方消す可能性がある。更新のみを目的に実施しない。旧端末データを失っている場合は保管していた旧版JSONを旧版へ読み込む。手順の本番実行・実機での復旧は未検証。
