const button = document.getElementById('copy-snippet-code');
const code = document.getElementById('snippet-code');
const status = document.getElementById('copy-snippet-status');
const source = JSON.parse(button.dataset.snippetSource);
let feedbackTimer;

async function copyCode() {
    clearTimeout(feedbackTimer);
    status.textContent = '';
    try {
        await navigator.clipboard.writeText(source);
        status.textContent = 'Code copied';
    } catch {
        const selection = window.getSelection();
        if (selection) {
            const range = document.createRange();
            range.selectNodeContents(code);
            selection.removeAllRanges();
            selection.addRange(range);
        }
        status.textContent = selection ? 'Copy the selected code' : 'Could not copy the code';
    }
    feedbackTimer = setTimeout(() => {
        status.textContent = '';
    }, 2500);
}

if ('CommandEvent' in window) {
    code.addEventListener('command', (event) => {
        if (event.command === '--copy') void copyCode();
    });
} else {
    button.addEventListener('click', copyCode);
}
button.hidden = false;
