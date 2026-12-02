/* SuaraTangan design mock — vanilla JS, zero dependencies, zero network.
   Everything here is fake: timers, recognition, voice levels, playback.
   The real engines and services are NOT connected to this file. */

'use strict';

const STAGES = ['welcome', 'introduction', 'direction', 'question', 'patientCapture', 'patientProcessing',
  'patientConfirm', 'phraseConfirm', 'doctorPatient', 'doctorVoice', 'doctorListening', 'doctorText',
  'doctorConfirm', 'bimPlayback', 'quick', 'history', 'ending'];

const TITLES = {
  welcome: 'Welcome', introduction: 'Introduction', direction: 'Who is communicating?',
  question: 'Medical question', patientCapture: 'BIM to text', patientProcessing: 'Checking your signs',
  patientConfirm: 'Check your translation', phraseConfirm: 'Group your words',
  doctorPatient: 'Patient’s message', doctorVoice: 'Doctor voice input', doctorText: 'Doctor text input',
  doctorListening: 'Listening…', doctorConfirm: 'Confirm your message', bimPlayback: 'BIM playback',
  quick: 'Quick medical messages', history: 'Conversation history', ending: 'End of conversation',
};

const QUICK = {
  'General consultation': ['What problem are you experiencing?', 'How long have you had this problem?', 'Do you have any allergies?'],
  'Medical history': ['Do you have asthma?', 'Are you pregnant?', 'Do you have high blood pressure?'],
  'Examination instructions': ['Please sit down', 'Show me where it hurts', 'Open your mouth'],
  'Communication assistance': ['Please wait for assistance', 'I will write it down', 'Do you understand?'],
};

const state = {
  stage: 'welcome',
  messages: [],
  candidate: null,
  draft: '',
  recording: false,
  timers: null,
  orbAnim: null,
  playback: null,
};

const $ = selector => document.querySelector(selector);
const screen = $('#screen');
const app = $('.app');

/* ---------- helpers ---------- */

function go(stage) {
  stopAnimations();
  state.stage = stage;
  render();
}

function stopAnimations() {
  if (state.timers) { clearInterval(state.timers); state.timers = null; }
  if (state.orbAnim) { cancelAnimationFrame(state.orbAnim); state.orbAnim = null; }
  if (state.playback) { clearInterval(state.playback); state.playback = null; }
  state.recording = false;
}

function alertError(message) {
  const box = $('#alert');
  box.textContent = message;
  box.hidden = false;
}

function clearAlert() { $('#alert').hidden = true; }

function addMessage(sender, text) {
  state.messages = [...state.messages, { sender, text, at: new Date().toISOString() }];
}

/* ---------- screens ---------- */

function render() {
  clearAlert();
  app.dataset.stage = state.stage;
  $('#stageTitle').textContent = TITLES[state.stage];
  $('#statusText').textContent = state.messages.length ? 'Conversation in progress' : 'Ready';
  $('#statusDot').className = state.messages.length ? 'status-dot live' : 'status-dot';
  const running = !['welcome', 'ending'].includes(state.stage);
  $('#railAction').textContent = running ? 'View history' : 'New conversation';
  $('#endFromRail').disabled = !running;
  document.querySelectorAll('.demo-list button').forEach(button =>
    button.classList.toggle('active', button.dataset.stage === state.stage));
  screen.replaceChildren(SCREENS[state.stage]());
  screen.scrollTop = 0;
}

const SCREENS = {

  welcome() {
    const node = template(`
      <div class="welcome-hero">
        <div class="hero-globe">👋</div>
        <h1>A clearer way to communicate.</h1>
        <p class="lede">Doctor-guided conversation with Deaf patients, using Bahasa Isyarat Malaysia.</p>
        <div class="welcome-actions">
          <button class="btn btn-primary btn-lg" data-go="patientCapture">📷&ensp;Translate BIM to text</button>
          <button class="btn btn-secondary btn-lg" data-go="introduction">Start a guided conversation →</button>
        </div>
      </div>`);
    return node;
  },

  introduction() {
    return template(`
      <div class="center-block">
        <div class="hero-globe" style="width:150px;height:150px;font-size:58px;">✋</div>
        <h1>Welcome to SuaraTangan</h1>
        <p class="lede">This screen faces the patient. A short BIM introduction plays here, explaining what will happen next.</p>
        <div class="welcome-actions">
          <button class="btn btn-primary btn-lg" data-go="direction">▶&ensp;Play introduction</button>
          <button class="btn btn-secondary" data-go="direction">Skip</button>
        </div>
        <p class="mock-note">Mock introduction — no video is loaded.</p>
      </div>`);
  },

  direction() {
    return template(`
      <span class="eyebrow">INTRODUCTION DONE</span>
      <h1>Who is communicating?</h1>
      <p class="lede">Turn the screen toward the right person before continuing.</p>
      <div class="direction-grid">
        <button class="direction-card" data-go="patientCapture">
          <span class="glyph">🤟</span><strong>Patient signs</strong>
          <small>The patient signs to the camera and checks the translation.</small>
        </button>
        <button class="direction-card" data-go="doctorVoice">
          <span class="glyph">🎙</span><strong>Doctor speaks</strong>
          <small>The doctor speaks or types, then confirms the BIM message.</small>
        </button>
      </div>`);
  },

  question() {
    return template(`
      <span class="eyebrow">QUESTION FOR THE PATIENT</span>
      <h1>What problem are you experiencing?</h1>
      <div class="center-block">
        <div class="playback-visual live">🎬</div>
        <p class="mock-note">Mock BIM playback — the question plays as a sign video here.</p>
      </div>
      <div class="stack">
        <button class="btn btn-secondary" data-replay>↻&ensp;Replay question</button>
        <button class="btn btn-primary btn-lg" data-go="patientCapture">📷&ensp;Start patient response</button>
      </div>`);
  },

  patientCapture() {
    const node = template(`
      <span class="eyebrow">PATIENT SIGNS · CAMERA</span>
      <h1>Record your signs</h1>
      <div class="camera-frame">
        <div class="camera-idle" data-idle>
          <div class="lens">📷</div>
          <span>Camera preview appears here</span>
        </div>
        <div class="rec-badge" hidden data-badge><span class="rec-dot"></span> RECORDING</div>
        <div class="rec-timers" hidden data-timers>
          <span data-timer-pause>Pause: 0.0s</span>
          <span>Next word 1s · Stop 2s</span>
          <span data-timer-words>0 words</span>
        </div>
      </div>
      <div class="capture-foot">
        <p class="capture-hint">Pause 1 second between words; 2 seconds to finish. Nothing is saved.</p>
        <button class="btn btn-primary btn-lg" data-record>📷&ensp;Start recording</button>
      </div>`);
    const idle = node.querySelector('[data-idle]');
    const badge = node.querySelector('[data-badge]');
    const timers = node.querySelector('[data-timers]');
    const button = node.querySelector('[data-record]');
    const pauseEl = node.querySelector('[data-timer-pause]');
    const wordsEl = node.querySelector('[data-timer-words]');

    node.querySelector('[data-record]').addEventListener('click', () => {
      if (state.recording) {
        stopAnimations();
        go('patientProcessing');
        return;
      }
      state.recording = true;
      idle.hidden = true; badge.hidden = false; timers.hidden = false;
      button.textContent = '⏹  Stop & review';
      let elapsed = 0, words = 0;
      state.timers = setInterval(() => {
        elapsed += 0.1;
        pauseEl.textContent = `Pause: ${(elapsed % 4).toFixed(1)}s`;
        if (elapsed % 4 < 0.15 && elapsed > 1) { words++; wordsEl.textContent = `${words} word${words === 1 ? '' : 's'}`; }
      }, 100);
    });
    node.querySelector('[data-replay]')?.addEventListener('click', () => alertError('Mock replay — nothing is connected.'));
    return node;
  },

  patientProcessing() {
    // Fake a short processing beat, then land on a canned confirmation.
    setTimeout(() => { if (state.stage === 'patientProcessing') { state.candidate = 'I have pain in my stomach and a fever.'; go('patientConfirm'); } }, 1600);
    return template(`
      <div class="processing">
        <div class="dot-wave live">${'<i></i>'.repeat(60)}</div>
        <h1 style="margin:0">Checking your signs…</h1>
        <p class="mock-note">Mock recognition — this would run the real model in the app.</p>
      </div>`);
  },

  patientConfirm() {
    const node = template(`
      <span class="eyebrow">CHECK BEFORE SHARING</span>
      <h1>Is this what you mean?</h1>
      <div class="candidate-hero">
        <span class="eyebrow">YOUR MESSAGE</span>
        <p class="candidate-text">I have pain in my stomach and a fever.</p>
        <p class="candidate-sub">Saya mengalami sakit perut dan demam.</p>
        <div class="uncertain-flag">⚠ Uncertain translation — check carefully</div>
        <p class="confidence-line">Model confidence 74% · mock value</p>
      </div>
      <div class="row">
        <button class="btn btn-secondary" data-go="patientCapture">↻&ensp;Record again</button>
        <button class="btn btn-primary btn-lg" data-confirm>✓&ensp;Yes, confirm</button>
      </div>
      <button class="btn btn-quiet btn-block" data-go="phraseConfirm" style="margin-top:12px">See the word-group editor variant</button>`);

    node.querySelector('[data-confirm]').addEventListener('click', () => {
      addMessage('patient', 'I have pain in my stomach and a fever.');
      go('doctorPatient');
    });
    return node;
  },

  phraseConfirm() {
    const node = template(`
      <span class="eyebrow">CHECK BEFORE SHARING</span>
      <h1>Group your words</h1>
      <p class="lede">Your words were recognised. Drag them into groups so each body part has the right description — or accept the suggestion below.</p>
      <div class="phrase-board">
        <div class="phrase-row">
          <span class="eyebrow" style="width:100%">GROUP 1</span>
          <span class="phrase-slot body">Stomach</span><span class="phrase-joiner">+</span>
          <span class="phrase-slot">Pain</span>
        </div>
        <div class="phrase-row">
          <span class="eyebrow" style="width:100%">GROUP 2</span>
          <span class="phrase-slot body">Head</span><span class="phrase-joiner">+</span>
          <span class="phrase-slot">Pain</span>
        </div>
      </div>
      <div class="row">
        <button class="btn btn-secondary" data-go="patientCapture">↻&ensp;Record again</button>
        <button class="btn btn-primary btn-lg" data-confirm>✓&ensp;Yes, confirm</button>
      </div>`);

    node.querySelector('[data-confirm]').addEventListener('click', () => {
      addMessage('patient', 'I have pain in my stomach and pain in my head.');
      go('doctorPatient');
    });
    return node;
  },

  doctorPatient() {
    const latest = [...state.messages].reverse().find(item => item.sender === 'patient');
    return template(`
      <span class="eyebrow">PATIENT’S CONFIRMED MESSAGE</span>
      <div class="candidate-hero">
        <span class="eyebrow">CONFIRMED</span>
        <p class="candidate-text">${latest?.text ?? 'No patient message yet.'}</p>
        <p class="candidate-sub">Confirmed by the patient before you see it.</p>
      </div>
      <div class="stack">
        <button class="btn btn-secondary" data-go="patientCapture">📷&ensp;Record another sentence</button>
        <button class="btn btn-secondary" data-go="doctorVoice">🎙&ensp;Reply by voice</button>
        <button class="btn btn-secondary" data-go="doctorText">⌨&ensp;Reply by text</button>
      </div>`);
  },

  doctorVoice() {
    const node = voiceScreen('What would you like to say?', 'TAP TO SPEAK');
    return node;
  },

  doctorListening() {
    const node = voiceScreen(state.draft || 'Listening…', 'TAP TO STOP');
    node.querySelector('[data-orb]').classList.add('listening');
    // Fake live level ring.
    const orb = node.querySelector('[data-orb]');
    let t = 0;
    const draw = () => {
      t += 0.08;
      orb.style.transform = `scale(${1 + Math.sin(t) * 0.02})`;
      state.orbAnim = requestAnimationFrame(draw);
    };
    state.orbAnim = requestAnimationFrame(draw);
    // Fake words appearing into the draft.
    if (!state.draftTimer) {
      const words = ['How', 'long', 'have', 'you', 'had', 'the', 'headache?'];
      let index = 0;
      state.draftTimer = setInterval(() => {
        if (index >= words.length) { clearInterval(state.draftTimer); state.draftTimer = null; return; }
        state.draft = words.slice(0, ++index).join(' ');
        if (state.stage === 'doctorListening') node.querySelector('[data-draft]').textContent = state.draft;
      }, 650);
    }
    return node;
  },

  doctorText() {
    const node = template(`
      <span class="eyebrow">DOCTOR MESSAGE</span>
      <h1>Type your message</h1>
      <div class="source-hero">
        <div class="source-hero-head"><span class="eyebrow">DRAFT</span></div>
        <textarea data-input rows="6" placeholder="Enter a medical message…">How long have you had the headache?</textarea>
      </div>
      <div class="stack">
        <button class="btn btn-primary btn-lg" data-review>Review message →</button>
        <button class="btn btn-secondary" data-go="quick">✨&ensp;Quick medical messages</button>
      </div>`);
    node.querySelector('[data-review]').addEventListener('click', event => {
      state.draft = node.querySelector('[data-input]').value.trim();
      if (!state.draft) { alertError('Type a message before reviewing.'); return; }
      go('doctorConfirm');
    });
    return node;
  },

  doctorConfirm() {
    const node = template(`
      <span class="eyebrow">CHECK EVERY WORD BEFORE THE PATIENT SEES IT</span>
      <h1>Is this exactly what you said?</h1>
      <div class="source-hero">
        <div class="source-hero-head">
          <span class="eyebrow">YOUR MESSAGE · ENGLISH</span>
          <button class="btn btn-quiet" data-listen>🔊&ensp;Listen</button>
        </div>
        <textarea data-edit rows="4">${state.draft || 'How long have you had the headache?'}</textarea>
      </div>
      <div class="target-strip"><span class="lang-arrow">→</span> BAHASA ISYARAT MALAYSIA</div>
      <ul class="checklist">
        <li>The full message matches a reviewed BIM video</li>
        <li>Names, doses and times are correct</li>
        <li>The patient can ask for repetition or help</li>
      </ul>
      <div class="row">
        <button class="btn btn-secondary" data-go="doctorText">✎&ensp;No · edit</button>
        <button class="btn btn-secondary" data-go="doctorVoice">↻&ensp;Redo voice</button>
      </div>
      <button class="btn btn-primary btn-lg btn-block" data-send style="margin-top:12px">✓&ensp;Yes · confirm and translate</button>`);

    node.querySelector('[data-listen]').addEventListener('click', () => alertError('Mock speech — no audio in this design file.'));
    node.querySelector('[data-send]').addEventListener('click', event => {
      const text = node.querySelector('[data-edit]').value.trim();
      if (!text) { alertError('The message is empty. Type or speak first.'); return; }
      addMessage('doctor', text);
      go('bimPlayback');
    });
    return node;
  },

  bimPlayback() {
    const latest = [...state.messages].reverse().find(item => item.sender === 'doctor');
    const node = template(`
      <div class="playback-stage">
        <span class="playback-kicker">BIM PLAYBACK · MOCK</span>
        <p class="playback-message">${latest?.text ?? 'Your confirmed message plays here.'}</p>
        <div class="playback-visual live" data-visual>🎬</div>
        <div class="playback-bar">
          <button class="icon-btn" data-replay aria-label="Replay">↻</button>
          <progress max="100" value="0" data-progress></progress>
          <span data-percent>0%</span>
        </div>
      </div>
      <button class="btn btn-primary btn-lg btn-block" data-go="patientCapture" style="margin-top:16px">📷&ensp;Start patient response</button>`);

    const progressEl = node.querySelector('[data-progress]');
    const percentEl = node.querySelector('[data-percent]');
    let value = 0;
    state.playback = setInterval(() => {
      value = Math.min(100, value + 2);
      progressEl.value = value;
      percentEl.textContent = `${Math.floor(value)}%`;
      if (value >= 100) { clearInterval(state.playback); state.playback = null; }
    }, 120);
    node.querySelector('[data-replay]').addEventListener('click', () => {
      value = 0; progressEl.value = 0;
      clearInterval(state.playback);
      state.playback = setInterval(() => {
        value = Math.min(100, value + 2);
        progressEl.value = value; percentEl.textContent = `${Math.floor(value)}%`;
        if (value >= 100) { clearInterval(state.playback); state.playback = null; }
      }, 120);
    });
    return node;
  },

  quick() {
    const node = template(`
      <span class="eyebrow">REVIEWED BIM MESSAGES</span>
      <h1>Quick medical messages</h1>
      <div class="quick-tabs" data-tabs></div>
      <div class="quick-search">🔍<input data-search placeholder="Find a message" aria-label="Search quick messages"></div>
      <div class="quick-list" data-list></div>`);

    const tabs = node.querySelector('[data-tabs]');
    const list = node.querySelector('[data-list]');
    const search = node.querySelector('[data-search]');
    let category = Object.keys(QUICK)[0];

    const draw = () => {
      const filter = search.value.toLowerCase();
      tabs.replaceChildren(...Object.keys(QUICK).map(key => {
        const button = document.createElement('button');
        button.textContent = key;
        if (key === category) button.className = 'active';
        button.addEventListener('click', () => { category = key; draw(); });
        return button;
      }));
      const items = QUICK[category].filter(text => text.toLowerCase().includes(filter));
      list.replaceChildren(...(items.length ? items.map(text => {
        const item = document.createElement('button');
        item.className = 'quick-item';
        item.innerHTML = `<span class="glyph">💬</span><span>${text}</span>`;
        item.addEventListener('click', () => { addMessage('doctor', text); go('bimPlayback'); });
        return item;
      }) : [Object.assign(document.createElement('p'), { className: 'mock-note', textContent: 'No message matches that search.' })]));
    };
    search.addEventListener('input', draw);
    draw();
    return node;
  },

  history() {
    const node = template(`
      <span class="eyebrow">THIS CONVERSATION</span>
      <h1>Conversation history</h1>
      <div class="history-list" data-list></div>
      <button class="btn btn-secondary btn-block" data-back style="margin-top:16px">←&ensp;Return to conversation</button>`);
    const list = node.querySelector('[data-list]');
    if (!state.messages.length) {
      list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty-state', textContent: 'No confirmed messages yet.' }));
    } else {
      list.replaceChildren(...state.messages.map(item => {
        const row = document.createElement('div');
        row.className = 'history-item';
        row.innerHTML = `<div class="who">${item.sender === 'doctor' ? 'DOCTOR' : 'PATIENT'}</div><p>${item.text}</p>
          <button class="replay">▶&ensp;Replay</button>`;
        row.querySelector('.replay').addEventListener('click', () => alertError('Mock replay — nothing is connected.'));
        return row;
      }));
    }
    node.querySelector('[data-back]').addEventListener('click', () => go(state.messages.length ? 'doctorPatient' : 'welcome'));
    return node;
  },

  ending() {
    const node = template(`
      <span class="eyebrow">BEFORE CLOSING</span>
      <h1>Review before closing</h1>
      <p class="lede">Check the confirmed messages. Closing removes all temporary session data from this device.</p>
      <div class="history-list" data-list style="max-height:38vh"></div>
      <div class="row" style="margin-top:16px">
        <button class="btn btn-secondary" data-continue>←&ensp;Continue conversation</button>
        <button class="btn btn-primary btn-lg" data-close>✕&ensp;Close and clear</button>
      </div>`);
    const list = node.querySelector('[data-list]');
    list.replaceChildren(...(state.messages.length
      ? state.messages.map(item => {
          const row = document.createElement('div');
          row.className = 'history-item';
          row.innerHTML = `<div class="who">${item.sender === 'doctor' ? 'DOCTOR' : 'PATIENT'}</div><p>${item.text}</p>`;
          return row;
        })
      : [Object.assign(document.createElement('div'), { className: 'empty-state', textContent: 'No confirmed messages.' })]));
    node.querySelector('[data-continue]').addEventListener('click', () => go('doctorPatient'));
    node.querySelector('[data-close]').addEventListener('click', () => {
      state.messages = [];
      state.draft = '';
      go('welcome');
    });
    return node;
  },
};

/* ---------- shared voice screen ---------- */

function voiceScreen(heading, orbLabel) {
  const node = template(`
    <div class="voice-wrap">
      <div class="lang-row"><span class="lang-pill">🇸🇬 English</span><span class="lang-arrow">→</span><span class="lang-pill">🇲🇾 BIM</span></div>
      <p class="voice-draft" data-draft>${heading}</p>
      <p class="voice-sub">Speak naturally, then stop. Two seconds of silence opens the confirmation.</p>
      <button class="voice-orb" data-orb aria-label="${orbLabel.toLowerCase()}">🎙</button>
      <p class="voice-status">${state.stage === 'doctorListening' ? 'RECORDING' : 'TAP TO SPEAK'}</p>
      <div class="side-actions">
        <button class="icon-btn" data-go="doctorText" aria-label="Switch to text input">⌨</button>
        <button class="icon-btn" data-go="quick" aria-label="Quick messages">✨</button>
        <button class="icon-btn" data-go="history" aria-label="History">🕘</button>
      </div>
    </div>`);
  node.querySelector('[data-orb]').addEventListener('click', () => {
    if (state.stage === 'doctorVoice') { state.draft = ''; go('doctorListening'); }
    else { go('doctorConfirm'); }
  });
  return node;
}

/* ---------- plumbing ---------- */

function template(markup) {
  const wrapper = document.createElement('div');
  wrapper.className = 'screen-inner';
  wrapper.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  wrapper.innerHTML = markup;
  return wrapper;
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-go]');
  if (target) { go(target.dataset.go); return; }
});

$('#railOpen').addEventListener('click', () => app.classList.add('rail-open'));
$('#scrim').addEventListener('click', () => app.classList.remove('rail-open'));
$('#railClose').addEventListener('click', () => app.classList.remove('rail-open'));
$('#railAction').addEventListener('click', () => {
  app.classList.remove('rail-open');
  go(state.messages.length ? 'history' : 'introduction');
});
$('#endFromRail').addEventListener('click', () => { app.classList.remove('rail-open'); go('ending'); });

document.querySelectorAll('.rail-nav button').forEach(button =>
  button.addEventListener('click', () => {
    app.classList.remove('rail-open');
    const stage = button.dataset.nav;
    go(state.messages.length || stage === 'patientCapture' ? stage : 'introduction');
  }));

/* demo switcher */
const demoList = $('#demoList');
demoList.replaceChildren(...STAGES.map(stage => {
  const button = document.createElement('button');
  button.dataset.stage = stage;
  button.textContent = TITLES[stage];
  button.addEventListener('click', () => {
    demoList.hidden = true;
    $('#demoToggle').setAttribute('aria-expanded', 'false');
    go(stage);
  });
  return button;
}));
$('#demoToggle').addEventListener('click', () => {
  demoList.hidden = !demoList.hidden;
  $('#demoToggle').setAttribute('aria-expanded', String(!demoList.hidden));
});

render();
