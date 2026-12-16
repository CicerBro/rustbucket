async function highlightSnippet(url) {
    const source = document.getElementById('snippet-code');
    const response = await fetch(url, { mode: 'same-origin', headers: { Accept: 'application/json' } });
    if (response.status !== 200) return;

    const markup = await response.json();
    if (typeof markup !== 'string') return;

    const template = document.createElement('template');
    template.innerHTML = markup;
    // The snippet may have been edited between the two requests.
    if (template.content.textContent !== source.textContent) return;

    function applyHighlight() {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && selection.containsNode(source, true)) {
            document.addEventListener('selectionchange', applyHighlight, { once: true });
            return;
        }
        source.replaceChildren(template.content);
    }

    applyHighlight();
}

const highlightUrl = document.currentScript.dataset.url;
requestAnimationFrame(() => {
    requestAnimationFrame(() => {
        highlightSnippet(highlightUrl).catch(() => {
            // The original source remains readable when highlighting is unavailable.
        });
    });
});
