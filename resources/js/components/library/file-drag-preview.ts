export function setFileDragPreview(transfer: DataTransfer, label: string) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;

    const font = '500 14px system-ui';
    const padding = 12;
    const height = 36;
    context.font = font;
    const textWidth = context.measureText(label).width;
    const width = Math.min(320, Math.ceil(textWidth) + padding * 2);
    if (textWidth > width - padding * 2) {
        const characters = Array.from(new Intl.Segmenter().segment(label), ({ segment }) => segment);
        while (context.measureText(`${characters.join('')}…`).width > width - padding * 2) {
            characters.pop();
        }
        label = `${characters.join('')}…`;
    }

    canvas.width = width;
    canvas.height = height;
    const theme = getComputedStyle(document.documentElement);
    context.fillStyle = theme.getPropertyValue('--popover').trim();
    context.strokeStyle = theme.getPropertyValue('--border').trim();
    context.beginPath();
    context.roundRect(0.5, 0.5, width - 1, height - 1, 8);
    context.fill();
    context.stroke();
    context.fillStyle = theme.getPropertyValue('--popover-foreground').trim();
    context.font = font;
    context.textBaseline = 'middle';
    context.fillText(label, padding, height / 2);

    canvas.className = 'pointer-events-none fixed top-0 left-0 -translate-x-full';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    transfer.setDragImage(canvas, padding, height / 2);
    requestAnimationFrame(() => canvas.remove());
}
