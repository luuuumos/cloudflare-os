// 日本語をはじめとするIME入力では、変換候補を確定するのにEnterを押す。この確定Enterが
// 「送信」や「保存」として扱われると、文章を書いている途中で送信されてしまう。
//
// 対策をアプリ全体で1箇所に置くのは、変換中のキーがどれも例外なくIMEのものだから。
// Enterは確定、矢印は候補選択、Escapeは変換の取り消しで、いずれもアプリが横取りして
// よいものではない。個々のハンドラに同じ判定を撒くより、原理を1箇所で表現するほうが
// 見落としが出ない。

/**
 * このキーイベントがIMEのものか（変換中の打鍵、または変換を確定する打鍵か）。
 *
 * 変換中のkeydownでは `isComposing` が true になる。ただし環境によっては、変換確定の
 * Enterの直前に `compositionend` が先に発火し、その確定Enterのkeydownでは既に false に
 * なっている。`isComposing` だけを見ると、この確定Enterを取りこぼす。
 *
 * 確定Enterは `keyCode` が 229（IMEが処理したキー）のままなので併用する。`keyCode` は
 * 非推奨だが、「IMEが消費したキー」を見分ける手掛かりが他に無いため、互換性対応として
 * 残している。
 *
 * 独自のcomposition状態は持たない。フラグを自前で立てると、変換のキャンセルやフォーカス
 * 移動で状態が残り、以後の入力が送信できなくなる後始末が必要になる。
 */
export function isImeCompositionKey(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean {
  return event.isComposing || event.keyCode === 229
}

/**
 * IMEが処理中のキーがアプリのハンドラへ届かないようにする。起動時に1回だけ呼ぶ。
 *
 * `document` のキャプチャフェーズで止める。Reactはルートコンテナにリスナを付けるので、
 * その手前で `stopPropagation()` すれば、どのコンポーネントの `onKeyDown` にも届かない。
 *
 * `preventDefault()` は呼ばない。既定動作を止めるとIME本来の文字入力・候補選択・変換確定
 * まで妨げてしまう。ここで止めたいのは「アプリがそのキーに反応すること」だけ。
 */
export function installImeCompositionGuard(target: Document = document): void {
  target.addEventListener('keydown', (event) => {
    if (isImeCompositionKey(event)) event.stopPropagation()
  }, true)
}
