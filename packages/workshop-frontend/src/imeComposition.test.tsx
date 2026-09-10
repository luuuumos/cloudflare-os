// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

// IMEの変換確定Enterでメッセージが誤送信される問題（issue #61）の回帰テスト。
//
// 判定そのものと、ガードがReactのハンドラまで届かせないことの両方を見る。実IMEの検証は
// 別枠（手動）で、ここで確かめているのはイベントを模擬したときの振る舞い。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { installImeCompositionGuard, isImeCompositionKey } from './imeComposition'

const testGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
testGlobal.IS_REACT_ACT_ENVIRONMENT = true

/**
 * keydownを1つ作る。`keyCode` は `KeyboardEventInit` に無いので後から生やす
 * （変換確定のEnterを見分けるのに要る。imeComposition.ts のコメント参照）。
 */
function keydown(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
  const { keyCode, ...rest } = init
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...rest })
  if (keyCode !== undefined) Object.defineProperty(event, 'keyCode', { get: () => keyCode })
  return event
}

describe('isImeCompositionKey', () => {
  it('変換中の打鍵をIMEのものと見なす', () => {
    expect(isImeCompositionKey(keydown({ key: 'Enter', isComposing: true, keyCode: 229 }))).toBe(true)
  })

  it('compositionendが先行してisComposingがfalseでも、確定Enterを見分ける', () => {
    // issueが「見落とさないでください」と名指ししている境界ケース。
    expect(isImeCompositionKey(keydown({ key: 'Enter', isComposing: false, keyCode: 229 }))).toBe(true)
  })

  it('変換を伴わない素のEnterは通す', () => {
    expect(isImeCompositionKey(keydown({ key: 'Enter', isComposing: false, keyCode: 13 }))).toBe(false)
  })

  it('英数字の入力を妨げない', () => {
    expect(isImeCompositionKey(keydown({ key: 'a', isComposing: false, keyCode: 65 }))).toBe(false)
  })
})

describe('installImeCompositionGuard', () => {
  let container: HTMLDivElement | undefined
  let root: Root | undefined

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    container = undefined
    root = undefined
  })

  /** ガードを入れたうえでtextareaを描画し、Reactのハンドラが受けたキーを記録する。 */
  function mountGuardedTextarea(): { textarea: HTMLTextAreaElement; seen: string[] } {
    const seen: string[] = []
    container = document.createElement('div')
    document.body.append(container)

    // 本番と同じく document 全体に1回入れる。afterEach で外さないのは、
    // 本番でも外さない（起動時に1回きり）ため。テスト間で持ち越しても
    // 判定は純関数なので副作用が無い。
    installImeCompositionGuard()

    root = createRoot(container)
    act(() => {
      root!.render(
        <textarea
          defaultValue=""
          onKeyDown={(e) => {
            seen.push(e.key)
            // 送信側と同じく既定動作を止める。入力欄に文字が残るかを見たいので、
            // ガードが効いていればここには来ない。
            if (e.key === 'Enter' && !e.shiftKey) e.preventDefault()
          }}
        />,
      )
    })
    return { textarea: container.querySelector('textarea')!, seen }
  }

  it('変換中のEnterはハンドラに届かない', () => {
    const { textarea, seen } = mountGuardedTextarea()
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: true, keyCode: 229 }))
    expect(seen).toEqual([])
  })

  it('変換確定のEnterはハンドラに届かず、確定した文字が入力欄に残る', () => {
    const { textarea, seen } = mountGuardedTextarea()
    textarea.value = '今日は'
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 229 }))
    expect(seen).toEqual([])
    expect(textarea.value).toBe('今日は')
  })

  it('確定後に改めて押したEnterは、確定済みの全文を持ったまま1度だけ通る', () => {
    const { textarea, seen } = mountGuardedTextarea()

    textarea.value = '今日は'
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 229 }))
    textarea.value = '今日はいい天気です'
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 229 }))
    expect(seen).toEqual([])

    // 変換確定のあと、ユーザーが改めて押したEnter。ここは無視してはいけない。
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 13 }))
    expect(seen).toEqual(['Enter'])
    expect(textarea.value).toBe('今日はいい天気です')
  })

  it('変換中の候補選択・変換取り消しもアプリに奪われない', () => {
    const { textarea, seen } = mountGuardedTextarea()
    for (const key of ['ArrowDown', 'ArrowUp', 'Escape', 'Backspace']) {
      textarea.dispatchEvent(keydown({ key, isComposing: true, keyCode: 229 }))
    }
    expect(seen).toEqual([])
  })

  it('変換をキャンセルしたあと、通常のEnterで送信できる', () => {
    const { textarea, seen } = mountGuardedTextarea()
    textarea.dispatchEvent(keydown({ key: 'Escape', isComposing: true, keyCode: 229 }))
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 13 }))
    expect(seen).toEqual(['Enter'])
  })

  it('フォーカスを移したあとも状態が残らない', () => {
    const { textarea, seen } = mountGuardedTextarea()
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: true, keyCode: 229 }))
    textarea.dispatchEvent(new FocusEvent('blur', { bubbles: false }))
    textarea.dispatchEvent(keydown({ key: 'Enter', isComposing: false, keyCode: 13 }))
    expect(seen).toEqual(['Enter'])
  })

  it('Shift+Enter・修飾キー付き・英数字入力に回帰がない', () => {
    const { textarea, seen } = mountGuardedTextarea()
    textarea.dispatchEvent(keydown({ key: 'Enter', shiftKey: true, isComposing: false, keyCode: 13 }))
    textarea.dispatchEvent(keydown({ key: 'Enter', metaKey: true, isComposing: false, keyCode: 13 }))
    textarea.dispatchEvent(keydown({ key: 'k', metaKey: true, isComposing: false, keyCode: 75 }))
    textarea.dispatchEvent(keydown({ key: 'a', isComposing: false, keyCode: 65 }))
    expect(seen).toEqual(['Enter', 'Enter', 'k', 'a'])
  })
})
