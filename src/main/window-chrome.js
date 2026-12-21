const CHROME_HEIGHT = 36;

const inputKeys = { arrowleft: 'left', arrowright: 'right', arrowdown: 'down', arrowup: 'up', ' ': 'space' };

function matches(input, accelerator) {
  const keys = accelerator.toLowerCase().split('+');
  const key = keys.pop();
  const pressed = input.key?.toLowerCase();
  const primary = 'cmdorctrl';
  return key === (inputKeys[pressed] || pressed)
    && Boolean(input.control) === (keys.includes('ctrl') || keys.includes('control') || keys.includes(primary))
    && Boolean(input.shift) === keys.includes('shift')
    && Boolean(input.alt) === keys.includes('alt')
    && !input.meta;
}

// Route window shortcuts through the detached menu commands.
function dispatchShortcut(event, input, template) {
  if (input.type !== 'keyDown' || input.isComposing) return;
  for (const group of template) {
    const item = group.submenu.find((command) => command.enabled !== false && command.accelerator
      && typeof command.click === 'function' && matches(input, command.accelerator));
    if (!item) continue;
    event.preventDefault();
    if (!input.isAutoRepeat) item.click();
    return;
  }
}

module.exports = { CHROME_HEIGHT, dispatchShortcut };
