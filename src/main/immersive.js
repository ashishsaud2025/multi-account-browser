const EDGE_SIZE = 6;
const HIDE_DELAY = 220;
const SLIDE_TIME = 180;

function createHoverEdge(edge, size) {
  let revealed = false;
  let keepUntil = 0;

  function update(point, bounds, now, pinned = false) {
    const x = point.x - bounds.x;
    const y = point.y - bounds.y;
    const inside = x >= 0 && x < bounds.width && y >= 0 && y < bounds.height;
    const distance = edge === 'top' ? y : x;
    if (pinned || (inside && distance < (revealed ? size : EDGE_SIZE))) {
      keepUntil = now + HIDE_DELAY;
      revealed = true;
    } else if (now >= keepUntil) revealed = false;
    return revealed;
  }

  function reset() { revealed = false; keepUntil = 0; }
  return { update, reset };
}

function slidePosition(from, to, elapsed) {
  const t = Math.min(1, Math.max(0, elapsed / SLIDE_TIME));
  const easing = 1 - (1 - t) ** 3;
  return Math.round(from + (to - from) * easing) || 0;
}

function isLeftHot(point, bounds) {
  return point.x >= bounds.x && point.x < bounds.x + EDGE_SIZE
    && point.y >= bounds.y && point.y < bounds.y + bounds.height;
}

module.exports = { createHoverEdge, slidePosition, isLeftHot };
