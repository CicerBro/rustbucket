const button = document.getElementById('copy-snippet-link');
const link = document.getElementById('snippet-link');
const status = document.getElementById('copy-snippet-status');
let feedbackTimer;

async function copyLink() {
    clearTimeout(feedbackTimer);
    status.textContent = '';
    try {
        await navigator.clipboard.writeText(link.value);
        status.textContent = 'Copied to clipboard';
        feedbackTimer = setTimeout(() => {
            status.textContent = '';
        }, 2500);
    } catch {
        link.hidden = false;
        link.focus();
        link.select();
        status.textContent = 'Copy the selected link';
    }
}

if ('CommandEvent' in window) {
    link.addEventListener('command', (event) => {
        if (event.command === '--copy') void copyLink();
    });
} else {
    button.addEventListener('click', copyLink);
}
button.hidden = false;
