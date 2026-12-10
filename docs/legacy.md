# 旧版調査・データ移行

調査対象は Hiro2821/kaiwa-log-app の main、コミット 960d101b4242aae0d45e76519ca8e982e9a407ef。取得したソース上の結果であり、利用中の端末の件数や稼働中のキャッシュは取得していない。

|対象|確認結果|
|---|---|
|ルート|index.html、styles.css、manifest.json、icons/、js/|
|技術|HTML、CSS、JavaScript ES Modules、IndexedDB。旧版の設定画面は「2.0」と表示|
|コード|js/main.js のハッシュルーター、js/db/ に保存処理、js/lib/ にバックアップ・検索・統合など、js/views/ に画面|
|URL|#/、#/people、#/people/:id、#/record/new、#/record/:id、#/record/:id/edit、#/groups、#/groups/:id、#/search、#/settings、#/trash。from、personId、q が文脈を渡す|
|機能|会話作成・編集、自動タイトル、新規下書き、複数人物選択、人物とグループの詳細・統合、検索、次回メモの完了、ゴミ箱、JSON入出力|
|localStorage|取得したコードで使用なし|
|IndexedDB|kaiwa-log-db、バージョン2。records、people、groups は id、settings は key が主キー|
|索引|records.createdAt、multiEntry の personIds・groupIds。people.name、groups.name|
|旧設定|lastBackupAt、draft:new: と人物IDを組み合わせたキー|
|旧PWA|manifest の scope と start_url は ./。取得版にService Worker本体・登録処理なし。過去に端末へインストールされた別版の登録状況は端末で確認する|
|旧バックアップ|appName が kaiwa-log、schemaVersion が 1、exportedAt、people、groups、records。ゴミ箱を含む。settings は旧版の通常JSONの対象外|

## 移行手順

1. 利用中の旧アプリのデータ管理からJSONを書き出し、端末の「ファイル」など非公開の場所に保管する。旧アプリのアイコンやWebサイトデータは保持する。
2. 新版の設定でそのJSONを選ぶ。同じ保存領域にある旧DBを使う場合は「同じ端末の旧DBを確認」を選ぶ。後者は旧設定も含むJSONを先にダウンロードする。保存先を確認する。
3. 人物、会話、次回メモ、グループ、カテゴリー、下書き、同一ID件数を確認する。旧形式は追加のみ。同一IDの差分がある場合も現在の新版レコードを優先する。
4. 新版の復元前JSONを保存し、確認ダイアログを承認する。失敗時はトランザクション全体が取り消される。
5. ホームの会話件数はゴミ箱を除く。ゴミ箱と合わせて旧JSONの records の件数と照合する。複数参加者、本文、日時、要点、メモを数件開いて確認し、新版でもJSONを書き出す。

旧 records.createdAt を会話日時に、personIds を人物参照に、topics をタグに写す。会話ID・人物ID、論理削除日時、人物メモを保持する。旧レコード全体を legacy に保持し、keyPoints・rawVoiceText・追加プロパティも復元用JSONに残す。groupIds と groups は旧グループとして保存する。カテゴリーへの自動変換は行わない。文字列メモと完了状態を持つオブジェクトの双方に対応し、会話IDと配列位置から再現可能なメモIDを作る。

旧DBはバージョンを指定せず開き、存在しなければ作成トランザクションを中止する。対応バージョンは1・2。読み取りは readonly の一括トランザクションで行い接続を閉じる。旧JSONの参照先欠落、重複ID、解釈できない日付・形式は取り込みを中止する。修正するときは原本を残し、複製に対して行う。Safariとホーム画面版の保存領域が異なる場合は、元のアイコンから書き出したJSONを使う。
