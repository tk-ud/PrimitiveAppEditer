def save_active():
    page.keyboard.press('Control+s')
    for _ in range(20):
        time.sleep(0.5)
        if page.locator('.editor-group-container.active .tab.active.dirty').count() == 0:
            return True
    return False

def focus_text_editor():
    page.locator('.editor-group-container.active .monaco-editor .view-lines').first.click(); time.sleep(0.4)

def create_file(relpath, content):
    """relpath relative to the project's functions/ folder."""
    view('Explorer (Ctrl+Shift+E)')
    fn = page.locator('.part.sidebar .monaco-list-row[aria-level="1"][aria-label="functions"]').first
    fn.click(); time.sleep(0.6)
    page.locator('.part.sidebar .action-label[aria-label^="New File"]').first.click(); time.sleep(1)
    page.keyboard.insert_text(relpath); page.keyboard.press('Enter'); time.sleep(2)
    return write_active(content)

def write_active(content):
    focus_text_editor()
    page.keyboard.press('Control+a'); page.keyboard.press('Delete')
    page.evaluate("""t => { const d = new DataTransfer(); d.setData('text/plain', t); document.activeElement.dispatchEvent(new ClipboardEvent('paste', {clipboardData: d, bubbles: true, cancelable: true})); }""", content); time.sleep(0.5)
    ok = save_active()
    page.keyboard.press('Control+w'); time.sleep(0.6)
    if page.get_by_role('button', name="Don't Save").count():
        raise RuntimeError('unsaved')
    return ok

def open_quick(name):
    page.keyboard.press('Control+p'); time.sleep(0.8); page.keyboard.insert_text(name); time.sleep(1.2); page.keyboard.press('Enter'); time.sleep(1.5)
