import { mountExampleScenario, mountGuidedOpening, mountLivePage } from '../src/designBridge';
import { speakText, stopSpeech } from '../src/services/speech';

const $ = selector => document.querySelector(selector);
const screen = $('#screen');
const app = $('.app');
const TITLES = { welcome: 'Welcome', exampleScenario: 'Example scenario', guidedOpening: 'Guided conversation', direction: 'Who is communicating?', patientCapture: 'BIM to text', doctorPatient: 'Patient’s message', doctorVoice: 'Doctor voice input', doctorText: 'Text to BIM', quick: 'Supported messages & avatar library', history: 'Conversation history', ending: 'End conversation' };
const safeStorage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* Browser storage is optional. */ } },
};
const state = { stage: 'welcome', messages: [], draft: '', active: false, returnStage: 'direction' };
const backStack = [];
const isOverlay = stage => stage === 'history' || stage === 'ending';
let unmountLivePage = null;
let generation = 0;
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
function template(markup) {
  const node = document.createElement('div');
  node.className = 'screen-inner';
  node.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  node.innerHTML = markup;
  return node;
}
function go(stage, remember = true) {
  if (!TITLES[stage]) return;
  if (isOverlay(stage)) {
    if (!isOverlay(state.stage)) state.returnStage = state.stage;
  } else if (stage === 'welcome') {
    backStack.length = 0;
  } else if (remember && !isOverlay(state.stage) && stage !== state.stage) {
    backStack.push(state.stage);
  }
  generation++;
  unmountLivePage?.();
  unmountLivePage = null;
  stopSpeech();
  if (stage !== 'welcome' && stage !== 'exampleScenario') state.active = true;
  state.stage = stage;
  app.classList.remove('rail-open');
  render();
}
function addMessage(sender, text) {
  state.messages.push({ sender, text, at: new Date().toISOString() });
  updateSession();
}
function updateSession() {
  $('#statusText').textContent = state.active ? 'Conversation in progress' : 'Ready';
  $('#statusDot').className = state.active ? 'status-dot live' : 'status-dot';
  $('#railAction').textContent = state.active ? 'View history' : 'New conversation';
  $('#endFromRail').disabled = !state.active;
}
const ICONS = {
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.9 2.6L22.5 19l-2.6.9L19 22.5l-.9-2.6L15.5 19l2.6-.9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-4a1.5 1.5 0 0 1 3 0v6.5c0 4.1-2.9 7-6.8 7-3 0-4.6-1.6-6.2-4.4L4.8 14c-.6-1.1.6-2.2 1.7-1.6L8 13.5"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  chat: '<path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>',
  arrowRight: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  replay: '<path d="M4 12a8 8 0 1 1 2.3 5.7"/><path d="M4 22v-6h6"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z"/>',
  warn: '<path d="M12 3L1.5 21h21z"/><path d="M12 10v5M12 18.2v.01"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  back: '<path d="M12 20V7M5.5 13.5L12 7l6.5 6.5"/>',
  send: '<path d="M3 11l18-8-8 18-2-8z"/>',
};
const icon = (name, size = 18) =>
  `<svg class="ic ic-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;


const LOGOS = {
  'mark-a': { name: 'A · Tilted tile', svg: '<rect x="4" y="4" width="56" height="56" rx="16" transform="rotate(-6 32 32)" fill="#0a0a0a"/><path d="M32 16c-3.5 0-6 2.6-6 6v16.5c0 1.2-1 2.2-2.2 2.2s-2.2-1-2.2-2.2V24.5c0-1.4-1.1-2.5-2.5-2.5s-2.5 1.1-2.5 2.5v17.8c0 3.9 3.2 7.2 7.2 7.2 1.2 0 2.2-1 2.2-2.2V22c0-1.5 1.2-2.7 2.7-2.7S31.5 20.5 31.5 22v18.9c0 6.3-5.1 11.4-11.4 11.4-1.4 0-2.5 1.1-2.5 2.5s1.1 2.5 2.5 2.5c9 0 16.4-7.3 16.4-16.4V22c0-3.3-2.7-6-6-6z" fill="#fff" transform="translate(2.5 1.5) scale(.92)"/>' },
};

function logoSVG(key, size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="SuaraTangan logo">${LOGOS[key].svg}</svg>`;
}

function historyRows(node) {
  const list = node.querySelector('[data-list]');
  if (!state.messages.length) { list.textContent = 'No confirmed messages yet.'; return; }
  state.messages.forEach(item => {
    const row = document.createElement('div');
    row.className = 'history-item';
    row.innerHTML = '<div class="who">' + (item.sender === 'doctor' ? 'DOCTOR' : 'PATIENT') + '</div><p>' + escapeHtml(item.text) + '</p><button class="replay">' + (item.sender === 'doctor' ? 'Review and replay BIM' : 'Listen') + '</button>';
    row.querySelector('button').addEventListener('click', () => {
      if (item.sender === 'doctor') { state.draft = item.text; go('doctorText'); }
      else speakText(item.text);
    });
    list.appendChild(row);
  });
}
function render() {
  app.dataset.stage = state.stage;
  $('#stageTitle').textContent = TITLES[state.stage];
  backButton.hidden = !isOverlay(state.stage) && backStack.length === 0;
  $('#alert').hidden = true;
  updateSession();
  document.querySelectorAll('[data-nav]').forEach(button => {
    if (button.dataset.nav === state.stage) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if (['patientCapture', 'doctorText', 'doctorVoice', 'quick'].includes(state.stage)) {
    const node = template('');
    screen.replaceChildren(node);
    const current = generation;
    const mode = state.stage === 'patientCapture' ? 'patient' : 'text';
    unmountLivePage = mountLivePage(node, mode, state.draft, text => {
      if (current !== generation) return;
      addMessage(mode === 'patient' ? 'patient' : 'doctor', text);
      if (mode === 'patient') go('doctorPatient');
    }, text => { if (current === generation) state.draft = text; }, {
      voice: state.stage === 'doctorVoice', library: state.stage === 'quick',
      onPatientResponse: () => go('patientCapture'),
    });
    return;
  }
  let node;
  switch (state.stage) {
    case 'welcome':
      node = template(`<div class="welcome-hero">
        <div class="hero-globe">${icon('hand', 84)}</div>
        <h1>A clearer way to communicate.</h1>
        <p class="lede">Doctor-guided conversation with Deaf patients, using Bahasa Isyarat Malaysia.</p>
        <div class="welcome-actions">
          <button class="btn btn-primary btn-lg" data-go="guidedOpening">Start a guided conversation ${icon('arrowRight')}</button>
          <button class="scenario-card" type="button" data-go="exampleScenario" aria-labelledby="scenario-title" aria-describedby="scenario-description">
            <span class="scenario-card-icon" aria-hidden="true">${icon('film', 22)}</span>
            <span class="scenario-card-copy">
              <strong id="scenario-title">Try an example scenario</strong>
              <span id="scenario-description">Practise signing to the camera and responding by voice in a sample doctor–patient conversation.</span>
              <span class="scenario-card-action" aria-hidden="true">Open example ${icon('arrowRight', 16)}</span>
            </span>
          </button>
          <button class="btn btn-secondary btn-lg" data-go="patientCapture">${icon('camera', 20)} Translate BIM to text</button>
          <button class="btn btn-secondary" data-go="doctorVoice">Speak or type to BIM</button>
        </div>
      </div>`);
      break;
    case 'exampleScenario':
      node = template('');
      screen.replaceChildren(node);
      screen.scrollTop = 0;
      unmountLivePage = mountExampleScenario(node, () => go('welcome'));
      return;
    case 'guidedOpening':
      node = template('');
      screen.replaceChildren(node);
      screen.scrollTop = 0;
      unmountLivePage = mountGuidedOpening(node, () => go('direction'));
      return;
    case 'direction':
      node = template('<h1>Who is communicating?</h1><p class="lede">Choose a direction to begin. Each translation is checked before sharing.</p><div class="direction-grid"><button class="direction-card" data-go="patientCapture">' + icon('hand', 30) + '<strong>Patient signs</strong><small>Record signs and confirm the translation.</small></button><button class="direction-card" data-go="doctorVoice">' + icon('mic', 30) + '<strong>Doctor speaks</strong><small>Speak or type, review, then play the BIM video.</small></button></div>');
      break;
    case 'doctorPatient': {
      const latest = [...state.messages].reverse().find(item => item.sender === 'patient');
      node = template('<span class="eyebrow">PATIENT’S CONFIRMED MESSAGE</span><div class="candidate-hero"><p class="candidate-text">' + escapeHtml(latest?.text ?? 'No confirmed patient message yet.') + '</p></div><div class="stack"><button class="btn btn-secondary" data-listen>Listen to translation</button><button class="btn btn-primary" data-go="patientCapture">Record another sentence</button><button class="btn btn-secondary" data-go="doctorVoice">Reply by voice</button><button class="btn btn-secondary" data-go="doctorText">Reply by text</button></div>');
      node.querySelector('[data-listen]').disabled = !latest;
      node.querySelector('[data-listen]').addEventListener('click', () => latest && speakText(latest.text));
      break;
    }
    case 'history':
    case 'ending': {
      const ending = state.stage === 'ending';
      node = template('<h1>' + (ending ? 'Review before closing' : 'Conversation history') + '</h1><p class="lede">' + (ending ? 'Closing clears confirmed messages and the current draft from this session.' : 'Only confirmed messages appear here. History is kept in memory for this conversation.') + '</p><div class="history-list" data-list></div><div class="row" style="margin-top:16px"><button class="btn btn-secondary" data-return>Return to conversation</button>' + (ending ? '<button class="btn btn-primary" data-clear>Close and clear</button>' : '') + '</div>');
      historyRows(node);
      node.querySelector('[data-return]').addEventListener('click', () => go(state.returnStage));
      node.querySelector('[data-clear]')?.addEventListener('click', () => {
        state.messages = []; state.draft = ''; state.active = false; state.returnStage = 'direction'; go('welcome');
      });
      break;
    }
  }
  screen.replaceChildren(node);
  screen.scrollTop = 0;
}
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('[data-go]') : null;
  if (target) go(target.dataset.go);
});
$('#railOpen').addEventListener('click', () => app.classList.add('rail-open'));
$('#railClose').addEventListener('click', () => app.classList.remove('rail-open'));
$('#scrim').addEventListener('click', () => app.classList.remove('rail-open'));
function setSidebarMinimized(minimized) {
  app.classList.toggle('rail-minimized', minimized);
  const label = minimized ? 'Expand sidebar' : 'Minimize sidebar';
  $('#railToggle').setAttribute('aria-expanded', String(!minimized));
  $('#railToggle').setAttribute('aria-label', label);
  $('#railToggle').title = label;
}
setSidebarMinimized(safeStorage.get('st-sidebar-minimized') === 'true');
$('#railToggle').addEventListener('click', () => {
  const minimized = !app.classList.contains('rail-minimized');
  setSidebarMinimized(minimized);
  safeStorage.set('st-sidebar-minimized', String(minimized));
});
const scenarioLink = document.createElement('button');
scenarioLink.type = 'button';
scenarioLink.dataset.nav = 'exampleScenario';
scenarioLink.innerHTML = icon('film') + ' Example scenario';
document.querySelector('.rail-nav').appendChild(scenarioLink);
document.querySelectorAll('[data-nav]').forEach(button => {
  const label = button.textContent.trim();
  button.setAttribute('aria-label', label);
  button.title = label;
  for (const child of [...button.childNodes]) {
    if (child.nodeType !== Node.TEXT_NODE) continue;
    const span = document.createElement('span');
    span.className = 'rail-label';
    span.textContent = child.textContent;
    child.replaceWith(span);
  }
});
$('#railAction').addEventListener('click', () => go(state.active ? 'history' : 'guidedOpening'));
$('#endFromRail').addEventListener('click', () => go('ending'));
document.querySelectorAll('[data-nav]').forEach(button => button.addEventListener('click', () => go(button.dataset.nav)));
document.querySelectorAll('.brand-mark').forEach(mark => { mark.innerHTML = logoSVG('mark-a', 22); });
window.addEventListener('pagehide', () => { generation++; unmountLivePage?.(); stopSpeech(); });
const backButton = document.createElement('button');
backButton.type = 'button';
backButton.className = 'back-button';
backButton.innerHTML = `${icon('arrowRight', 16)} Back`;
$('#stageTitle').before(backButton);
backButton.addEventListener('click', () => {
  const previous = isOverlay(state.stage) ? state.returnStage : backStack.pop();
  if (previous) go(previous, false);
});
render();
