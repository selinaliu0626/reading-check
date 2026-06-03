const defaultTaskState = { reading: false, listening: false };
const POINTS_PER_TASK = 5;
const MIN_RESPONSE_WORDS = 50;

const elements = {
  authScreen: document.querySelector('#auth-screen'),
  appShell: document.querySelector('#app-shell'),
  registerForm: document.querySelector('#register-form'),
  loginForm: document.querySelector('#login-form'),
  authMessage: document.querySelector('#auth-message'),
  logoutButton: document.querySelector('#logout-button'),
  pointsCard: document.querySelector('#points-card'),
  pointsPage: document.querySelector('#points-page'),
  tasksPage: document.querySelector('#tasks-page'),
  backToTasksButton: document.querySelector('#back-to-tasks-button'),
  adminPanel: document.querySelector('#admin-panel'),
  adminBonusList: document.querySelector('#admin-bonus-list'),
  adminUserSelect: document.querySelector('#admin-user-select'),
  refreshAdminButton: document.querySelector('#refresh-admin-button'),
  appTitle: document.querySelector('#app-title'),
  readingDays: document.querySelector('#reading-days'),
  weeklyPoints: document.querySelector('#weekly-points'),
  monthlyPoints: document.querySelector('#monthly-points'),
  levelSelect: document.querySelector('#level-select'),
  searchInput: document.querySelector('#search-input'),
  manualArticleForm: document.querySelector('#manual-article-form'),
  manualArticleMessage: document.querySelector('#manual-article-message'),
  unfinishedList: document.querySelector('#unfinished-list'),
  finishedList: document.querySelector('#finished-list'),
  pointsCount: document.querySelector('#points-count'),
  unfinishedCount: document.querySelector('#unfinished-count'),
  finishedCount: document.querySelector('#finished-count'),
  taskCount: document.querySelector('#task-count'),
  pointsHistoryList: document.querySelector('#points-history-list'),
  heroLevel: document.querySelector('#hero-level'),
  heroProgress: document.querySelector('#hero-progress'),
};

const state = {
  user: null,
  activityDates: [],
  levels: [],
  activeLevelId: '',
  query: '',
  progress: {},
  responses: {},
  pointEvents: [],
  pointsSummary: null,
  adminUsers: [],
  selectedAdminUserId: '',
  currentPage: 'tasks',
  isSaving: false,
};

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || 'Request failed.');
  }

  return payload;
}

async function loadSession() {
  const payload = await fetchJson('/api/session');

  if (!payload.authenticated) {
    showAuthScreen();
    return;
  }

  applyTrackerData(payload);
  showTracker();
}

function applyTrackerData(payload) {
  state.user = payload.user;
  state.activityDates = Array.isArray(payload.activityDates) ? payload.activityDates : [];
  state.levels = payload.levels || [];
  state.progress = payload.progress || {};
  state.responses = payload.responses || {};
  state.pointEvents = Array.isArray(payload.pointEvents) ? payload.pointEvents : [];
  state.pointsSummary = payload.pointsSummary || null;
  state.activeLevelId = getInitialLevelId(state.user?.selectedLevelId);
  state.query = '';
  elements.searchInput.value = '';
}

function showAuthScreen(message = '') {
  elements.authScreen.classList.remove('is-hidden');
  elements.appShell.classList.add('is-hidden');
  elements.authMessage.textContent = message;
}

function showTracker() {
  elements.authScreen.classList.add('is-hidden');
  elements.appShell.classList.remove('is-hidden');
  elements.authMessage.textContent = '';
  renderLevelOptions();
  showTasksPage();
  render();
}

function showTasksPage() {
  state.currentPage = 'tasks';
  elements.tasksPage.classList.remove('is-hidden');
  elements.pointsPage.classList.add('is-hidden');
}

function showPointsPage() {
  state.currentPage = 'points';
  elements.tasksPage.classList.add('is-hidden');
  elements.pointsPage.classList.remove('is-hidden');
  elements.pointsHistoryList.innerHTML = renderPointsHistory();
  renderAdminPanel();

  if (isAdmin()) {
    loadAdminUsers();
  }
}

function isAdmin() {
  return state.user?.role === 'admin';
}

function getArticleState(articleId) {
  return {
    ...defaultTaskState,
    ...(state.progress[articleId] || {}),
  };
}

function isArticleFinished(articleId) {
  const articleState = getArticleState(articleId);
  return articleState.reading && articleState.listening;
}

function getActiveLevel() {
  return state.levels.find((level) => level.id === state.activeLevelId) || state.levels[0];
}

function getInitialLevelId(selectedLevelId) {
  const selectedLevel = state.levels.find((level) => level.id === selectedLevelId);

  return selectedLevel?.id || state.levels[0]?.id || '';
}

function matchesSearch(article) {
  const query = state.query.trim().toLowerCase();

  if (!query) {
    return true;
  }

  const keywords = Array.isArray(article.keywords) ? article.keywords : [];
  const searchableText = [article.title, article.topic, article.summary, ...keywords]
    .join(' ')
    .toLowerCase();

  return searchableText.includes(query);
}

function renderLevelOptions() {
  elements.levelSelect.innerHTML = state.levels
    .map((level) => `<option value="${level.id}">${escapeHtml(level.name)}</option>`)
    .join('');
  elements.levelSelect.value = state.activeLevelId;
}

function render() {
  const activeLevel = getActiveLevel();

  if (!activeLevel) {
    renderLoadFailure('No levels are available yet.');
    return;
  }

  const visibleArticles = activeLevel.articles.filter(matchesSearch);
  const unfinishedArticles = visibleArticles.filter((article) => !isArticleFinished(article.id));
  const finishedArticles = visibleArticles.filter((article) => isArticleFinished(article.id));
  const allFinishedCount = activeLevel.articles.filter((article) => isArticleFinished(article.id)).length;
  const completedTasks = activeLevel.articles.reduce((count, article) => {
    const articleState = getArticleState(article.id);
    return count + Number(articleState.reading) + Number(articleState.listening);
  }, 0);
  const totalTasks = activeLevel.articles.length * 2;
  const earnedPoints = state.pointsSummary?.total ?? completedTasks * POINTS_PER_TASK;

  renderHeader();
  elements.heroLevel.textContent = activeLevel.name;
  elements.heroProgress.textContent = `${allFinishedCount} of ${activeLevel.articles.length} articles complete`;
  elements.pointsCount.textContent = earnedPoints;
  elements.unfinishedCount.textContent = unfinishedArticles.length;
  elements.finishedCount.textContent = finishedArticles.length;
  elements.taskCount.textContent = `${completedTasks}/${totalTasks}`;

  elements.unfinishedList.innerHTML = renderArticleList(unfinishedArticles, false);
  elements.finishedList.innerHTML = renderArticleList(finishedArticles, true);
  if (state.currentPage === 'points') {
    elements.pointsHistoryList.innerHTML = renderPointsHistory();
  }
}

function renderHeader() {
  const username = state.user?.username || 'Reader';
  const dayCount = new Set(state.activityDates).size;
  const dayLabel = dayCount === 1 ? 'day' : 'days';

  elements.appTitle.textContent = `Welcome, ${username}`;
  elements.readingDays.textContent = `You have been reading for ${dayCount} ${dayLabel}.`;
  elements.weeklyPoints.textContent = buildPeriodPointMessage('week', state.pointsSummary?.week);
  elements.monthlyPoints.textContent = buildPeriodPointMessage('month', state.pointsSummary?.month);
}

function buildPeriodPointMessage(periodName, summary = {}) {
  const points = Number(summary.points || 0);
  const activityDays = Number(summary.activityDays || 0);
  const targetDays = Number(summary.bonusTargetDays || 0);
  const bonusPoints = Number(summary.bonusPoints || 0);
  const bonusMessage = summary.bonusEarned
    ? ` Bonus earned: +${bonusPoints}.`
    : targetDays
      ? ` ${Math.max(targetDays - activityDays, 0)} more active days for +${bonusPoints} bonus.`
      : '';

  return `You earned ${points} points this ${periodName}.${bonusMessage}`;
}

function renderLoadFailure(message) {
  elements.appTitle.textContent = 'Welcome';
  elements.readingDays.textContent = 'Start the backend to load your reading history.';
  elements.heroLevel.textContent = 'Backend offline';
  elements.heroProgress.textContent = 'Run npm start, then open http://127.0.0.1:3000.';
  elements.unfinishedCount.textContent = '0';
  elements.finishedCount.textContent = '0';
  elements.pointsCount.textContent = '0';
  elements.taskCount.textContent = '0/0';
  elements.pointsHistoryList.innerHTML = '<div class="empty-state">Point history will load after login.</div>';
  elements.unfinishedList.innerHTML = `
    <div class="empty-state">
      ${escapeHtml(message)}<br />
      Start the backend with <code>npm start</code>.
    </div>
  `;
  elements.finishedList.innerHTML = `
    <div class="empty-state">
      Open <code>http://127.0.0.1:3000</code>. Do not open <code>public/index.html</code> directly.
    </div>
  `;
}

function renderPointsHistory() {
  const events = [...state.pointEvents].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 12);

  if (!events.length) {
    return '<div class="empty-state">No points yet. Mark a reading or listening task done to earn points.</div>';
  }

  return events.map((event) => {
    const sign = event.points > 0 ? '+' : '';
    const label = getPointEventLabel(event);
    const date = new Date(event.createdAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    return `
      <article class="point-event">
        <div>
          <strong>${escapeHtml(label)}</strong>
          <span>${escapeHtml(date)}${event.canceledAt ? ' · canceled' : ''}</span>
        </div>
        <b>${event.canceledAt ? '0' : `${sign}${event.points}`}</b>
      </article>
    `;
  }).join('');
}

function renderAdminPanel() {
  if (!isAdmin()) {
    elements.adminPanel.classList.add('is-hidden');
    elements.adminBonusList.innerHTML = '';
    return;
  }

  elements.adminPanel.classList.remove('is-hidden');

  if (!state.adminUsers.length) {
    elements.adminUserSelect.innerHTML = '';
    elements.adminBonusList.innerHTML = '<div class="empty-state">No users loaded.</div>';
    return;
  }

  const selectedUser = getSelectedAdminUser();
  elements.adminUserSelect.innerHTML = state.adminUsers
    .map((user) => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.username)} (${user.pointsSummary.total} pts)</option>`)
    .join('');
  elements.adminUserSelect.value = selectedUser?.id || '';

  if (!selectedUser) {
    elements.adminBonusList.innerHTML = '<div class="empty-state">Select a user to inspect point history.</div>';
    return;
  }

  if (!selectedUser.pointEvents.length) {
    elements.adminBonusList.innerHTML = `<div class="empty-state">${escapeHtml(selectedUser.username)} has no point history.</div>`;
    return;
  }

  elements.adminBonusList.innerHTML = selectedUser.pointEvents.map((event) => renderAdminPointEvent(selectedUser, event)).join('');
}

function getSelectedAdminUser() {
  if (!state.selectedAdminUserId || !state.adminUsers.some((user) => user.id === state.selectedAdminUserId)) {
    state.selectedAdminUserId = state.adminUsers[0]?.id || '';
  }

  return state.adminUsers.find((user) => user.id === state.selectedAdminUserId);
}

function renderAdminPointEvent(user, event) {
  const sign = event.points > 0 ? '+' : '';
  const date = new Date(event.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return `
    <article class="admin-bonus-event">
      <div>
        <strong>${escapeHtml(user.username)} · ${escapeHtml(getPointEventLabel(event))}</strong>
        <span>${escapeHtml(date)} · ${event.canceledAt ? 'Canceled' : `${sign}${event.points} points`}</span>
      </div>
      ${renderAdminPointAction(user, event)}
    </article>
  `;
}

function renderAdminPointAction(user, event) {
  if (!isBonusEvent(event)) {
    return '<span class="admin-event-note">Not cancelable</span>';
  }

  return `
    <button
      class="cancel-bonus-button"
      type="button"
      data-admin-user-id="${escapeHtml(user.id)}"
      data-admin-event-id="${escapeHtml(event.id)}"
      ${event.canceledAt ? 'disabled' : ''}
    >
      ${event.canceledAt ? 'Canceled' : 'Cancel'}
    </button>
  `;
}

function isBonusEvent(event) {
  return ['weekly_bonus', 'monthly_bonus', 'response_bonus'].includes(event.type);
}

function getPointEventLabel(event) {
  if (event.type === 'weekly_bonus') {
    return 'Weekly activity bonus';
  }

  if (event.type === 'monthly_bonus') {
    return 'Monthly activity bonus';
  }

  if (event.type === 'response_bonus') {
    return `Writing bonus: ${event.articleTitle || event.articleId || 'article'}`;
  }

  const task = event.task === 'listening' ? 'Listening' : 'Reading';
  const action = event.type === 'task_unmarked' ? 'unmarked' : 'completed';
  const article = event.articleTitle || event.articleId || 'article';

  return `${task} ${action}: ${article}`;
}

function renderArticleList(articles, isFinishedSection) {
  if (!articles.length) {
    const message = state.query
      ? 'No articles match this search in this section.'
      : isFinishedSection
        ? 'Finished articles will appear here after both tasks are done.'
        : 'No unfinished articles for this level.';

    return `<div class="empty-state">${message}</div>`;
  }

  return articles.map(renderArticleCard).join('');
}

function renderArticleCard(article) {
  const articleState = getArticleState(article.id);
  const finishedClass = isArticleFinished(article.id) ? ' is-finished' : '';
  const keywords = Array.isArray(article.keywords) ? article.keywords : [];

  return `
    <article class="article-card${finishedClass}">
      <div class="article-meta">
        <span class="pill">${escapeHtml(article.topic)}</span>
        <span class="pill">${escapeHtml(keywords.slice(0, 2).join(' / '))}</span>
      </div>
      <h3>${escapeHtml(article.title)}</h3>
      <p>${escapeHtml(article.summary)}</p>
      <div class="task-row" aria-label="Tasks for ${escapeHtml(article.title)}">
        ${renderTaskButton(article.id, 'reading', articleState.reading)}
        ${renderTaskButton(article.id, 'listening', articleState.listening)}
      </div>
      ${renderResponseForm(article)}
    </article>
  `;
}

function renderResponseForm(article) {
  const response = state.responses[article.id] || {};
  const isSubmitted = Boolean(response.pointsAwarded);
  const responseText = response.responseText || [response.mainIdea, response.summary].filter(Boolean).join('\n\n');
  const wordCount = countWords(responseText);

  return `
    <details class="response-panel" ${isSubmitted ? '' : ''}>
      <summary>
        <span>Writing bonus</span>
        <b>${isSubmitted ? 'Awarded +10 points' : `${MIN_RESPONSE_WORDS}+ words for +10 points`}</b>
      </summary>
      <form class="response-form" data-response-article-id="${escapeHtml(article.id)}">
        <label class="field" for="response-${escapeHtml(article.id)}">
          <span>Your main idea and summary</span>
          <textarea id="response-${escapeHtml(article.id)}" name="responseText" rows="6" placeholder="Write one response with the main idea and a summary. Minimum 50 words.">${escapeHtml(responseText)}</textarea>
        </label>
        <div class="response-actions">
          <span>${wordCount} words</span>
          <button class="response-submit-button" type="submit" ${state.isSaving ? 'disabled' : ''}>
            ${isSubmitted ? 'Update response' : 'Submit for +10 points'}
          </button>
        </div>
      </form>
    </details>
  `;
}

function renderTaskButton(articleId, taskName, isDone) {
  const label = taskName === 'reading' ? 'Reading' : 'Listening';
  const buttonText = isDone ? `Unmark ${label.toLowerCase()}` : `Mark ${label.toLowerCase()} done`;

  return `
    <button
      class="task-button${isDone ? ' is-done' : ''}"
      type="button"
      data-article-id="${escapeHtml(articleId)}"
      data-task="${taskName}"
      aria-pressed="${isDone}"
      ${state.isSaving ? 'disabled' : ''}
    >
      ${buttonText}
    </button>
  `;
}

async function toggleTask(articleId, taskName) {
  if (state.isSaving) {
    return;
  }

  const currentState = getArticleState(articleId);
  const nextValue = !currentState[taskName];
  const previousProgress = structuredClone(state.progress);

  if (!nextValue && !window.confirm(`Unmark this ${taskName} task? This article may move back to unfinished.`)) {
    return;
  }

  state.progress[articleId] = {
    ...currentState,
    [taskName]: nextValue,
  };
  state.isSaving = true;
  render();

  try {
    const payload = await fetchJson('/api/progress', {
      method: 'PATCH',
      body: JSON.stringify({ articleId, task: taskName, done: nextValue }),
    });

    state.progress = payload.progress || state.progress;
    state.activityDates = Array.isArray(payload.activityDates) ? payload.activityDates : state.activityDates;
    state.pointEvents = Array.isArray(payload.pointEvents) ? payload.pointEvents : state.pointEvents;
    state.pointsSummary = payload.pointsSummary || state.pointsSummary;
  } catch (error) {
    state.progress = previousProgress;
    window.alert(error.message);
  } finally {
    state.isSaving = false;
    render();
  }
}

async function submitArticleResponse(form) {
  if (state.isSaving) {
    return;
  }

  const articleId = form.dataset.responseArticleId;
  const formData = new FormData(form);
  const responseText = String(formData.get('responseText') || '').trim();
  const wordCount = countWords(responseText);
  const repetitionError = validateRepetition(responseText);

  if (wordCount < MIN_RESPONSE_WORDS) {
    window.alert(`Your response must be at least ${MIN_RESPONSE_WORDS} words. Current words: ${wordCount}.`);
    return;
  }

  if (repetitionError) {
    window.alert(repetitionError);
    return;
  }

  state.isSaving = true;
  render();

  try {
    const payload = await fetchJson('/api/article-response', {
      method: 'POST',
      body: JSON.stringify({ articleId, responseText }),
    });

    state.responses = payload.responses || state.responses;
    state.pointEvents = Array.isArray(payload.pointEvents) ? payload.pointEvents : state.pointEvents;
    state.pointsSummary = payload.pointsSummary || state.pointsSummary;
    window.alert(payload.awardedPoints > 0 ? `Response saved. You earned ${payload.awardedPoints} points.` : 'Response updated.');
  } catch (error) {
    window.alert(error.message);
  } finally {
    state.isSaving = false;
    render();
  }
}

async function submitManualArticle(form) {
  const submitButton = form.querySelector('button[type="submit"]');
  const formData = new FormData(form);
  const articlePayload = {
    levelId: state.activeLevelId,
    title: String(formData.get('title') || '').trim(),
    topic: String(formData.get('topic') || '').trim(),
    keywords: String(formData.get('keywords') || '').trim(),
    summary: String(formData.get('summary') || '').trim(),
  };

  elements.manualArticleMessage.textContent = '';
  submitButton.disabled = true;

  try {
    const payload = await fetchJson('/api/articles', {
      method: 'POST',
      body: JSON.stringify(articlePayload),
    });

    state.levels = payload.levels || state.levels;
    state.activeLevelId = payload.levelId || state.activeLevelId;
    state.query = '';
    elements.searchInput.value = '';
    renderLevelOptions();
    render();
    form.reset();
    elements.manualArticleMessage.textContent = `Added "${payload.article?.title || articlePayload.title}" to this level.`;
  } catch (error) {
    elements.manualArticleMessage.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
}

async function saveSelectedLevel(selectedLevelId) {
  try {
    const payload = await fetchJson('/api/selected-level', {
      method: 'PATCH',
      body: JSON.stringify({ selectedLevelId }),
    });

    state.user = payload.user || state.user;
  } catch (error) {
    window.alert(error.message);
  }
}

async function loadAdminUsers() {
  try {
    const payload = await fetchJson('/api/admin/users');
    state.adminUsers = payload.users || [];
    if (!state.selectedAdminUserId || !state.adminUsers.some((user) => user.id === state.selectedAdminUserId)) {
      state.selectedAdminUserId = state.adminUsers[0]?.id || '';
    }
    renderAdminPanel();
  } catch (error) {
    elements.adminBonusList.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function cancelBonus(userId, eventId) {
  if (!window.confirm('Cancel this bonus? The event will stay in history but its points will no longer count.')) {
    return;
  }

  try {
    const payload = await fetchJson('/api/admin/cancel-bonus', {
      method: 'POST',
      body: JSON.stringify({ userId, eventId }),
    });
    state.adminUsers = payload.users || [];
    state.selectedAdminUserId = userId;
    renderAdminPanel();
  } catch (error) {
    window.alert(error.message);
  }
}

async function submitAuthForm(form, endpoint) {
  const formData = new FormData(form);
  const username = String(formData.get('username') || '').trim();
  const password = String(formData.get('password') || '');

  elements.authMessage.textContent = '';

  try {
    const payload = await fetchJson(endpoint, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });

    applyTrackerData(payload);
    form.reset();
    showTracker();
  } catch (error) {
    elements.authMessage.textContent = error.message;
  }
}

async function logout() {
  await fetchJson('/api/logout', { method: 'POST', body: '{}' });
  state.user = null;
  state.activityDates = [];
  state.levels = [];
  state.progress = {};
  state.responses = {};
  state.pointEvents = [];
  state.pointsSummary = null;
  state.adminUsers = [];
  state.activeLevelId = '';
  showAuthScreen('Logged out.');
}

function bindEvents() {
  elements.registerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitAuthForm(elements.registerForm, '/api/register');
  });

  elements.loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitAuthForm(elements.loginForm, '/api/login');
  });

  elements.manualArticleForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitManualArticle(elements.manualArticleForm);
  });

  elements.logoutButton.addEventListener('click', () => {
    logout();
  });

  elements.pointsCard.addEventListener('click', () => {
    showPointsPage();
  });

  elements.backToTasksButton.addEventListener('click', () => {
    showTasksPage();
  });

  elements.refreshAdminButton.addEventListener('click', () => {
    loadAdminUsers();
  });

  elements.adminUserSelect.addEventListener('change', (event) => {
    state.selectedAdminUserId = event.target.value;
    renderAdminPanel();
  });

  elements.levelSelect.addEventListener('change', (event) => {
    state.activeLevelId = event.target.value;
    state.user = {
      ...state.user,
      selectedLevelId: state.activeLevelId,
    };
    state.query = '';
    elements.searchInput.value = '';
    render();
    saveSelectedLevel(state.activeLevelId);
  });

  elements.searchInput.addEventListener('input', (event) => {
    state.query = event.target.value;
    render();
  });

  document.addEventListener('click', (event) => {
    const taskButton = event.target.closest('[data-article-id][data-task]');

    if (!taskButton) {
      return;
    }

    toggleTask(taskButton.dataset.articleId, taskButton.dataset.task);
  });

  document.addEventListener('click', (event) => {
    const cancelButton = event.target.closest('[data-admin-user-id][data-admin-event-id]');

    if (!cancelButton) {
      return;
    }

    cancelBonus(cancelButton.dataset.adminUserId, cancelButton.dataset.adminEventId);
  });

  document.addEventListener('submit', (event) => {
    const responseForm = event.target.closest('[data-response-article-id]');

    if (!responseForm) {
      return;
    }

    event.preventDefault();
    submitArticleResponse(responseForm);
  });
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function getNormalizedWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function validateRepetition(text) {
  const words = getNormalizedWords(text);

  if (!words.length) {
    return null;
  }

  const wordLimit = Math.floor(words.length * 0.2);
  const wordCounts = new Map();

  for (const word of words) {
    const count = (wordCounts.get(word) || 0) + 1;
    wordCounts.set(word, count);

    if (count > wordLimit) {
      return `The word "${word}" is repeated too much. No single word can be more than 20% of the response.`;
    }
  }

  if (words.length < 3) {
    return null;
  }

  const phraseLimit = Math.floor((words.length - 2) * 0.1);
  const phraseCounts = new Map();

  for (let index = 0; index <= words.length - 3; index += 1) {
    const phrase = words.slice(index, index + 3).join(' ');
    const count = (phraseCounts.get(phrase) || 0) + 1;
    phraseCounts.set(phrase, count);

    if (count > phraseLimit) {
      return `The phrase "${phrase}" is repeated too much. Repeated phrases cannot be more than 10% of the response.`;
    }
  }

  return null;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function init() {
  bindEvents();

  try {
    await loadSession();
  } catch (error) {
    showAuthScreen('Start the backend with npm start and open http://127.0.0.1:3000.');
  }
}

init();
