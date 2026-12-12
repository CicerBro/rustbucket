const button = document.getElementById('copy-snippet-link');
const link = document.getElementById('snippet-link');
const status = document.getElementById('copy-snippet-status');
const snippetButton = document.getElementById('copy-snippet-code');
let feedbackTimer;

async function copyText(text, onFailure) {
    clearTimeout(feedbackTimer);
    status.textContent = '';
    try {
        await navigator.clipboard.writeText(text);
        status.textContent = 'Copied to clipboard';
        feedbackTimer = setTimeout(() => {
            status.textContent = '';
        }, 2500);
    } catch {
        status.textContent = onFailure();
    }
}

function copyLink() {
    return copyText(link.value, () => {
        link.hidden = false;
        link.focus();
        link.select();
        return 'Copy the selected link';
    });
}

if ('CommandEvent' in window) {
    link.addEventListener('command', (event) => {
        if (event.command === '--copy') void copyLink();
    });
} else {
    button.addEventListener('click', copyLink);
}
button.hidden = false;

if (snippetButton) {
    const source = JSON.parse(snippetButton.dataset.snippetSource);
    snippetButton.addEventListener('click', () =>
        copyText(source, () => {
            const range = document.createRange();
            range.selectNodeContents(document.getElementById('snippet-code'));
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            return 'Copy the selected code';
        }),
    );
    snippetButton.hidden = false;
}
