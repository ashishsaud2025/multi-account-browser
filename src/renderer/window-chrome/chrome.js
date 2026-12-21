const $ = (id) => document.getElementById(id);
let menuLabels = '';

function apply(state) {
  if (!state) return;
  $('title').textContent = state.title;
  $('title').title = state.title;
  const toggle = $('maximize-toggle');
  toggle.title = state.maximized ? 'Restore' : 'Maximize';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.classList.toggle('maximized', state.maximized);
  const labels = JSON.stringify(state.menus);
  if (labels === menuLabels) return;
  menuLabels = labels;
  $('menus').replaceChildren(...state.menus.map((label) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 't-label-sm';
    button.textContent = label;
    button.setAttribute('aria-haspopup', 'menu');
    button.onclick = () => {
      const { left, bottom } = button.getBoundingClientRect();
      chromeApi.menu(label, left, bottom);
    };
    return button;
  }));
}

for (const action of ['minimize', 'maximize-toggle', 'close']) $(action).onclick = () => chromeApi.action(action);
chromeApi.onState(apply);
chromeApi.get().then(apply);
