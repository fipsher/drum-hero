// In-page replacements for confirm() and alert(). The Mac app's window (a native WebKit view)
// shows no browser dialogs: confirm() there returns false and alert() shows nothing.

/** Ask a yes/no question; resolves true when the user picks `ok`. Esc or tapping outside = cancel.
 *  Focus starts on `cancel`, so Space or Enter (a drummer reaching for Play) never picks `ok`. */
export function ask(text: string, ok = 'OK', cancel = 'Cancel'): Promise<boolean> {
  return show(text, ok, cancel)
}

/** Show a message with one button. */
export async function tell(text: string): Promise<void> {
  await show(text, 'OK')
}

function show(text: string, ok: string, cancel?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div')
    wrap.className = 'ask-wrap'
    wrap.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true">
        <p class="ask-text"></p>
        <div class="btn-row">
          ${cancel ? '<button class="btn" data-ask="no"></button>' : ''}
          <button class="btn btn-primary" data-ask="yes"></button>
        </div>
      </div>`
    wrap.querySelector('.ask-text')!.textContent = text
    wrap.querySelector('[data-ask="yes"]')!.textContent = ok
    if (cancel) wrap.querySelector('[data-ask="no"]')!.textContent = cancel

    const done = (yes: boolean) => {
      removeEventListener('keydown', onKey, true)
      wrap.remove()
      resolve(yes)
    }
    // Capture phase on window: the screen's own key handlers (pads, Space, arrows) never see keys
    // while the dialog is open. Space, Enter and Tab keep their usual meaning on the focused button.
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      if (e.key === 'Escape') e.preventDefault(), done(false)
    }
    wrap.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-ask]')
      if (b) done(b.dataset.ask === 'yes')
      else if (e.target === wrap) done(false)
    })
    addEventListener('keydown', onKey, true)
    document.body.append(wrap)
    wrap.querySelector<HTMLElement>(cancel ? '[data-ask="no"]' : '[data-ask="yes"]')!.focus()
  })
}
