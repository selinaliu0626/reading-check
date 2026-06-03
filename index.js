const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'database.json');
const SESSION_COOKIE = 'taskTrackerSession';
const POINTS_PER_TASK = 5;
const RESPONSE_BONUS_POINTS = 10;
const MIN_RESPONSE_WORDS = 50;
const WEEKLY_BONUS_POINTS = 5;
const MONTHLY_BONUS_POINTS = 10;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const sessions = new Map();

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const levels = [
  {
    id: 'level-y',
    name: 'Level Y',
    description: 'Advanced articles with layered arguments, domain vocabulary, and evidence-based listening tasks.',
    articles: [
      {
        id: 'y-renewable-grid',
        title: 'When Renewable Energy Meets an Aging Grid',
        topic: 'Energy',
        keywords: ['renewable energy', 'power grid', 'infrastructure', 'climate'],
        summary: 'Analyze how solar and wind expansion creates new demands on older electrical systems.',
      },
      {
        id: 'y-teen-sleep',
        title: 'The Science Behind Teen Sleep Schedules',
        topic: 'Health',
        keywords: ['sleep', 'teenagers', 'health', 'school schedule'],
        summary: 'Evaluate research about circadian rhythm, school start times, and student performance.',
      },
      {
        id: 'y-ancient-maps',
        title: 'What Ancient Maps Reveal About Trade',
        topic: 'History',
        keywords: ['ancient maps', 'trade routes', 'history', 'navigation'],
        summary: 'Trace how map details can reveal economic priorities and cultural contact.',
      },
      {
        id: 'y-ai-classroom',
        title: 'Artificial Intelligence in the Classroom',
        topic: 'Technology',
        keywords: ['artificial intelligence', 'education', 'classroom', 'ethics'],
        summary: 'Compare arguments about AI tutors, academic honesty, and teacher decision-making.',
      },
      {
        id: 'y-coral-restoration',
        title: 'Can Scientists Rebuild Coral Reefs?',
        topic: 'Science',
        keywords: ['coral reefs', 'restoration', 'ocean', 'climate change'],
        summary: 'Follow a scientific explanation of reef nurseries, heat stress, and conservation tradeoffs.',
      },
      {
        id: 'y-public-art',
        title: 'Public Art and the Shape of a City',
        topic: 'Culture',
        keywords: ['public art', 'city planning', 'culture', 'community'],
        summary: 'Identify claims about how murals, sculptures, and monuments affect shared public spaces.',
      },
    ],
  },
  {
    id: 'level-z',
    name: 'Level Z',
    description: 'Highest-level practice with abstract themes, nuanced perspectives, and complex source evaluation.',
    articles: [
      {
        id: 'z-memory-archive',
        title: 'Who Owns a Community Archive?',
        topic: 'Society',
        keywords: ['archive', 'community', 'ownership', 'memory'],
        summary: 'Assess competing viewpoints about preserving documents, photographs, and oral histories.',
      },
      {
        id: 'z-deep-sea-mining',
        title: 'The Debate Over Deep-Sea Mining',
        topic: 'Environment',
        keywords: ['deep-sea mining', 'minerals', 'environment', 'policy'],
        summary: 'Weigh economic benefits against scientific uncertainty and ecological risk.',
      },
      {
        id: 'z-languages-online',
        title: 'Endangered Languages in Digital Spaces',
        topic: 'Language',
        keywords: ['endangered languages', 'digital media', 'identity', 'preservation'],
        summary: 'Examine how online tools can support language survival while changing cultural practice.',
      },
      {
        id: 'z-space-law',
        title: 'Why Space Needs New Rules',
        topic: 'Civics',
        keywords: ['space law', 'satellites', 'policy', 'international relations'],
        summary: 'Track legal and ethical questions around satellites, debris, ownership, and exploration.',
      },
      {
        id: 'z-algorithmic-bias',
        title: 'Understanding Algorithmic Bias',
        topic: 'Technology',
        keywords: ['algorithmic bias', 'data', 'fairness', 'machine learning'],
        summary: 'Evaluate examples showing how data choices can produce unfair automated decisions.',
      },
      {
        id: 'z-food-resilience',
        title: 'Building Resilient Food Systems',
        topic: 'Economics',
        keywords: ['food systems', 'supply chain', 'resilience', 'economics'],
        summary: 'Connect climate, transportation, labor, and policy factors in modern food networks.',
      },
    ],
  },
];

const seedDatabase = {
  levels,
  users: {},
};

function ensureDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(DB_PATH)) {
    writeDatabase(seedDatabase);
  }
}

function readDatabase() {
  ensureDatabase();

  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    const database = normalizeDatabase(parsed);

    if (ensureDefaultAdmin(database)) {
      writeDatabase(database);
    }

    return database;
  } catch (error) {
    const database = normalizeDatabase(seedDatabase);
    ensureDefaultAdmin(database);
    return database;
  }
}

function normalizeDatabase(parsed) {
  const databaseLevels = Array.isArray(parsed.levels) ? parsed.levels : levels;
  const users = {};

  if (parsed.users && typeof parsed.users === 'object') {
    for (const [userId, user] of Object.entries(parsed.users)) {
      users[userId] = normalizeUser(userId, user, databaseLevels);
    }
  }

  return {
    levels: databaseLevels,
    users,
    legacy: buildLegacyRecord(parsed, databaseLevels),
  };
}

function buildLegacyRecord(parsed, databaseLevels) {
  if (!parsed.user || typeof parsed.user !== 'object') {
    return null;
  }

  const progress = parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {};

  return {
    username: parsed.user.username || 'Can',
    selectedLevelId: inferSelectedLevelId(databaseLevels, progress, parsed.user.selectedLevelId),
    activityDates: Array.isArray(parsed.activityDates) ? parsed.activityDates : inferActivityDates(progress),
    pointEvents: inferPointEvents(progress, databaseLevels),
    responses: {},
    progress,
  };
}

function normalizeUser(userId, user, databaseLevels) {
  const progress = user.progress && typeof user.progress === 'object' ? user.progress : {};

  return {
    id: user.id || userId,
    username: user.username || userId,
    role: user.role === 'admin' ? 'admin' : 'user',
    passwordSalt: user.passwordSalt || '',
    passwordHash: user.passwordHash || '',
    selectedLevelId: inferSelectedLevelId(databaseLevels, progress, user.selectedLevelId),
    activityDates: Array.isArray(user.activityDates) ? user.activityDates : inferActivityDates(progress),
    pointEvents: Array.isArray(user.pointEvents) ? user.pointEvents : inferPointEvents(progress, databaseLevels),
    responses: user.responses && typeof user.responses === 'object' ? user.responses : {},
    progress,
  };
}

function writeDatabase(database) {
  const tempPath = `${DB_PATH}.tmp`;
  const storedDatabase = {
    levels: database.levels,
    users: database.users,
  };

  fs.writeFileSync(tempPath, `${JSON.stringify(storedDatabase, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, DB_PATH);
}

function ensureDefaultAdmin(database) {
  const adminId = getUserId(ADMIN_USERNAME);

  if (database.users[adminId]) {
    if (database.users[adminId].role !== 'admin') {
      database.users[adminId].role = 'admin';
      return true;
    }

    return false;
  }

  const passwordRecord = hashPassword(ADMIN_PASSWORD);
  database.users[adminId] = {
    id: adminId,
    username: ADMIN_USERNAME,
    role: 'admin',
    passwordSalt: passwordRecord.salt,
    passwordHash: passwordRecord.hash,
    selectedLevelId: database.levels[0]?.id || 'level-y',
    activityDates: [],
    pointEvents: [],
    responses: {},
    progress: {},
  };

  return true;
}

function sendJson(res, statusCode, payload, headers = {}) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(payload));
}

function readRequestJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';

    req.on('data', (chunk) => {
      body += chunk;

      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error('Request body is too large'));
      }
    });

    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(new Error('Invalid JSON body'));
      }
    });

    req.on('error', reject);
  });
}

function articleExists(database, articleId) {
  return database.levels.some((level) => level.articles.some((article) => article.id === articleId));
}

function findLevel(databaseLevels, levelId) {
  return databaseLevels.find((level) => level.id === levelId) || null;
}

function createManualArticle(database, payload) {
  const levelId = String(payload.levelId || '').trim();
  const title = String(payload.title || '').trim();
  const topic = String(payload.topic || '').trim();
  const summary = String(payload.summary || '').trim();
  const keywords = normalizeKeywords(payload.keywords);
  const level = findLevel(database.levels, levelId);

  if (!level) {
    return { error: 'Selected level does not exist.' };
  }

  if (!title || title.length > 120) {
    return { error: 'Article title must be 1 to 120 characters.' };
  }

  if (!topic || topic.length > 40) {
    return { error: 'Topic must be 1 to 40 characters.' };
  }

  if (!summary || summary.length > 280) {
    return { error: 'Summary must be 1 to 280 characters.' };
  }

  if (!keywords.length) {
    return { error: 'Add at least one keyword.' };
  }

  const article = {
    id: createUniqueArticleId(database.levels, title),
    title,
    topic,
    keywords,
    summary,
    addedAt: new Date().toISOString(),
  };

  level.articles.push(article);

  return { article, level };
}

function normalizeKeywords(value) {
  const source = Array.isArray(value) ? value.join(',') : String(value || '');

  return Array.from(
    new Set(
      source
        .split(',')
        .map((keyword) => keyword.trim())
        .filter(Boolean)
        .slice(0, 8),
    ),
  ).map((keyword) => keyword.slice(0, 32));
}

function createUniqueArticleId(databaseLevels, title) {
  const baseId = `manual-${slugify(title) || 'article'}`;

  if (!articleIdInLevels(databaseLevels, baseId)) {
    return baseId;
  }

  let candidate = '';

  do {
    candidate = `${baseId}-${crypto.randomUUID().slice(0, 8)}`;
  } while (articleIdInLevels(databaseLevels, candidate));

  return candidate;
}

function articleIdInLevels(databaseLevels, articleId) {
  return databaseLevels.some((level) => level.articles.some((article) => article.id === articleId));
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getTodayKey() {
  return getDateKey(new Date());
}

function getWeekKey(date) {
  const weekStart = getWeekStart(date);
  return getDateKey(weekStart);
}

function getMonthKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');

  return `${year}-${month}`;
}

function getWeekStart(date) {
  const start = new Date(date);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;

  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() + diff);

  return start;
}

function getWeekEnd(date) {
  const end = getWeekStart(date);
  end.setDate(end.getDate() + 7);

  return end;
}

function getMonthStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function getMonthEnd(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}

function inferActivityDates(progress) {
  return Array.from(
    new Set(
      Object.values(progress)
        .filter((articleProgress) => articleProgress?.reading || articleProgress?.listening)
        .map((articleProgress) => articleProgress.updatedAt)
        .filter(Boolean)
        .map((updatedAt) => getDateKey(new Date(updatedAt))),
    ),
  ).sort();
}

function inferPointEvents(progress, databaseLevels) {
  return Object.entries(progress).flatMap(([articleId, articleProgress]) => {
    const events = [];
    const createdAt = articleProgress.updatedAt || new Date().toISOString();
    const article = findArticle(databaseLevels, articleId);

    if (articleProgress.reading) {
      events.push(createPointEvent({
        articleId,
        articleTitle: article?.title || articleId,
        task: 'reading',
        points: POINTS_PER_TASK,
        type: 'task_done',
        createdAt,
      }));
    }

    if (articleProgress.listening) {
      events.push(createPointEvent({
        articleId,
        articleTitle: article?.title || articleId,
        task: 'listening',
        points: POINTS_PER_TASK,
        type: 'task_done',
        createdAt,
      }));
    }

    return events;
  });
}

function findArticle(databaseLevels, articleId) {
  for (const level of databaseLevels) {
    const article = level.articles.find((item) => item.id === articleId);

    if (article) {
      return article;
    }
  }

  return null;
}

function inferSelectedLevelId(databaseLevels, progress, selectedLevelId) {
  if (databaseLevels.some((level) => level.id === selectedLevelId)) {
    return selectedLevelId;
  }

  const progressedArticleIds = new Set(Object.keys(progress));
  const progressedLevel = databaseLevels.find((level) => level.articles.some((article) => progressedArticleIds.has(article.id)));

  return progressedLevel?.id || databaseLevels[0]?.id || 'level-y';
}

function createPointEvent({ articleId = null, articleTitle = null, task = null, points, type, createdAt = new Date().toISOString(), periodKey = null }) {
  return {
    id: crypto.randomUUID(),
    articleId,
    articleTitle,
    task,
    points,
    type,
    periodKey,
    createdAt,
  };
}

function getPointsSummary(user, now = new Date()) {
  const events = Array.isArray(user.pointEvents) ? user.pointEvents : [];
  const weekStart = getWeekStart(now);
  const weekEnd = getWeekEnd(now);
  const monthStart = getMonthStart(now);
  const monthEnd = getMonthEnd(now);
  const weekActivityDays = countActivityDaysInRange(user.activityDates, weekStart, weekEnd);
  const monthActivityDays = countActivityDaysInRange(user.activityDates, monthStart, monthEnd);

  return {
    total: sumPoints(events),
    week: {
      points: sumPointsInRange(events, weekStart, weekEnd),
      activityDays: weekActivityDays,
      bonusEarned: hasActiveBonusEvent(events, 'weekly_bonus', getWeekKey(now)),
      bonusTargetDays: 5,
      bonusPoints: WEEKLY_BONUS_POINTS,
    },
    month: {
      points: sumPointsInRange(events, monthStart, monthEnd),
      activityDays: monthActivityDays,
      bonusEarned: hasActiveBonusEvent(events, 'monthly_bonus', getMonthKey(now)),
      bonusTargetDays: 20,
      bonusPoints: MONTHLY_BONUS_POINTS,
    },
  };
}

function sumPoints(events) {
  return events
    .filter(isPointEventActive)
    .reduce((total, event) => total + Number(event.points || 0), 0);
}

function sumPointsInRange(events, start, end) {
  return sumPoints(events.filter((event) => {
    const createdAt = new Date(event.createdAt);
    return createdAt >= start && createdAt < end;
  }));
}

function countActivityDaysInRange(activityDates = [], start, end) {
  return activityDates.filter((dateKey) => {
    const date = new Date(`${dateKey}T00:00:00`);
    return date >= start && date < end;
  }).length;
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

function hasBonusEvent(events, type, periodKey) {
  return events.some((event) => event.type === type && event.periodKey === periodKey);
}

function hasActiveBonusEvent(events, type, periodKey) {
  return events.some((event) => event.type === type && event.periodKey === periodKey && isPointEventActive(event));
}

function isPointEventActive(event) {
  return !event.canceledAt;
}

function isCancelableBonusEvent(event) {
  return ['weekly_bonus', 'monthly_bonus', 'response_bonus'].includes(event.type);
}

function ensureBonusEvents(user, now = new Date()) {
  const events = Array.isArray(user.pointEvents) ? user.pointEvents : [];
  const weekKey = getWeekKey(now);
  const monthKey = getMonthKey(now);
  const weekActivityDays = countActivityDaysInRange(user.activityDates, getWeekStart(now), getWeekEnd(now));
  const monthActivityDays = countActivityDaysInRange(user.activityDates, getMonthStart(now), getMonthEnd(now));
  let changed = false;

  if (weekActivityDays >= 5 && !hasBonusEvent(events, 'weekly_bonus', weekKey)) {
    events.push(createPointEvent({
      points: WEEKLY_BONUS_POINTS,
      type: 'weekly_bonus',
      periodKey: weekKey,
      createdAt: now.toISOString(),
    }));
    changed = true;
  }

  if (monthActivityDays >= 20 && !hasBonusEvent(events, 'monthly_bonus', monthKey)) {
    events.push(createPointEvent({
      points: MONTHLY_BONUS_POINTS,
      type: 'monthly_bonus',
      periodKey: monthKey,
      createdAt: now.toISOString(),
    }));
    changed = true;
  }

  user.pointEvents = events;
  return changed;
}

function getUserId(username) {
  return username.trim().toLowerCase();
}

function validateCredentials(username, password) {
  if (!username || username.length > 40) {
    return 'Username must be 1 to 40 characters.';
  }

  if (!password || password.length < 4 || password.length > 100) {
    return 'Password must be 4 to 100 characters.';
  }

  return null;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 100_000, 64, 'sha512').toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  if (!user.passwordSalt || !user.passwordHash) {
    return false;
  }

  const { hash } = hashPassword(password, user.passwordSalt);
  const expected = Buffer.from(user.passwordHash, 'hex');
  const actual = Buffer.from(hash, 'hex');

  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || '')
      .split(';')
      .map((cookie) => cookie.trim())
      .filter(Boolean)
      .map((cookie) => {
        const separatorIndex = cookie.indexOf('=');
        return [cookie.slice(0, separatorIndex), decodeURIComponent(cookie.slice(separatorIndex + 1))];
      }),
  );
}

function getSessionUser(req, database) {
  const sessionId = parseCookies(req)[SESSION_COOKIE];
  const userId = sessionId ? sessions.get(sessionId) : null;

  if (!userId || !database.users[userId]) {
    return null;
  }

  return database.users[userId];
}

function requireAdmin(req, res, database) {
  const user = getSessionUser(req, database);

  if (!user) {
    sendJson(res, 401, { error: 'Log in first.' });
    return null;
  }

  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin access required.' });
    return null;
  }

  return user;
}

function createSessionHeaders(userId) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, userId);

  return {
    'Set-Cookie': `${SESSION_COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Lax`,
  };
}

function clearSessionHeaders(req) {
  const sessionId = parseCookies(req)[SESSION_COOKIE];

  if (sessionId) {
    sessions.delete(sessionId);
  }

  return {
    'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  };
}

function serializeTrackerData(database, user) {
  return {
    authenticated: true,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      selectedLevelId: user.selectedLevelId,
    },
    activityDates: user.activityDates,
    pointEvents: user.pointEvents,
    pointsSummary: getPointsSummary(user),
    responses: user.responses,
    levels: database.levels,
    progress: user.progress,
  };
}

function serializeAdminUsers(database) {
  return Object.values(database.users)
    .filter((user) => user.role !== 'admin')
    .map((user) => ({
      id: user.id,
      username: user.username,
      pointsSummary: getPointsSummary(user),
      pointEvents: (user.pointEvents || [])
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    }));
}

async function handleApi(req, res) {
  const method = req.method || 'GET';
  const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (method === 'GET' && requestUrl.pathname === '/api/session') {
    const database = readDatabase();
    const user = getSessionUser(req, database);

    if (!user) {
      sendJson(res, 200, { authenticated: false });
      return true;
    }

    if (ensureBonusEvents(user)) {
      writeDatabase(database);
    }

    sendJson(res, 200, serializeTrackerData(database, user));
    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/register') {
    try {
      const payload = await readRequestJson(req);
      const username = String(payload.username || '').trim();
      const password = String(payload.password || '');
      const validationError = validateCredentials(username, password);
      const database = readDatabase();
      const userId = getUserId(username);

      if (validationError) {
        sendJson(res, 400, { error: validationError });
        return true;
      }

      if (database.users[userId]) {
        sendJson(res, 409, { error: 'This username already exists. Log in instead.' });
        return true;
      }

      const passwordRecord = hashPassword(password);
      const shouldAdoptLegacy = database.legacy && getUserId(database.legacy.username) === userId;
      const legacy = shouldAdoptLegacy ? database.legacy : null;

      database.users[userId] = {
        id: userId,
        username,
        passwordSalt: passwordRecord.salt,
        passwordHash: passwordRecord.hash,
        selectedLevelId: inferSelectedLevelId(database.levels, legacy?.progress || {}, legacy?.selectedLevelId),
        activityDates: legacy?.activityDates || [],
        pointEvents: legacy?.pointEvents || [],
        responses: legacy?.responses || {},
        progress: legacy?.progress || {},
      };
      ensureBonusEvents(database.users[userId]);

      writeDatabase(database);
      sendJson(res, 201, serializeTrackerData(database, database.users[userId]), createSessionHeaders(userId));
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/login') {
    try {
      const payload = await readRequestJson(req);
      const username = String(payload.username || '').trim();
      const password = String(payload.password || '');
      const database = readDatabase();
      const user = database.users[getUserId(username)];

      if (!user || !verifyPassword(password, user)) {
        sendJson(res, 401, { error: 'Invalid username or password.' });
        return true;
      }

      if (ensureBonusEvents(user)) {
        writeDatabase(database);
      }

      sendJson(res, 200, serializeTrackerData(database, user), createSessionHeaders(user.id));
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/logout') {
    sendJson(res, 200, { authenticated: false }, clearSessionHeaders(req));
    return true;
  }

  if (method === 'GET' && requestUrl.pathname === '/api/data') {
    const database = readDatabase();
    const user = getSessionUser(req, database);

    if (!user) {
      sendJson(res, 401, { error: 'Log in first.' });
      return true;
    }

    if (ensureBonusEvents(user)) {
      writeDatabase(database);
    }

    sendJson(res, 200, serializeTrackerData(database, user));
    return true;
  }

  if (method === 'PATCH' && requestUrl.pathname === '/api/selected-level') {
    try {
      const payload = await readRequestJson(req);
      const selectedLevelId = String(payload.selectedLevelId || '').trim();
      const database = readDatabase();
      const user = getSessionUser(req, database);
      const levelExists = database.levels.some((level) => level.id === selectedLevelId);

      if (!user) {
        sendJson(res, 401, { error: 'Log in first.' });
        return true;
      }

      if (!levelExists) {
        sendJson(res, 400, { error: 'Selected level does not exist.' });
        return true;
      }

      user.selectedLevelId = selectedLevelId;
      writeDatabase(database);
      sendJson(res, 200, {
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          selectedLevelId: user.selectedLevelId,
        },
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'PATCH' && requestUrl.pathname === '/api/progress') {
    try {
      const payload = await readRequestJson(req);
      const { articleId, task, done } = payload;
      const database = readDatabase();
      const user = getSessionUser(req, database);

      if (!user) {
        sendJson(res, 401, { error: 'Log in first.' });
        return true;
      }

      if (!articleId || !['reading', 'listening'].includes(task) || typeof done !== 'boolean') {
        sendJson(res, 400, { error: 'Expected articleId, task reading/listening, and boolean done.' });
        return true;
      }

      if (!articleExists(database, articleId)) {
        sendJson(res, 404, { error: 'Article not found.' });
        return true;
      }

      user.progress[articleId] = {
        reading: Boolean(user.progress[articleId]?.reading),
        listening: Boolean(user.progress[articleId]?.listening),
        ...user.progress[articleId],
        [task]: done,
        updatedAt: new Date().toISOString(),
      };

      if (done) {
        user.activityDates = Array.from(new Set([...(user.activityDates || []), getTodayKey()])).sort();
      }

      user.pointEvents = Array.isArray(user.pointEvents) ? user.pointEvents : inferPointEvents(user.progress, database.levels);
      user.pointEvents.push(createPointEvent({
        articleId,
        articleTitle: findArticle(database.levels, articleId)?.title || articleId,
        task,
        points: done ? POINTS_PER_TASK : -POINTS_PER_TASK,
        type: done ? 'task_done' : 'task_unmarked',
      }));
      ensureBonusEvents(user);

      writeDatabase(database);
      sendJson(res, 200, {
        progress: user.progress,
        activityDates: user.activityDates,
        pointEvents: user.pointEvents,
        pointsSummary: getPointsSummary(user),
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/articles') {
    try {
      const payload = await readRequestJson(req);
      const database = readDatabase();
      const user = getSessionUser(req, database);

      if (!user) {
        sendJson(res, 401, { error: 'Log in first.' });
        return true;
      }

      const result = createManualArticle(database, payload);

      if (result.error) {
        sendJson(res, 400, { error: result.error });
        return true;
      }

      writeDatabase(database);
      sendJson(res, 201, {
        article: result.article,
        levelId: result.level.id,
        levels: database.levels,
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/article-response') {
    try {
      const payload = await readRequestJson(req);
      const articleId = String(payload.articleId || '').trim();
      const responseText = String(payload.responseText || '').trim();
      const database = readDatabase();
      const user = getSessionUser(req, database);
      const article = findArticle(database.levels, articleId);
      const wordCount = countWords(responseText);
      const repetitionError = validateRepetition(responseText);

      if (!user) {
        sendJson(res, 401, { error: 'Log in first.' });
        return true;
      }

      if (!article) {
        sendJson(res, 404, { error: 'Article not found.' });
        return true;
      }

      if (wordCount < MIN_RESPONSE_WORDS) {
        sendJson(res, 400, {
          error: `Response must be at least ${MIN_RESPONSE_WORDS} words.`,
          wordCount,
        });
        return true;
      }

      if (repetitionError) {
        sendJson(res, 400, {
          error: repetitionError,
          wordCount,
        });
        return true;
      }

      user.responses = user.responses && typeof user.responses === 'object' ? user.responses : {};
      user.pointEvents = Array.isArray(user.pointEvents) ? user.pointEvents : inferPointEvents(user.progress, database.levels);

      const alreadyAwarded = Boolean(user.responses[articleId]?.pointsAwarded);
      user.responses[articleId] = {
        articleId,
        articleTitle: article.title,
        responseText,
        wordCount,
        pointsAwarded: true,
        updatedAt: new Date().toISOString(),
      };

      if (!alreadyAwarded) {
        user.pointEvents.push(createPointEvent({
          articleId,
          articleTitle: article.title,
          points: RESPONSE_BONUS_POINTS,
          type: 'response_bonus',
        }));
      }

      ensureBonusEvents(user);
      writeDatabase(database);
      sendJson(res, 200, {
        responses: user.responses,
        pointEvents: user.pointEvents,
        pointsSummary: getPointsSummary(user),
        awardedPoints: alreadyAwarded ? 0 : RESPONSE_BONUS_POINTS,
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (method === 'GET' && requestUrl.pathname === '/api/admin/users') {
    const database = readDatabase();
    const admin = requireAdmin(req, res, database);

    if (!admin) {
      return true;
    }

    sendJson(res, 200, { users: serializeAdminUsers(database) });
    return true;
  }

  if (method === 'POST' && requestUrl.pathname === '/api/admin/cancel-bonus') {
    try {
      const payload = await readRequestJson(req);
      const targetUserId = String(payload.userId || '').trim();
      const eventId = String(payload.eventId || '').trim();
      const database = readDatabase();
      const admin = requireAdmin(req, res, database);
      const targetUser = database.users[targetUserId];
      const event = targetUser?.pointEvents?.find((pointEvent) => pointEvent.id === eventId);

      if (!admin) {
        return true;
      }

      if (!targetUser || targetUser.role === 'admin') {
        sendJson(res, 404, { error: 'Target user not found.' });
        return true;
      }

      if (!event) {
        sendJson(res, 404, { error: 'Point event not found.' });
        return true;
      }

      if (!isCancelableBonusEvent(event)) {
        sendJson(res, 400, { error: 'Only bonus point events can be canceled.' });
        return true;
      }

      if (event.canceledAt) {
        sendJson(res, 400, { error: 'This bonus is already canceled.' });
        return true;
      }

      event.canceledAt = new Date().toISOString();
      event.canceledBy = admin.id;
      writeDatabase(database);
      sendJson(res, 200, {
        users: serializeAdminUsers(database),
        targetUser: {
          id: targetUser.id,
          username: targetUser.username,
          pointsSummary: getPointsSummary(targetUser),
        },
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }

    return true;
  }

  if (requestUrl.pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'API route not found.' });
    return true;
  }

  return false;
}

function resolveRequestPath(urlPath) {
  const cleanPath = urlPath === '/' ? '/index.html' : urlPath;
  const decodedPath = decodeURIComponent(cleanPath.split('?')[0]);
  const filePath = path.normalize(path.join(PUBLIC_DIR, decodedPath));

  if (!filePath.startsWith(PUBLIC_DIR) || filePath.startsWith(DATA_DIR)) {
    return null;
  }

  return filePath;
}

function serveStatic(req, res) {
  const filePath = resolveRequestPath(req.url || '/');

  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(contents);
  });
}

const server = http.createServer(async (req, res) => {
  const handledByApi = await handleApi(req, res);

  if (!handledByApi) {
    serveStatic(req, res);
  }
});

ensureDatabase();
server.listen(PORT, HOST, () => {
  console.log(`Task tracker running at http://${HOST}:${PORT}`);
  console.log(`Database file: ${DB_PATH}`);
});
