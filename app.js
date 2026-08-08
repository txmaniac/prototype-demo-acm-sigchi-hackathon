const sidebar = document.querySelector('#sidebar');
const sidebarOpen = document.querySelector('#sidebar-open');
const sidebarClose = document.querySelector('#sidebar-close');
const sidebarScrim = document.querySelector('#sidebar-scrim');
const historyList = document.querySelector('#history-list');
const newChatButton = document.querySelector('#new-chat');
const allChatsButton = document.querySelector('#all-chats');
const projectsButton = document.querySelector('#projects');
const railNewChatButton = document.querySelector('#rail-new-chat');
const railAllChatsButton = document.querySelector('#rail-all-chats');
const railProjectsButton = document.querySelector('#rail-projects');
const recentSheet = document.querySelector('#recent-sheet');
const recentArrow = document.querySelector('#recent-arrow');
const showHistoryButton = document.querySelector('#show-history');
const filterGroupButtons = document.querySelectorAll('.filter-group-toggle');
const filterEnableButtons = document.querySelectorAll('.filter-enable');
const filterOptionButtons = document.querySelectorAll('.filter-option');
const chatTitle = document.querySelector('#chat-title');
const chatScroll = document.querySelector('#chat-scroll');
const emptyState = document.querySelector('#empty-state');
const messagesElement = document.querySelector('#messages');
const allChatsView = document.querySelector('#all-chats-view');
const allChatsList = document.querySelector('#all-chats-list');
const chatMain = document.querySelector('.chat-main');
const composer = document.querySelector('#composer');
const prompt = document.querySelector('#prompt');
const attachButton = document.querySelector('.attach-button');
const microphoneButton = document.querySelector('.microphone-button');
const sendButton = document.querySelector('.send-button');
const fileInput = document.querySelector('#file-input');
const attachmentTray = document.querySelector('#attachment-tray');
const composerRegion = document.querySelector('.composer-region');
const stopButton = document.querySelector('#stop-button');
const status = document.querySelector('#status');
const summaryDrawer = document.querySelector('#summary-drawer');
const summaryToggle = document.querySelector('#summary-toggle');
const summaryClose = document.querySelector('#summary-close');
const summaryScrim = document.querySelector('#summary-scrim');
const summaryCells = document.querySelector('#summary-cells');
const scaffoldingLayer = document.querySelector('#scaffolding-layer');

const STORAGE_KEY = 'prawns-koliwada-conversations-v2';
const LEFT_DRAWER_SESSION_KEY = 'prawns-koliwada-left-drawer-collapsed';
const RIGHT_DRAWER_SESSION_KEY = 'prawns-koliwada-summary-drawer-visible';
const USER_ID_STORAGE_KEY = 'prawns-koliwada-user-id';
const LEVEL_ONE_FOCUS = true;
const defaultStatus = 'Enter to send · Shift + Enter for a new line';

function initializeFilterSelections() {
  filterEnableButtons.forEach((button) => {
    const group = button.closest('.filter-group');
    const enabled = button.getAttribute('aria-checked') === 'true';

    group.classList.toggle('is-disabled', !enabled);
    group.querySelectorAll('.filter-option').forEach((option) => {
      option.setAttribute('aria-pressed', String(enabled));
    });
  });
}

initializeFilterSelections();

let threads = loadThreads();
let activeThreadId = threads[0]?.id || createThread().id;
let selectedFiles = [];
let generationToken = 0;
let pendingMessageElement = null;
let recognition = null;
let mediaRecorder = null;
let mediaStream = null;
let recordingTimer = null;
let recordingStartedAt = 0;
let transcriptBeforeRecording = '';
let recognitionError = '';
let viewMode = 'chat';
let composerHaloTimers = [];
let scaffoldingProfile = { level: 3, average_score: null, dimensions: {}, loading: true };
let scaffoldingBypassOnce = false;
let activeScaffoldingFlow = null;
let assembleDebounceTimer = null;

const COMPOSER_HALO_STAGES = ['red', 'amber', 'green'];

function currentScaffoldingLevel() {
  if (LEVEL_ONE_FOCUS) return 1;
  return Math.max(1, Math.min(3, Number(document.body.dataset.scaffoldingLevel) || scaffoldingProfile.level || 3));
}

function clearComposerHaloTimers() {
  composerHaloTimers.forEach((timer) => window.clearTimeout(timer));
  composerHaloTimers = [];
}

function applyComposerHaloStage(stage) {
  const normalizedStage = typeof stage === 'number'
    ? COMPOSER_HALO_STAGES[Math.max(0, Math.min(2, Math.round(stage)))]
    : COMPOSER_HALO_STAGES.includes(stage) ? stage : null;

  COMPOSER_HALO_STAGES.forEach((name) => composer.classList.remove(`halo-${name}`));
  composer.classList.toggle('has-halo', Boolean(normalizedStage));
  if (normalizedStage) composer.classList.add(`halo-${normalizedStage}`);
  composer.dataset.haloStage = normalizedStage || '';
  if (normalizedStage) composer.setAttribute('aria-description', `Current backend stage: ${normalizedStage}`);
  else composer.removeAttribute('aria-description');
}

function beginComposerHaloProgression() {
  clearComposerHaloTimers();
  applyComposerHaloStage(COMPOSER_HALO_STAGES[currentScaffoldingLevel() - 1] || 'green');
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function getUserId() {
  let userId = localStorage.getItem(USER_ID_STORAGE_KEY);
  if (!userId) {
    userId = window.crypto?.randomUUID?.() || `user-${uid()}`;
    localStorage.setItem(USER_ID_STORAGE_KEY, userId);
  }
  return userId;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed with ${response.status}`);
  return payload;
}

function unwrapToolPayload(payload) {
  let normalized = payload?.result || payload?.data || payload;
  if (typeof normalized === 'string') {
    try { normalized = JSON.parse(normalized); } catch { return normalized; }
  }
  return normalized;
}

async function evaluateScaffoldingLevel({ updateHalo = true } = {}) {
  const level = 1; // Mandate scaffolding flow
  scaffoldingProfile = { level, average_score: null, dimensions: {}, loading: false };
  document.body.dataset.scaffoldingLevel = String(level);
  if (updateHalo && activeThread().messages.some((message) => message.role === 'user')) {
    applyComposerHaloStage(COMPOSER_HALO_STAGES[0]);
  }
  return scaffoldingProfile;
}

function loadThreads() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(parsed)) return [];
    return parsed.map((thread) => ({
      ...thread,
      messages: (thread.messages || []).map((message) => message.pending
        ? { id: message.id || uid(), role: 'assistant', text: 'The previous response was interrupted.', images: [] }
        : message)
    }));
  } catch {
    return [];
  }
}

function persistThreads() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 20)));
}

function createThread() {
  const now = Date.now();
  const thread = { id: uid(), title: 'New conversation', createdAt: now, updatedAt: now, messages: [] };
  threads.unshift(thread);
  persistThreads();
  return thread;
}

function activeThread() {
  return threads.find((thread) => thread.id === activeThreadId);
}

function setStatus(message = defaultStatus) {
  status.textContent = message;
}

function readSessionBoolean(key, fallback) {
  try {
    const value = sessionStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

function writeSessionBoolean(key, value) {
  try {
    sessionStorage.setItem(key, String(value));
  } catch {
    // The interface remains functional when session storage is unavailable.
  }
}

function closeSidebar() {
  document.body.classList.remove('sidebar-visible');
  if (window.innerWidth <= 820) {
    writeSessionBoolean(LEFT_DRAWER_SESSION_KEY, true);
    sidebarOpen.setAttribute('aria-expanded', 'false');
    sidebarClose.setAttribute('aria-expanded', 'false');
  }
}

function hideSidebar({ persist = true } = {}) {
  if (window.innerWidth <= 820) document.body.classList.remove('sidebar-visible');
  else document.body.classList.add('sidebar-collapsed');
  if (persist) writeSessionBoolean(LEFT_DRAWER_SESSION_KEY, true);
  sidebarOpen.setAttribute('aria-expanded', 'false');
  sidebarClose.setAttribute('aria-expanded', 'false');
}

function showSidebar({ persist = true } = {}) {
  document.body.classList.remove('sidebar-collapsed');
  if (window.innerWidth <= 820) document.body.classList.add('sidebar-visible');
  if (persist) writeSessionBoolean(LEFT_DRAWER_SESSION_KEY, false);
  sidebarOpen.setAttribute('aria-expanded', 'true');
  sidebarClose.setAttribute('aria-expanded', 'true');
}

function sortedThreads() {
  return [...threads].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
}

function deleteThread(threadId) {
  generationToken += 1;
  threads = threads.filter((thread) => thread.id !== threadId);
  if (!threads.length) threads = [createThread()];
  if (activeThreadId === threadId) {
    activeThreadId = sortedThreads()[0].id;
    viewMode = 'chat';
  }
  persistThreads();
  renderConversation();
}

function renderHistory() {
  historyList.replaceChildren();
  const expanded = recentSheet.classList.contains('is-expanded');
  const recentThreads = sortedThreads();
  const visibleThreads = expanded ? recentThreads : recentThreads.slice(0, 3);
  visibleThreads.forEach((thread) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'history-item-wrap';
    const button = document.createElement('button');
    button.className = `history-item${thread.id === activeThreadId ? ' is-active' : ''}`;
    button.type = 'button';
    button.textContent = thread.title;
    button.title = thread.title;
    button.addEventListener('click', () => {
      generationToken += 1;
      closeScaffoldingFlow();
      activeThreadId = thread.id;
      pendingMessageElement = null;
      setBusy(false);
      viewMode = 'chat';
      renderConversation();
      closeSidebar();
    });
    const remove = document.createElement('button');
    remove.className = 'delete-chat';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete ${thread.title}`);
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteThread(thread.id);
    });
    wrapper.append(button, remove);
    historyList.append(wrapper);
  });
  showHistoryButton.textContent = expanded ? 'Show less...' : 'Show more...';
  recentArrow.setAttribute('aria-expanded', String(expanded));
  recentArrow.setAttribute('aria-label', expanded ? 'Show fewer recent chats' : 'Show more recent chats');
}

function scrollToLatest(behavior = 'smooth') {
  window.requestAnimationFrame(() => chatScroll.scrollTo({ top: chatScroll.scrollHeight, behavior }));
}

function renderConversation() {
  const thread = activeThread();
  chatTitle.textContent = thread.title;
  messagesElement.replaceChildren();
  const isAllChats = viewMode === 'all-chats';
  const isEmpty = !isAllChats && thread.messages.length === 0;
  const hasSummaryMessages = thread.messages.some((message) => message.role === 'user' && !message.summaryRemoved);
  clearComposerHaloTimers();
  applyComposerHaloStage(hasSummaryMessages && !isAllChats
    ? COMPOSER_HALO_STAGES[currentScaffoldingLevel() - 1] || 'green'
    : null);
  allChatsView.hidden = !isAllChats;
  messagesElement.hidden = isAllChats;
  emptyState.hidden = !isEmpty;
  chatMain.classList.toggle('is-empty', isEmpty);
  chatMain.classList.toggle('is-all-chats', isAllChats);
  allChatsButton.classList.toggle('is-active', isAllChats);
  newChatButton.classList.toggle('is-active', isEmpty);
  thread.messages.forEach((message) => messagesElement.append(createMessageElement(message, false)));
  if (thread.messages.some((message) => message.type === 'scaffolding')) setGuidanceInteraction(true);
  renderSummary();
  summaryToggle.hidden = !hasSummaryMessages || isAllChats;
  const summaryPreference = readSessionBoolean(RIGHT_DRAWER_SESSION_KEY, true);
  setSummaryVisible(hasSummaryMessages && !isAllChats && summaryPreference, { persist: false });
  renderAllChats();
  renderHistory();
  prompt.placeholder = thread.messages.length ? 'Go ahead' : 'Take a step forward. Ask something';
  if (isEmpty || isAllChats) chatScroll.scrollTo({ top: 0, behavior: 'auto' });
  else scrollToLatest('auto');
}

function renderAllChats() {
  allChatsList.replaceChildren();
  const available = sortedThreads();
  if (!available.length) {
    const empty = document.createElement('div');
    empty.className = 'all-chat-empty';
    empty.textContent = 'No conversations yet.';
    allChatsList.append(empty);
    return;
  }
  available.forEach((thread) => {
    const cell = document.createElement('button');
    cell.className = 'all-chat-cell';
    cell.type = 'button';
    const title = document.createElement('strong');
    title.textContent = thread.title;
    const time = document.createElement('span');
    time.textContent = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(thread.updatedAt || thread.createdAt);
    cell.append(title, time);
    cell.addEventListener('click', () => {
      activeThreadId = thread.id;
      viewMode = 'chat';
      renderConversation();
    });
    allChatsList.append(cell);
  });
}

function addSummaryExpandControl(cell, content, collapsedLabel = 'Show full message', expandedByDefault = false) {
  cell.classList.add('is-collapsible');
  cell.classList.toggle('is-expanded', expandedByDefault);
  const expand = document.createElement('button');
  expand.className = 'summary-expand';
  expand.type = 'button';
  expand.textContent = expandedByDefault ? 'Show less' : collapsedLabel;
  expand.setAttribute('aria-expanded', String(expandedByDefault));
  expand.addEventListener('click', () => {
    const expanded = cell.classList.toggle('is-expanded');
    expand.textContent = expanded ? 'Show less' : collapsedLabel;
    expand.setAttribute('aria-expanded', String(expanded));
    if (expanded) content.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  cell.append(expand);
}

function summaryContextValues(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return String(value || '')
    .split(/\n|\s+[-•]\s+/)
    .map((item) => item.replace(/^[-•]\s*/, '').trim())
    .filter(Boolean);
}

function summaryContextLabel(key) {
  const labels = {
    context: 'Background',
    audience: 'Audience',
    constraints: 'Constraints',
    expectations: 'Output',
    additional_details: 'Additional details'
  };
  return labels[key] || key.replace(/_/g, ' ').replace(/^./, (character) => character.toUpperCase());
}

function renderSummary() {
  summaryCells.replaceChildren();
  const thread = activeThread();
  const livePreview = thread.livePromptPreview;
  if (livePreview?.text) {
    const previewCell = document.createElement('div');
    previewCell.className = 'summary-cell summary-live-prompt';
    const previewLabel = document.createElement('p');
    previewLabel.className = 'summary-cell-label';
    previewLabel.textContent = 'Prompt at hand';
    const preview = document.createElement('div');
    preview.className = 'summary-live-preview';
    renderEvolutionPreview(preview, livePreview.text, livePreview.evolutionMap || [], livePreview.state || {});
    previewCell.append(previewLabel, preview);
    summaryCells.append(previewCell);
  }
  const userMessages = thread.messages
    .filter((message) => message.role === 'user' && !message.summaryRemoved)
    .slice(livePreview?.text ? 1 : 0);
  userMessages.forEach((message) => {
    const cell = document.createElement('div');
    cell.className = 'summary-cell';
    const text = document.createElement('span');
    text.className = 'summary-cell-text';
    text.textContent = message.text;
    const canExpand = message.text.length > 190;
    const remove = document.createElement('button');
    remove.className = 'summary-delete';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove summary node: ${message.text.slice(0, 48)}`);
    remove.addEventListener('click', () => {
      cell.classList.add('is-removing');
      window.setTimeout(() => {
        message.summaryRemoved = true;
        persistThreads();
        renderSummary();
        const hasRemainingNodes = activeThread().messages.some((item) => item.role === 'user' && !item.summaryRemoved);
        summaryToggle.hidden = !hasRemainingNodes;
        if (!hasRemainingNodes) setSummaryVisible(false, { persist: false });
      }, 460);
    });
    cell.append(text);
    if (canExpand) addSummaryExpandControl(cell, text);
    cell.append(remove);
    summaryCells.append(cell);
  });

  // Check for the most recent scaffolding flow's final prompt and state
  const finalScaffold = thread.messages.slice().reverse().find(m => m.type && m.type.startsWith('level') && m.finalPrompt);
  if (finalScaffold) {
    // Show added context entries
    if (finalScaffold.scaffoldingState) {
      const keys = Object.keys(finalScaffold.scaffoldingState).filter(k => k !== 'task_intent' && finalScaffold.scaffoldingState[k]);
      if (keys.length > 0) {
        const stateCell = document.createElement('div');
        stateCell.className = 'summary-cell summary-context';
        const stateLabel = document.createElement('p');
        stateLabel.className = 'summary-cell-label';
        stateLabel.textContent = 'Added context';
        const contextList = document.createElement('dl');
        contextList.className = 'summary-context-list';
        keys.forEach((key) => {
          const values = summaryContextValues(finalScaffold.scaffoldingState[key]);
          if (!values.length) return;
          const row = document.createElement('div');
          row.className = 'summary-context-row';
          const term = document.createElement('dt');
          term.textContent = summaryContextLabel(key);
          const description = document.createElement('dd');
          values.forEach((value) => {
            const item = document.createElement('span');
            item.textContent = value;
            description.append(item);
          });
          row.append(term, description);
          contextList.append(row);
        });
        stateCell.append(stateLabel, contextList);
        summaryCells.append(stateCell);
      }
    }

    // Show the final prompt
    const finalPromptCell = document.createElement('div');
    finalPromptCell.className = 'summary-cell summary-final-prompt';
    const finalLabel = document.createElement('p');
    finalLabel.className = 'summary-cell-label';
    finalLabel.textContent = 'Final assembled prompt';
    const finalText = document.createElement('div');
    finalText.className = 'summary-cell-text';
    finalText.textContent = finalScaffold.finalPrompt || '';
    finalPromptCell.append(finalLabel, finalText);
    if ((finalScaffold.finalPrompt || '').length > 260) {
      addSummaryExpandControl(finalPromptCell, finalText, 'Show full prompt', true);
    }
    summaryCells.append(finalPromptCell);
  }
}

function setSummaryVisible(visible, { persist = true } = {}) {
  document.body.classList.toggle('summary-hidden', !visible);
  summaryDrawer.toggleAttribute('inert', !visible);
  summaryDrawer.setAttribute('aria-hidden', String(!visible));
  if (persist) writeSessionBoolean(RIGHT_DRAWER_SESSION_KEY, visible);
  summaryToggle.setAttribute('aria-expanded', String(visible));
  summaryToggle.setAttribute('aria-label', visible ? 'Hide summary drawer' : 'Show summary drawer');
  summaryScrim.classList.toggle('is-visible', visible && window.innerWidth <= 1180);
}

function toggleRecentSheet() {
  recentSheet.classList.toggle('is-expanded');
  renderHistory();
}

filterGroupButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const group = button.closest('.filter-group');
    const shouldExpand = !group.classList.contains('is-expanded');
    if (shouldExpand) {
      filterGroupButtons.forEach((otherButton) => {
        const otherGroup = otherButton.closest('.filter-group');
        if (otherGroup !== group) otherGroup.classList.remove('is-expanded');
        if (otherButton !== button) otherButton.setAttribute('aria-expanded', 'false');
      });
    }
    group.classList.toggle('is-expanded', shouldExpand);
    button.setAttribute('aria-expanded', String(shouldExpand));
  });
});

filterEnableButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const group = button.closest('.filter-group');
    const enabled = button.getAttribute('aria-checked') !== 'true';
    const label = group.querySelector('.filter-group-toggle span').textContent;
    button.setAttribute('aria-checked', String(enabled));
    button.setAttribute('aria-label', `${enabled ? 'Disable' : 'Enable'} ${label}`);
    group.classList.toggle('is-disabled', !enabled);
    group.querySelectorAll('.filter-option').forEach((option) => {
      option.setAttribute('aria-pressed', String(enabled));
    });
  });
});

filterOptionButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const selected = button.getAttribute('aria-pressed') === 'true';
    const shouldSelect = !selected;
    button.setAttribute('aria-pressed', String(shouldSelect));
    if (shouldSelect) {
      const group = button.closest('.filter-group');
      const sectionToggle = group.querySelector('.filter-enable');
      if (sectionToggle.getAttribute('aria-checked') !== 'true') {
        const label = group.querySelector('.filter-group-toggle span').textContent;
        sectionToggle.setAttribute('aria-checked', 'true');
        sectionToggle.setAttribute('aria-label', `Disable ${label}`);
        group.classList.remove('is-disabled');
      }
    }
  });
});

function createPlainParagraphs(text) {
  const fragment = document.createDocumentFragment();
  text.split(/\n\s*\n/).filter(Boolean).forEach((paragraph) => {
    const element = document.createElement('p');
    element.textContent = paragraph;
    fragment.append(element);
  });
  return fragment;
}

function createMarkdownContent(text) {
  const markdown = document.createElement('div');
  markdown.className = 'markdown-body';

  if (typeof window.renderPrawnsKoliwadaMarkdown === 'function') {
    markdown.innerHTML = window.renderPrawnsKoliwadaMarkdown(text);
    markdown.querySelectorAll('a[href]').forEach((link) => {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    });
  } else {
    markdown.append(createPlainParagraphs(text));
  }

  return markdown;
}

function createMessageActions(text) {
  const actions = document.createElement('div');
  actions.className = 'message-actions';

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.setAttribute('aria-label', 'Copy response');
  copy.innerHTML = '<img src="assets/response-action.svg" alt="">';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Response copied.');
    } catch {
      setStatus('Copy is unavailable in this browser.');
    }
  });

  const speak = document.createElement('button');
  speak.type = 'button';
  speak.className = 'speak';
  speak.setAttribute('aria-label', 'Read response aloud');
  speak.innerHTML = '<img src="assets/response-speaker.svg" alt="">';
  speak.addEventListener('click', () => {
    if (!window.speechSynthesis) {
      setStatus('Text to speech is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    setStatus('Reading response aloud…');
  });

  actions.append(copy, speak);
  return actions;
}

function ensureEmbeddedScaffoldingFlow(message) {
  if (activeScaffoldingFlow?.embedded && activeScaffoldingFlow.message.id === message.id) return activeScaffoldingFlow;
  const state = {
    task_intent: message.originalPrompt,
    context: '',
    audience: '',
    constraints: '',
    expectations: '',
    ...(message.scaffoldingState || {})
  };
  const local = assemblePromptLocally(state);
  activeScaffoldingFlow = {
    id: message.id,
    type: 'level1-message',
    embedded: true,
    message,
    originalPrompt: message.originalPrompt,
    state,
    finalPrompt: message.finalPrompt || local.final_prompt,
    evolutionMap: message.evolutionMap || local.evolution_map,
    dirty: false,
    submitButton: null
  };
  return activeScaffoldingFlow;
}

function createEmbeddedScaffoldingContent(message) {
  const flow = ensureEmbeddedScaffoldingFlow(message);
  const fields = createUiElement('div', 'chat-scaffolding-fields');
  
  const questions = message.recommendedQuestions || [];
  questions.forEach((item) => {
    const key = item.key || item.dimension;
    const question = item.question;
    
    const field = createUiElement('label', `chat-context-field chat-context-${key}`);
    const heading = createUiElement('span', 'chat-context-heading');
    heading.append(createUiElement('i'), document.createTextNode(question));
    const textarea = document.createElement('textarea');
    textarea.rows = 2;
    textarea.placeholder = 'Add context…';
    textarea.value = flow.state[key] || '';
    field.classList.toggle('is-active', Boolean(textarea.value.trim()));
    textarea.addEventListener('input', () => {
      flow.state[key] = textarea.value;
      flow.dirty = true;
      field.classList.toggle('is-active', Boolean(textarea.value.trim()));
      schedulePromptAssembly(flow, flow.state);
    });
    field.append(heading, textarea);
    fields.append(field);
  });

  const submit = createUiElement('button', 'chat-scaffold-submit', 'Submit with context');
  submit.type = 'button';
  submit.addEventListener('click', () => submitEmbeddedScaffolding(flow));
  flow.submitButton = submit;
  fields.append(submit);
  return fields;
}

function createMessageElement(message, animate = true) {
  const article = document.createElement('article');
  article.className = `message ${message.role}${animate ? '' : ' no-animation'}`;
  article.dataset.messageId = message.id;

  if (message.role === 'user') {
    const bubble = document.createElement('div');
    bubble.className = 'user-bubble';
    bubble.append(document.createTextNode(message.text));
    if (message.files?.length) {
      const chips = document.createElement('div');
      chips.className = 'file-chips';
      message.files.forEach((file) => {
        const chip = document.createElement('span');
        chip.className = 'file-chip';
        chip.textContent = file.name;
        chips.append(chip);
      });
      bubble.append(chips);
    }
    article.append(bubble);
    return article;
  }

  const avatar = document.createElement('span');
  avatar.className = 'message-avatar';
  avatar.textContent = 'P';
  const content = document.createElement('div');
  content.className = 'message-content';

  if (message.type === 'scaffolding') {
    article.classList.add('scaffolding-response');
    content.classList.add('scaffolding-message-content');
    content.append(createEmbeddedScaffoldingContent(message));
  } else if (message.type === 'level2-scaffolding') {
    article.classList.add('scaffolding-response');
    content.classList.add('scaffolding-message-content');
    content.append(createEmbeddedLevelTwoContent(message));
  } else if (message.type === 'level3-scaffolding') {
    article.classList.add('scaffolding-response');
    content.classList.add('scaffolding-message-content');
    content.append(createEmbeddedLevelThreeContent(message));
  } else if (message.pending) {
    const typing = document.createElement('div');
    typing.className = 'typing';
    typing.setAttribute('aria-label', 'Prawns Koliwada is responding');
    typing.innerHTML = '<i></i><i></i><i></i>';
    content.append(typing);
  } else {
    if (message.images?.length) {
      const gallery = document.createElement('div');
      gallery.className = 'response-gallery';
      message.images.slice(0, 3).forEach((image) => {
        const card = document.createElement('button');
        card.className = 'response-image';
        card.type = 'button';
        card.setAttribute('aria-label', `Open ${image.alt}`);
        const img = document.createElement('img');
        img.src = image.src;
        img.alt = image.alt;
        img.loading = 'lazy';
        card.append(img);
        card.addEventListener('click', () => window.open(image.src, '_blank', 'noopener,noreferrer'));
        gallery.append(card);
      });
      content.append(gallery);
    }
    content.append(createMarkdownContent(message.text));
    content.append(createMessageActions(message.text));
  }

  article.append(avatar, content);
  return article;
}

function setBusy(isBusy) {
  composer.classList.toggle('is-busy', isBusy);
  prompt.disabled = isBusy;
  attachButton.disabled = isBusy;
  sendButton.disabled = isBusy || !prompt.value.trim();
  stopButton.hidden = !isBusy;
}

function updateComposer() {
  prompt.style.height = 'auto';
  prompt.style.height = `${Math.min(prompt.scrollHeight, 180)}px`;
  if (!composer.classList.contains('is-busy')) {
    sendButton.disabled = !prompt.value.trim();
  }
}

function dockComposer() {
  if (!chatMain.classList.contains('is-empty')) return;
  const start = composer.getBoundingClientRect();
  chatMain.classList.remove('is-empty');
  window.requestAnimationFrame(() => {
    const end = composer.getBoundingClientRect();
    const offset = start.top - end.top;
    composerRegion.animate(
      [
        { transform: `translateY(${offset}px)` },
        { transform: 'translateY(0)' }
      ],
      { duration: 840, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'none' }
    );
  });
}

function renderAttachments() {
  attachmentTray.replaceChildren();
  selectedFiles.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'attachment-item';
    const name = document.createElement('span');
    name.textContent = file.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      selectedFiles.splice(index, 1);
      fileInput.value = '';
      renderAttachments();
      updateComposer();
      prompt.focus();
    });
    item.append(name, remove);
    attachmentTray.append(item);
  });
  attachmentTray.hidden = selectedFiles.length === 0;
}

function createUiElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setGuidanceInteraction(isOpen) {
  composer.classList.toggle('has-guidance', isOpen);
  prompt.disabled = isOpen;
  attachButton.disabled = isOpen;
  microphoneButton.disabled = isOpen;
  sendButton.disabled = isOpen || !prompt.value.trim();
}

function closeScaffoldingFlow({ restorePrompt = false } = {}) {
  if (assembleDebounceTimer) window.clearTimeout(assembleDebounceTimer);
  if (restorePrompt && activeScaffoldingFlow?.originalPrompt) {
    prompt.value = activeScaffoldingFlow.originalPrompt;
  }
  activeScaffoldingFlow = null;
  scaffoldingLayer.hidden = true;
  scaffoldingLayer.className = 'scaffolding-layer';
  scaffoldingLayer.replaceChildren();
  setGuidanceInteraction(false);
  updateComposer();
  prompt.focus();
}

function evolutionSource(entry) {
  return String(entry?.dimension || entry?.field || entry?.source || entry?.key || 'context')
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function evolutionText(entry) {
  return entry?.text || entry?.value || entry?.content || entry?.added_text || '';
}

function collectEvolutionHighlights(finalPrompt, evolutionMap, state) {
  const ranges = [];
  const additions = Array.isArray(evolutionMap) ? evolutionMap : [];

  additions.forEach((entry) => {
    const source = evolutionSource(entry);
    const text = String(evolutionText(entry));
    const explicitStart = Number(entry?.start);
    const explicitEnd = Number(entry?.end);
    if (Number.isInteger(explicitStart) && Number.isInteger(explicitEnd) && explicitEnd > explicitStart) {
      ranges.push({ start: explicitStart, end: explicitEnd, source });
      return;
    }
    if (!text) return;
    const start = finalPrompt.toLowerCase().indexOf(text.toLowerCase());
    if (start >= 0) ranges.push({ start, end: start + text.length, source });
  });

  if (!ranges.length) {
    Object.entries(state || {}).forEach(([source, value]) => {
      if (typeof value !== 'string' || value.trim().length < 3) return;
      const start = finalPrompt.toLowerCase().indexOf(value.trim().toLowerCase());
      if (start >= 0) ranges.push({ start, end: start + value.trim().length, source });
    });
  }

  return ranges
    .filter((range) => range.start >= 0 && range.end <= finalPrompt.length)
    .sort((a, b) => a.start - b.start)
    .filter((range, index, all) => index === 0 || range.start >= all[index - 1].end);
}

function renderEvolutionPreview(container, finalPrompt, evolutionMap, state) {
  container.replaceChildren();
  if (!finalPrompt) {
    container.append(createUiElement('p', 'evolution-empty', 'Your assembled prompt will appear here as you add details.'));
    return;
  }

  const text = createUiElement('div', 'evolution-text');
  const ranges = collectEvolutionHighlights(finalPrompt, evolutionMap, state);
  let cursor = 0;
  ranges.forEach((range) => {
    if (range.start > cursor) text.append(document.createTextNode(finalPrompt.slice(cursor, range.start)));
    const mark = createUiElement('mark', `evolution-mark evolution-${range.source}`);
    mark.textContent = finalPrompt.slice(range.start, range.end);
    mark.title = range.source.replace(/_/g, ' ');
    text.append(mark);
    cursor = range.end;
  });
  if (cursor < finalPrompt.length) text.append(document.createTextNode(finalPrompt.slice(cursor)));
  container.append(text);
}

function assemblePromptLocally(state) {
  const evolutionMap = [];
  
  let finalPrompt = `[PRIMARY OBJECTIVE]\n${String(state.task_intent || state.original_prompt || '').trim()}\n`;

  const addSection = (title, items) => {
    const validItems = items.filter(i => i.value && String(i.value).trim());
    if (validItems.length === 0) return;
    
    finalPrompt += `\n[${title.toUpperCase()}]\n`;
    validItems.forEach(item => {
      finalPrompt += `- ${item.label ? item.label + ': ' : ''}${String(item.value).trim()}\n`;
      evolutionMap.push({ text: String(item.value).trim(), source: item.source });
    });
  };

  const knownKeys = ['task_intent', 'original_prompt', 'context', 'audience', 'constraints', 'expectations', 'additional_details', 'additional_open_ended', 'clarifications'];
  const dynamicKeys = Object.keys(state).filter(k => !knownKeys.includes(k) && state[k]);

  const dynamicContextItems = dynamicKeys.map(k => ({
    label: k.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
    value: state[k],
    source: 'context'
  }));

  addSection('Context & Details', [
    { value: state.context, source: 'context' },
    { value: state.additional_details, source: 'context' },
    { value: state.additional_open_ended, source: 'context' },
    ...(state.clarifications || []).map(c => ({ label: c.question, value: c.answer, source: c.dimension || 'context' })),
    ...dynamicContextItems
  ]);

  addSection('Audience', [
    { value: state.audience, source: 'audience' }
  ]);

  addSection('Constraints', [
    { value: state.constraints, source: 'constraints' }
  ]);

  addSection('Expected Outcomes', [
    { value: state.expectations, source: 'expectations' }
  ]);

  return { final_prompt: finalPrompt.trim(), evolution_map: evolutionMap };
}

function normalizeAssemblyResult(result, state) {
  let normalized = result?.result || result?.data || result;
  if (typeof normalized === 'string') {
    try { normalized = JSON.parse(normalized); } catch {
      if (normalized.trim()) normalized = { final_prompt: normalized };
    }
  }
  const fallback = assemblePromptLocally(state);
  return {
    final_prompt: normalized?.final_prompt || normalized?.prompt || fallback.final_prompt,
    evolution_map: normalized?.evolution_map || normalized?.evolution || fallback.evolution_map
  };
}

function schedulePromptAssembly(flow, state) {
  if (assembleDebounceTimer) window.clearTimeout(assembleDebounceTimer);
  if (flow.previewStatus) flow.previewStatus.textContent = 'Updating…';
  assembleDebounceTimer = window.setTimeout(async () => {
    const optimistic = assemblePromptLocally(state);
    flow.finalPrompt = optimistic.final_prompt || flow.originalPrompt;
    flow.evolutionMap = optimistic.evolution_map;
    updateScaffoldingPreview(flow, state);
    try {
      const apiResult = await postJson('/api/scaffolding/assemble', { state_dict: state });
      if (activeScaffoldingFlow?.id !== flow.id) return;
      const result = normalizeAssemblyResult(apiResult, state);
      flow.finalPrompt = result.final_prompt;
      flow.evolutionMap = result.evolution_map;
      updateScaffoldingPreview(flow, state);
      if (flow.previewStatus) flow.previewStatus.textContent = 'Live';
      if (flow.submitButton) flow.submitButton.disabled = !flow.finalPrompt.trim();
    } catch {
      if (activeScaffoldingFlow?.id !== flow.id) return;
      const result = assemblePromptLocally(state);
      if (flow.previewStatus) flow.previewStatus.textContent = 'Local preview';
      flow.finalPrompt = result.final_prompt || flow.originalPrompt;
      flow.evolutionMap = result.evolution_map;
      updateScaffoldingPreview(flow, state);
      if (flow.submitButton) flow.submitButton.disabled = !flow.finalPrompt.trim();
    }
  }, 450);
}

function updateScaffoldingPreview(flow, state) {
  if (flow.embedded) {
    const thread = activeThread();
    flow.message.finalPrompt = flow.finalPrompt;
    flow.message.evolutionMap = flow.evolutionMap;
    flow.message.scaffoldingState = { ...state };
    thread.livePromptPreview = {
      text: flow.finalPrompt,
      evolutionMap: flow.evolutionMap,
      state: { ...state }
    };
    persistThreads();
    renderSummary();
    return;
  }
  renderEvolutionPreview(flow.preview, flow.finalPrompt, flow.evolutionMap, state);
}

function createEvolutionPanel() {
  const panel = createUiElement('section', 'evolution-panel');
  const heading = createUiElement('div', 'evolution-heading');
  const titleWrap = createUiElement('div');
  titleWrap.append(
    createUiElement('span', 'scaffolding-kicker', 'Evolution map'),
    createUiElement('h3', '', 'Live prompt preview')
  );
  const statusLabel = createUiElement('span', 'evolution-status', 'Live');
  heading.append(titleWrap, statusLabel);
  const preview = createUiElement('div', 'evolution-preview');
  const legend = createUiElement('div', 'evolution-legend');
  [
    ['intent', 'Task intent'],
    ['context', 'Context'],
    ['audience', 'Audience'],
    ['constraints', 'Constraints'],
    ['expectations', 'Expectations']
  ].forEach(([name, label]) => {
    const item = createUiElement('span', `legend-item legend-${name}`, label);
    legend.append(item);
  });
  panel.append(heading, preview, legend);
  return { panel, preview, statusLabel };
}

function executeScaffoldedPrompt(finalPrompt) {
  closeScaffoldingFlow();
  prompt.value = finalPrompt;
  scaffoldingBypassOnce = true;
  updateComposer();
  composer.requestSubmit();
}

function contextMapForPrompt(promptText) {
  const prompt = promptText.toLowerCase();
  if (/\b(app|website|code|api|software|debug|build|implement)\b/.test(prompt)) {
    return [
      ['context', 'Environment', 'Where will this run, and what stack or existing system should it fit into?'],
      ['audience', 'Users', 'Who will use it, and what should their experience or skill level be?'],
      ['constraints', 'Technical boundaries', 'Which integrations, deadlines, security needs, or platform limits matter?'],
      ['expectations', 'Deliverable', 'Do you want architecture, production code, a prototype, tests, or a step-by-step plan?']
    ];
  }
  if (/\b(launch|campaign|marketing|announce|rollout)\b/.test(prompt)) {
    return [
      ['context', 'Starting point', 'What is being launched, and what stage, market, or channel is it in now?'],
      ['audience', 'Target audience', 'Who needs to discover, adopt, approve, or purchase it?'],
      ['constraints', 'Launch boundaries', 'What timeline, budget, team, geography, or channel limits apply?'],
      ['expectations', 'Planning artifact', 'Would a roadmap, calendar, checklist, messaging plan, or metrics framework be most useful?']
    ];
  }
  if (/\b(trip|travel|itinerary|visit|vacation)\b/.test(prompt)) {
    return [
      ['context', 'Trip details', 'What dates, destinations, departure point, and travel pace should be considered?'],
      ['audience', 'Travelers', 'Who is travelling, and what interests or accessibility needs do they have?'],
      ['constraints', 'Travel boundaries', 'What budget, transport, accommodation, or time limits apply?'],
      ['expectations', 'Itinerary style', 'Should this be a daily schedule, flexible shortlist, booking plan, or cost breakdown?']
    ];
  }
  if (/\b(write|article|email|story|post|copy|report)\b/.test(prompt)) {
    return [
      ['context', 'Source context', 'What facts, examples, brand details, or prior material should inform the writing?'],
      ['audience', 'Reader', 'Who will read this, and what do they already know or believe?'],
      ['constraints', 'Editorial boundaries', 'What length, tone, terminology, claims, or style rules must be followed?'],
      ['expectations', 'Final form', 'What format, structure, call to action, and level of polish should the output have?']
    ];
  }
  if (/\b(research|compare|evaluate|analyze|recommend)\b/.test(prompt)) {
    return [
      ['context', 'Decision context', 'What decision or situation is this research meant to support?'],
      ['audience', 'Decision maker', 'Who will use the analysis, and what expertise or priorities do they have?'],
      ['constraints', 'Evidence boundaries', 'What timeframe, geography, sources, budget, or criteria should limit the analysis?'],
      ['expectations', 'Analysis format', 'Would a recommendation, scorecard, comparison table, brief, or detailed report be most useful?']
    ];
  }
  return [
    ['context', 'Background', 'What situation, prior work, or domain information would help interpret this request?'],
    ['audience', 'People involved', 'Who is this for, and what do they need, know, or care about?'],
    ['constraints', 'Boundaries', 'What time, budget, tools, policies, or limitations should shape the answer?'],
    ['expectations', 'Useful output', 'What format, depth, tone, and success criteria would make the response useful?']
  ];
}

function openLevelOneWizard(originalPrompt) {
  closeScaffoldingFlow();
  hideSidebar();
  const flow = {
    id: uid(),
    type: 'level1',
    originalPrompt,
    finalPrompt: originalPrompt,
    evolutionMap: [],
    state: {
      task_intent: originalPrompt,
      context: '',
      audience: '',
      constraints: '',
      expectations: ''
    }
  };
  activeScaffoldingFlow = flow;

  const card = createUiElement('div', 'scaffolding-card level-one-card');
  const header = createUiElement('header', 'scaffolding-head');
  const title = createUiElement('div');
  title.append(
    createUiElement('span', 'scaffolding-kicker', 'Level 1 · Context map'),
    createUiElement('h2', '', 'Explore the context around your prompt')
  );
  const close = createUiElement('button', 'scaffolding-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close prompt wizard');
  close.addEventListener('click', () => closeScaffoldingFlow({ restorePrompt: true }));
  header.append(title, close);

  const body = createUiElement('div', 'scaffolding-grid');
  const mapPanel = createUiElement('section', 'context-map-panel');
  const mapIntro = createUiElement('div', 'context-map-intro');
  mapIntro.append(
    createUiElement('span', 'scaffolding-kicker', 'Your prompt'),
    createUiElement('p', '', 'Add only the context that will materially improve the answer.')
  );
  const contextMap = createUiElement('div', 'context-map');
  const core = createUiElement('div', 'context-map-core');
  core.append(createUiElement('span', '', 'Prompt at hand'));
  core.append(createUiElement('p', '', originalPrompt));
  const branches = createUiElement('div', 'context-map-branches');
  contextMapForPrompt(originalPrompt).forEach(([key, label, question]) => {
    const node = createUiElement('label', `context-node context-node-${key}`);
    const nodeHead = createUiElement('span', 'context-node-head');
    nodeHead.append(createUiElement('i'), document.createTextNode(label));
    const questionCopy = createUiElement('span', 'context-node-question', question);
    const textarea = document.createElement('textarea');
    textarea.rows = 2;
    textarea.placeholder = 'Add context…';
    textarea.addEventListener('input', () => {
      flow.state[key] = textarea.value;
      node.classList.toggle('is-active', Boolean(textarea.value.trim()));
      schedulePromptAssembly(flow, flow.state);
    });
    node.append(nodeHead, questionCopy, textarea);
    branches.append(node);
  });
  contextMap.append(core, branches);
  mapPanel.append(mapIntro, contextMap);

  const evolution = createEvolutionPanel();
  flow.preview = evolution.preview;
  flow.previewStatus = evolution.statusLabel;
  body.append(mapPanel, evolution.panel);

  const footer = createUiElement('footer', 'scaffolding-actions');
  const note = createUiElement('p', '', 'Each active context branch is combined into the prompt before the model runs.');
  const buttons = createUiElement('div', 'scaffolding-action-buttons');
  const cancel = createUiElement('button', 'secondary-action', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => closeScaffoldingFlow({ restorePrompt: true }));
  const submit = createUiElement('button', 'primary-action', 'Submit assembled prompt');
  submit.type = 'button';
  submit.addEventListener('click', () => executeScaffoldedPrompt(flow.finalPrompt));
  flow.submitButton = submit;
  buttons.append(cancel, submit);
  footer.append(note, buttons);

  card.append(header, body, footer);
  scaffoldingLayer.append(card);
  scaffoldingLayer.classList.add('is-open', 'level-one');
  scaffoldingLayer.hidden = false;
  setGuidanceInteraction(true);
  renderEvolutionPreview(flow.preview, originalPrompt, [], flow.state);
  schedulePromptAssembly(flow, flow.state);
  branches.querySelector('textarea')?.focus();
}

function normalizeRecommendedQuestions(result) {
  const normalized = unwrapToolPayload(result);
  const questions = normalized?.recommended_questions || normalized?.questions || [];
  return (Array.isArray(questions) ? questions : []).map((item, index) => ({
    question: typeof item === 'string' ? item : item.question || item.text || item.prompt || `Clarification ${index + 1}`,
    dimension: typeof item === 'object' ? item.dimension || item.category || `clarification_${index + 1}` : `clarification_${index + 1}`
  }));
}

function fallbackRecommendedQuestions(promptText) {
  const questions = [];
  if (promptText.trim().length < 80) {
    questions.push({ question: 'What specific outcome should the model produce?', dimension: 'intent' });
  }
  questions.push(
    { question: 'Who is the intended audience, and what background should the model know?', dimension: 'context' },
    { question: 'Are there technical, time, budget, or policy constraints to follow?', dimension: 'constraints' },
    { question: 'What format and level of detail should the final answer use?', dimension: 'expectations' }
  );
  return questions.slice(0, 4);
}

function rejectAfter(milliseconds) {
  return new Promise((_, reject) => {
    window.setTimeout(() => reject(new Error('The diagnostic request timed out.')), milliseconds);
  });
}

function levelTwoAssemblyState(flow) {
  const clarifications = flow.questions.map((item, index) => ({
    question: item.question,
    dimension: item.dimension,
    answer: flow.answers[index] || ''
  })).filter((item) => item.answer.trim());
  const state = { original_prompt: flow.originalPrompt, clarifications };
  clarifications.forEach((item) => { state[item.dimension] = item.answer; });
  return state;
}

async function openLevelTwoIntercept(originalPrompt) {
  closeScaffoldingFlow();
  hideSidebar();
  const flow = {
    id: uid(),
    type: 'level2',
    originalPrompt,
    finalPrompt: originalPrompt,
    evolutionMap: [],
    questions: [],
    answers: []
  };
  activeScaffoldingFlow = flow;
  scaffoldingLayer.hidden = false;
  scaffoldingLayer.classList.add('is-open', 'level-two');
  setGuidanceInteraction(true);

  const loading = createUiElement('div', 'scaffolding-card checklist-card is-loading');
  loading.append(createUiElement('span', 'scaffolding-kicker', 'Level 2 · Prompt check'), createUiElement('h2', '', 'Checking for useful details…'));
  scaffoldingLayer.append(loading);

  let analysis;
  try {
    analysis = await Promise.race([
      postJson('/api/scaffolding/analyze', { prompt: originalPrompt }),
      rejectAfter(5000)
    ]);
  } catch {
    analysis = { recommended_questions: fallbackRecommendedQuestions(originalPrompt) };
  }
  if (activeScaffoldingFlow?.id !== flow.id) return;
  flow.questions = normalizeRecommendedQuestions(analysis);
  flow.answers = flow.questions.map(() => '');
  if (!flow.questions.length) {
    closeScaffoldingFlow();
    executeScaffoldedPrompt(originalPrompt);
    return;
  }

  const card = createUiElement('div', 'scaffolding-card checklist-card');
  const header = createUiElement('header', 'scaffolding-head');
  const title = createUiElement('div');
  title.append(
    createUiElement('span', 'scaffolding-kicker', 'Level 2 · Prompt check'),
    createUiElement('h2', '', 'A few details could improve the result'),
    createUiElement('p', '', 'Answer what is useful, or skip and send your original prompt.')
  );
  const close = createUiElement('button', 'scaffolding-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close prompt checklist');
  close.addEventListener('click', () => closeScaffoldingFlow({ restorePrompt: true }));
  header.append(title, close);

  const body = createUiElement('div', 'scaffolding-grid');
  const checklist = createUiElement('div', 'prompt-checklist');
  flow.questions.forEach((item, index) => {
    const row = createUiElement('label', 'checklist-item');
    const check = createUiElement('span', 'checklist-check', '✓');
    const copy = createUiElement('span', 'checklist-copy');
    copy.append(createUiElement('strong', '', item.question));
    const answer = document.createElement('textarea');
    answer.rows = 2;
    answer.placeholder = 'Add a helpful detail…';
    answer.addEventListener('input', () => {
      flow.answers[index] = answer.value;
      row.classList.toggle('is-complete', Boolean(answer.value.trim()));
      schedulePromptAssembly(flow, levelTwoAssemblyState(flow));
    });
    copy.append(answer);
    row.append(check, copy);
    checklist.append(row);
  });
  const evolution = createEvolutionPanel();
  flow.preview = evolution.preview;
  flow.previewStatus = evolution.statusLabel;
  body.append(checklist, evolution.panel);

  const footer = createUiElement('footer', 'scaffolding-actions');
  const progress = createUiElement('p', '', `${flow.questions.length} optional clarification${flow.questions.length === 1 ? '' : 's'}`);
  const buttons = createUiElement('div', 'scaffolding-action-buttons');
  const skip = createUiElement('button', 'secondary-action', 'Skip and send');
  skip.type = 'button';
  skip.addEventListener('click', () => executeScaffoldedPrompt(originalPrompt));
  const submit = createUiElement('button', 'primary-action', 'Send improved prompt');
  submit.type = 'button';
  submit.addEventListener('click', () => executeScaffoldedPrompt(flow.finalPrompt));
  flow.submitButton = submit;
  buttons.append(skip, submit);
  footer.append(progress, buttons);
  card.append(header, body, footer);

  scaffoldingLayer.replaceChildren(card);
  renderEvolutionPreview(flow.preview, originalPrompt, [], levelTwoAssemblyState(flow));
  checklist.querySelector('textarea')?.focus();
}

function extractCompetencyScores(analysis) {
  const source = analysis?.dimensions || analysis?.scores || analysis?.dimension_scores || {};
  const scores = Object.entries(source).flatMap(([dimension, value]) => {
    const score = Number(typeof value === 'object' ? value.score ?? value.value : value);
    return Number.isFinite(score) ? [[dimension, score]] : [];
  });
  const overall = Number(analysis?.overall_score ?? analysis?.score ?? analysis?.average_score);
  if (!scores.length && Number.isFinite(overall)) scores.push(['overall', overall]);
  return scores;
}

async function trackAdvancedCompetency(promptText) {
  try {
    const analysis = unwrapToolPayload(await postJson('/api/scaffolding/analyze', { prompt: promptText }));
    const scores = extractCompetencyScores(analysis);
    await Promise.all(scores.map(([dimension, score]) => postJson('/api/scaffolding/competency', {
      user_id: getUserId(),
      dimension,
      score,
      prompt_text: promptText
    })));
    if (scores.length) await evaluateScaffoldingLevel();
  } catch {
    // Passive competency tracking must never interrupt an advanced user's request.
  }
}

function responseFor(message) {
  const wantsImages = /\b(image|images|photo|photos|picture|pictures|show|visual|laptop)\b/i.test(message);
  const text = wantsImages
    ? 'Here are three visual directions to start with. For a better recommendation, tell me your budget, preferred screen size, and whether portability or performance matters more.'
    : 'That’s a useful starting point. I’d approach it by clarifying the outcome, identifying the main constraint, and choosing the smallest next action that gives you new information.\n\nWhat matters most here: speed, quality, cost, or confidence in the decision?';
  return {
    id: uid(),
    role: 'assistant',
    text,
    images: wantsImages ? [
      { src: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=800&q=82', alt: 'Laptop open on a work desk' },
      { src: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=82', alt: 'Laptop computer viewed from above' },
      { src: 'https://images.unsplash.com/photo-1593642632823-8f785ba67e45?auto=format&fit=crop&w=800&q=82', alt: 'Modern laptop workspace' }
    ] : []
  };
}

function replacePending(response) {
  const thread = activeThread();
  const pendingIndex = thread.messages.findIndex((message) => message.pending);
  if (pendingIndex === -1) return;
  thread.messages.splice(pendingIndex, 1, response);
  const replacement = createMessageElement(response);
  pendingMessageElement?.replaceWith(replacement);
  pendingMessageElement = null;
  persistThreads();
  setBusy(false);
  setStatus('Response ready.');
  prompt.placeholder = 'Go ahead';
  prompt.focus();
  scrollToLatest();
}

async function requestModelInference(messageText) {
  const token = ++generationToken;
  setBusy(true);
  setStatus('Prawns Koliwada is responding…');
  try {
    const data = await postJson('/api/chat', { message: messageText });
    if (token !== generationToken) return;
    replacePending({
      id: uid(),
      role: 'assistant',
      text: data.text || 'Sorry, there was an error processing your request.',
      images: data.images || []
    });
  } catch {
    if (token !== generationToken) return;
    replacePending({ id: uid(), role: 'assistant', text: 'Failed to connect to backend.', images: [] });
  }
}

async function requestOrchestratedInference(flow) {
  const token = ++generationToken;
  
  applyComposerHaloStage('green');

  const thread = activeThread();
  const pending = { id: uid(), role: 'assistant', text: '', pending: true };
  thread.messages.push(pending);
  pendingMessageElement = createMessageElement(pending);
  messagesElement.append(pendingMessageElement);
  scrollToLatest();
  
  setBusy(true);
  setStatus('Prawns Koliwada is responding with orchestrated context…');
  try {
    const payload = {
      state: flow.state,
      recommendedQuestions: flow.message?.recommendedQuestions || [],
      originalPrompt: flow.originalPrompt,
      localFinalPrompt: flow.finalPrompt
    };
    const data = await postJson('/api/orchestrator', payload);
    
    // Update the scaffolding message with the API's high-quality assembled prompt
    if (data.finalPrompt) {
      const finalScaffold = thread.messages.slice().reverse().find(m => m.type && m.type.startsWith('level') && m.finalPrompt !== undefined);
      if (finalScaffold) {
        finalScaffold.finalPrompt = data.finalPrompt;
        persistThreads();
        renderSummary();
      }
    }

    if (activeThread()?.id !== thread.id) return;
    if (token !== generationToken) return;
    replacePending({
      id: uid(),
      role: 'assistant',
      text: data.text || 'Sorry, there was an error processing your request.',
      images: data.images || []
    });
  } catch (err) {
    console.error(err);
    if (token !== generationToken) return;
    replacePending({ id: uid(), role: 'assistant', text: 'Failed to connect to orchestrator.', images: [] });
  }
}

async function beginLevelOneMessageFlow(text) {
  applyComposerHaloStage('red');
  hideSidebar();
  dockComposer();
  const thread = activeThread();
  const files = selectedFiles.map((file) => ({ name: file.name, type: file.type }));
  const userMessage = { id: uid(), role: 'user', text, files };
  const state = { task_intent: text, context: '', audience: '', constraints: '', expectations: '' };
  const assembled = assemblePromptLocally(state);
  
  // Show temporary analyzing status
  setStatus('Prawns Koliwada is analyzing your prompt...');
  setBusy(true);

  let recommendedQuestions = [];
  let allQuestionsToSave = [];
  try {
    const analyzeResponse = await fetch('/api/scaffolding/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: text })
    });
    const analyzeData = await analyzeResponse.json();
    
    let parsedData = analyzeData;
    if (analyzeData?.structuredContent) {
      parsedData = analyzeData.structuredContent;
    } else if (analyzeData?.result && typeof analyzeData.result === 'string') {
      try { parsedData = JSON.parse(analyzeData.result); } catch (e) {}
    } else if (analyzeData?.content && Array.isArray(analyzeData.content)) {
      const textContent = analyzeData.content.find(c => c.type === 'text')?.text;
      if (textContent) {
        try { parsedData = JSON.parse(textContent); } catch (e) {}
      }
    } else if (typeof analyzeData === 'string') {
      try { parsedData = JSON.parse(analyzeData); } catch (e) {}
    }
    
    if (parsedData?.recommended_questions) {
      const allQuestions = parsedData.recommended_questions;
      // Level 1 gets basic questions: intent, context.
      const basic = allQuestions.filter(q => ['intent', 'context'].includes((q.dimension || '').toLowerCase()));
      recommendedQuestions = basic.length > 0 ? basic : allQuestions.slice(0, 1);
      
      // Store all questions for Level 2 checklist
      allQuestionsToSave = allQuestions;
    }
  } catch (err) {
    console.error('Analyze failed', err);
  }
  setBusy(false);

  if (recommendedQuestions.length === 0) {
    const fallbackQuestion = {
      dimension: 'context',
      key: 'additional_details',
      question: 'Could you provide some more details about your request?'
    };
    recommendedQuestions = [fallbackQuestion];
    if (allQuestionsToSave.length === 0) {
      allQuestionsToSave = [fallbackQuestion];
    }
  }

  const scaffoldingMessage = {
    id: uid(),
    role: 'assistant',
    type: 'scaffolding',
    text: '',
    originalPrompt: text,
    scaffoldingState: state,
    finalPrompt: assembled.final_prompt,
    evolutionMap: assembled.evolution_map,
    recommendedQuestions,
    allQuestions: allQuestionsToSave.length > 0 ? allQuestionsToSave : recommendedQuestions
  };

  thread.messages.push(userMessage, scaffoldingMessage);
  thread.title = text.slice(0, 38);
  thread.updatedAt = Date.now();
  thread.livePromptPreview = { text: assembled.final_prompt, evolutionMap: assembled.evolution_map, state };
  chatTitle.textContent = thread.title;
  emptyState.hidden = true;
  messagesElement.append(createMessageElement(userMessage), createMessageElement(scaffoldingMessage));

  prompt.value = '';
  selectedFiles = [];
  fileInput.value = '';
  renderAttachments();
  beginComposerHaloProgression();
  setGuidanceInteraction(true);
  persistThreads();
  renderHistory();
  renderSummary();
  summaryToggle.hidden = false;
  setSummaryVisible(true);
  setStatus('Add any useful context in Prawns Koliwada’s response.');
  scrollToLatest();
}

async function submitEmbeddedScaffolding(flow) {
  if (assembleDebounceTimer) window.clearTimeout(assembleDebounceTimer);
  const assembled = flow.dirty
    ? assemblePromptLocally(flow.state)
    : { final_prompt: flow.finalPrompt, evolution_map: flow.evolutionMap };
  flow.finalPrompt = assembled.final_prompt || flow.originalPrompt;
  flow.evolutionMap = assembled.evolution_map || [];
  updateScaffoldingPreview(flow, flow.state);

  const thread = activeThread();
  const messageIndex = thread.messages.findIndex((message) => message.id === flow.message.id);
  if (flow.submitButton) flow.submitButton.disabled = true;
  // We keep Level 1 UI frozen in the chat stream.
  
  activeScaffoldingFlow = null;
  applyComposerHaloStage('amber');
  
  // Calculate remaining Level 2 questions
  const answeredDimensions = (flow.message.recommendedQuestions || []).map(q => q.dimension || q.key);
  let remainingQuestions = (flow.message.allQuestions || []).filter(q => !answeredDimensions.includes(q.dimension || q.key));
  
  if (remainingQuestions.length === 0) {
    remainingQuestions = [{
      dimension: 'context',
      key: 'additional_details',
      question: 'Details required for planning'
    }];
  }
  
  const level2Message = {
    id: uid(),
    role: 'assistant',
    type: 'level2-scaffolding',
    text: '',
    originalPrompt: flow.originalPrompt,
    finalPrompt: flow.finalPrompt,
    evolutionMap: flow.evolutionMap,
    scaffoldingState: flow.state,
    level2Questions: remainingQuestions
  };

  thread.messages.push(level2Message);
  messagesElement.append(createMessageElement(level2Message));
  
  setGuidanceInteraction(false);
  persistThreads();
  renderSummary();
  scrollToLatest();
}

function ensureLevelTwoScaffoldingFlow(message) {
  if (activeScaffoldingFlow?.embedded && activeScaffoldingFlow.message.id === message.id) return activeScaffoldingFlow;
  
  activeScaffoldingFlow = {
    id: message.id,
    type: 'level2-message',
    embedded: true,
    message,
    originalPrompt: message.originalPrompt,
    state: message.scaffoldingState || {},
    finalPrompt: message.finalPrompt,
    evolutionMap: message.evolutionMap,
    dirty: false,
    submitButton: null
  };
  return activeScaffoldingFlow;
}

function createEmbeddedLevelTwoContent(message) {
  const flow = ensureLevelTwoScaffoldingFlow(message);
  
  const fields = createUiElement('div', 'chat-scaffolding-fields');
  
  const questions = message.level2Questions || [];
  const questionObj = questions[0] || { dimension: 'context', key: 'additional_details', question: 'Details required for planning' };
  
  const key = questionObj.key || questionObj.dimension;
  const fieldContainer = createUiElement('div', `chat-context-field chat-context-${key}`);
  const heading = createUiElement('span', 'chat-context-heading');
  heading.append(createUiElement('i'), document.createTextNode(questionObj.question));
  fieldContainer.append(heading);
  
  const entriesContainer = createUiElement('div', 'chat-context-entries');
  
  const addEntry = (initialValue = '') => {
    const entryWrapper = createUiElement('div', 'chat-context-entry-wrapper');
    const textarea = document.createElement('textarea');
    textarea.rows = 1;
    textarea.placeholder = 'Add a detail...';
    textarea.value = initialValue;
    
    const removeBtn = createUiElement('button', 'remove-entry-btn', '×');
    removeBtn.type = 'button';
    removeBtn.onclick = () => {
      if (entriesContainer.children.length > 1) {
        entryWrapper.remove();
        updateState();
      } else {
        textarea.value = '';
        updateState();
      }
    };
    
    textarea.addEventListener('input', updateState);
    entryWrapper.append(textarea, removeBtn);
    entriesContainer.append(entryWrapper);
  };
  
  const updateState = () => {
    const texts = Array.from(entriesContainer.querySelectorAll('textarea'))
      .map(t => t.value.trim())
      .filter(t => t.length > 0);
    
    fieldContainer.classList.toggle('is-active', texts.length > 0);
    
    if (texts.length > 0) {
      flow.state[key] = texts.map(t => `- ${t}`).join('\n');
    } else {
      flow.state[key] = '';
    }
    
    flow.dirty = true;
    schedulePromptAssembly(flow, flow.state);
  };
  
  addEntry();
  
  const addButton = createUiElement('button', 'add-entry-btn', '+ Add detail');
  addButton.type = 'button';
  addButton.onclick = () => addEntry();
  
  fieldContainer.append(entriesContainer, addButton);
  fields.append(fieldContainer);
  
  const submit = createUiElement('button', 'chat-scaffold-submit', 'Submit');
  submit.type = 'button';
  submit.addEventListener('click', () => {
    submit.disabled = true;
    submitEmbeddedLevelTwoScaffolding(flow);
  });
  flow.submitButton = submit;
  fields.append(submit);
  
  return fields;
}

async function submitEmbeddedLevelTwoScaffolding(flow) {
  if (assembleDebounceTimer) window.clearTimeout(assembleDebounceTimer);
  const assembled = flow.dirty
    ? assemblePromptLocally(flow.state)
    : { final_prompt: flow.finalPrompt, evolution_map: flow.evolutionMap };
  flow.finalPrompt = assembled.final_prompt || flow.originalPrompt;
  flow.evolutionMap = assembled.evolution_map || [];
  updateScaffoldingPreview(flow, flow.state);

  const thread = activeThread();
  
  const level3Message = {
    id: uid(),
    role: 'assistant',
    type: 'level3-scaffolding',
    text: '',
    originalPrompt: flow.originalPrompt,
    finalPrompt: flow.finalPrompt,
    evolutionMap: flow.evolutionMap,
    scaffoldingState: flow.state
  };

  thread.messages.push(level3Message);
  messagesElement.append(createMessageElement(level3Message));
  
  setGuidanceInteraction(false);
  persistThreads();
  renderSummary();
  scrollToLatest();
}

function createEmbeddedLevelThreeContent(message) {
  // We can just mock a flow object or reuse the same structure
  const flow = {
    id: message.id,
    type: 'level3-message',
    embedded: true,
    message,
    originalPrompt: message.originalPrompt,
    state: message.scaffoldingState || {},
    finalPrompt: message.finalPrompt,
    evolutionMap: message.evolutionMap || [],
    dirty: false,
    submitButton: null
  };

  const fields = createUiElement('div', 'chat-scaffolding-fields');
  
  const key = 'additional_open_ended';
  const fieldContainer = createUiElement('div', `chat-context-field chat-context-${key}`);
  const heading = createUiElement('span', 'chat-context-heading');
  heading.append(createUiElement('i'), document.createTextNode('Is there any other information you want to add?'));
  fieldContainer.append(heading);
  
  const textarea = document.createElement('textarea');
  textarea.rows = 2;
  textarea.placeholder = 'Add any final thoughts...';
  textarea.addEventListener('input', () => {
    if (textarea.value.trim()) {
      flow.state[key] = textarea.value;
      fieldContainer.classList.add('is-active');
    } else {
      delete flow.state[key];
      fieldContainer.classList.remove('is-active');
    }
    flow.dirty = true;
    schedulePromptAssembly(flow, flow.state);
  });
  
  fieldContainer.append(textarea);
  fields.append(fieldContainer);
  
  const submit = createUiElement('button', 'chat-scaffold-submit', 'Submit');
  submit.type = 'button';
  submit.addEventListener('click', () => {
    submit.disabled = true;
    requestOrchestratedInference(flow);
  });
  flow.submitButton = submit;
  fields.append(submit);
  
  return fields;
}

function openLevelTwoFromFlow(level1Flow) {
  // Deprecated: now we use embedded Level 2 (submitEmbeddedScaffolding handles it)
}

async function submitMessage(event) {
  event.preventDefault();
  if (sendButton.disabled) return;

  if (microphoneButton.classList.contains('is-listening')) stopVoiceInput();
  const text = prompt.value.trim();
  const bypassScaffolding = scaffoldingBypassOnce;
  scaffoldingBypassOnce = false;

  if (!bypassScaffolding) {
    if (scaffoldingProfile.loading) {
      sendButton.disabled = true;
      setStatus('Choosing the right level of guidance…');
      await evaluateScaffoldingLevel({ updateHalo: false });
      updateComposer();
    }
    if (currentScaffoldingLevel() === 1) {
      beginLevelOneMessageFlow(text);
      return;
    }
    if (currentScaffoldingLevel() === 2) {
      setStatus('Reviewing your prompt before it runs…');
      await openLevelTwoIntercept(text);
      return;
    }
  }

  const files = selectedFiles.map((file) => ({ name: file.name, type: file.type }));
  const userMessage = { id: uid(), role: 'user', text: text || 'Shared files', files };
  const thread = activeThread();
  const hadSummaryContent = thread.messages.some((message) => message.role === 'user' && !message.summaryRemoved);
  thread.messages.push(userMessage);
  const isFirstUserMessage = thread.messages.filter((message) => message.role === 'user').length === 1;
  thread.updatedAt = Date.now();
  if (isFirstUserMessage) {
    thread.title = (text || files[0]?.name || 'New conversation').slice(0, 38);
    chatTitle.textContent = thread.title;
    beginComposerHaloProgression();
  }

  emptyState.hidden = true;
  hideSidebar();
  dockComposer();
  messagesElement.append(createMessageElement(userMessage));
  prompt.value = '';
  selectedFiles = [];
  fileInput.value = '';
  renderAttachments();
  updateComposer();

  const pending = { id: uid(), role: 'assistant', text: '', pending: true };
  thread.messages.push(pending);
  pendingMessageElement = createMessageElement(pending);
  messagesElement.append(pendingMessageElement);
  persistThreads();
  renderHistory();
  renderSummary();
  if (!hadSummaryContent) {
    summaryToggle.hidden = false;
    const summaryPreference = readSessionBoolean(RIGHT_DRAWER_SESSION_KEY, true);
    setSummaryVisible(summaryPreference, { persist: false });
  }
  scrollToLatest();

  if (currentScaffoldingLevel() === 3) void trackAdvancedCompetency(userMessage.text);
  await requestModelInference(userMessage.text);
}

function cancelGeneration() {
  generationToken += 1;
  const response = { id: uid(), role: 'assistant', text: 'Generation stopped.', images: [] };
  replacePending(response);
  setStatus('Generation stopped.');
}

function formatDuration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function setListening(isListening) {
  microphoneButton.classList.toggle('is-listening', isListening);
  microphoneButton.setAttribute('aria-pressed', String(isListening));
  microphoneButton.setAttribute('aria-label', isListening ? 'Stop voice input' : 'Start voice input');
  microphoneButton.title = isListening ? 'Stop voice input' : 'Start voice input';
}

function releaseMicrophone() {
  mediaStream?.getTracks().forEach((track) => track.stop());
  mediaStream = null;
  window.clearInterval(recordingTimer);
  recordingTimer = null;
}

function finishVoiceInput(message) {
  releaseMicrophone();
  setListening(false);
  updateComposer();
  setStatus(message);
}

function stopVoiceInput() {
  if (recognition) recognition.stop();
  else if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
}

async function startVoiceInput() {
  if (microphoneButton.classList.contains('is-listening')) {
    stopVoiceInput();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Voice input is not supported in this browser.');
    return;
  }

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    transcriptBeforeRecording = prompt.value.trim();
    recordingStartedAt = Date.now();
    setListening(true);
    recordingTimer = window.setInterval(() => {
      const elapsed = Date.now() - recordingStartedAt;
      setStatus(`Listening… ${formatDuration(elapsed)} · tap the microphone to stop`);
      if (elapsed >= 60_000) stopVoiceInput();
    }, 250);

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = document.documentElement.lang || 'en-US';
      recognitionError = '';
      recognition.addEventListener('result', (event) => {
        let finalText = '';
        let interimText = '';
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result.isFinal) finalText += result[0].transcript;
          else interimText += result[0].transcript;
        }
        prompt.value = [transcriptBeforeRecording, finalText || interimText].filter(Boolean).join(' ').trim();
        updateComposer();
      });
      recognition.addEventListener('error', (event) => {
        recognitionError = event.error === 'not-allowed'
          ? 'Microphone access was denied. Enable it in your browser settings.'
          : 'Voice input stopped unexpectedly.';
      });
      recognition.addEventListener('end', () => {
        recognition = null;
        finishVoiceInput(recognitionError || (prompt.value.trim() === transcriptBeforeRecording
          ? 'I didn’t hear anything. Try again when you’re ready.'
          : 'Voice input added. Review it, then press Send.'));
        prompt.focus();
      });
      recognition.start();
      return;
    }

    const chunks = [];
    mediaRecorder = new MediaRecorder(mediaStream);
    mediaRecorder.addEventListener('dataavailable', (event) => event.data.size && chunks.push(event.data));
    mediaRecorder.addEventListener('stop', () => {
      const type = mediaRecorder.mimeType || 'audio/webm';
      selectedFiles = [new File(chunks, 'voice-message.webm', { type })];
      mediaRecorder = null;
      renderAttachments();
      finishVoiceInput('Voice note ready. Press Send when you’re happy with it.');
      prompt.focus();
    });
    mediaRecorder.start();
  } catch (error) {
    finishVoiceInput(error?.name === 'NotAllowedError'
      ? 'Microphone access was denied. Enable it in your browser settings.'
      : 'Could not start the microphone. Check that it is available.');
  }
}

composer.addEventListener('submit', submitMessage);
prompt.addEventListener('input', () => { updateComposer(); setStatus(); });
prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    if (!sendButton.disabled) composer.requestSubmit();
  }
});
attachButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  selectedFiles.push(...fileInput.files);
  renderAttachments();
  updateComposer();
});
microphoneButton.addEventListener('click', startVoiceInput);
stopButton.addEventListener('click', cancelGeneration);

function startNewChat() {
  generationToken += 1;
  closeScaffoldingFlow();
  activeThreadId = createThread().id;
  viewMode = 'chat';
  pendingMessageElement = null;
  selectedFiles = [];
  renderAttachments();
  setBusy(false);
  renderConversation();
  closeSidebar();
  prompt.focus();
}

function openAllChats() {
  closeScaffoldingFlow();
  viewMode = 'all-chats';
  renderConversation();
  closeSidebar();
}

function openProjects() {
  setStatus('Projects are coming next.');
}

newChatButton.addEventListener('click', startNewChat);
railNewChatButton.addEventListener('click', startNewChat);
allChatsButton.addEventListener('click', openAllChats);
railAllChatsButton.addEventListener('click', openAllChats);
projectsButton.addEventListener('click', openProjects);
railProjectsButton.addEventListener('click', openProjects);
recentArrow.addEventListener('click', toggleRecentSheet);
showHistoryButton.addEventListener('click', toggleRecentSheet);
summaryToggle.addEventListener('click', () => setSummaryVisible(document.body.classList.contains('summary-hidden')));
summaryClose.addEventListener('click', () => setSummaryVisible(false));
summaryScrim.addEventListener('click', () => setSummaryVisible(false));

sidebarOpen.addEventListener('click', showSidebar);
sidebarClose.addEventListener('click', hideSidebar);
sidebarScrim.addEventListener('click', closeSidebar);

window.addEventListener('assistant-response', (event) => {
  generationToken += 1;
  replacePending({ id: uid(), role: 'assistant', text: event.detail?.text || '', images: event.detail?.images || [] });
});
window.renderAssistantResponse = (response) => window.dispatchEvent(new CustomEvent('assistant-response', { detail: response }));
window.addEventListener('composer-halo-stage', (event) => {
  clearComposerHaloTimers();
  applyComposerHaloStage(event.detail?.stage ?? event.detail);
});
window.setComposerHaloStage = (stage) => {
  clearComposerHaloTimers();
  applyComposerHaloStage(stage);
};

renderConversation();
updateComposer();
void evaluateScaffoldingLevel();
if (readSessionBoolean(LEFT_DRAWER_SESSION_KEY, window.innerWidth <= 820)) {
  hideSidebar({ persist: false });
} else {
  showSidebar({ persist: false });
}
document.documentElement.classList.remove('drawer-preboot');
window.requestAnimationFrame(() => {
  window.requestAnimationFrame(() => document.body.classList.remove('drawer-restoring'));
});
