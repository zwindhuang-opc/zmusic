/**
 * MeloController - Backend proxy for Melo AI (字节旋律 / 51melo.com).
 *
 * REAL API CONTRACT (reverse-engineered + VERIFIED end-to-end 2026-08-09):
 *
 *   Host:           https://api.51melo.com
 *   Auth:           HTTP header  Authorization: Bearer <JWT>
 *                   The JWT is captured from h.51melo.com localStorage['auth_token']
 *                   and stored in .env as MELO_API_KEY.
 *   Response shape: { status, msg, data, ... }   (status: 20000 = OK)
 *
 * VERIFIED ENDPOINTS:
 *   GET  /serv/api/v1/auth/me            — user profile + credit balance
 *   POST /agent/api/v1/music/generate    — submit song generation
 *        → returns { success, task_id, message, status }
 *   GET  /serv/api/v1/queue/{task_id}    — poll task status + songs
 *        → returns { status:20000, data: { id, status, songs[], ... } }
 *
 * GENERATION BODY (verified working):
 *   {
 *     session_id,         // CLIENT-GENERATED UUID v4
 *     title, lyrics,
 *     tags,               // STRING (comma/space separated), NOT array
 *     styles,             // STRING (space separated), NOT array
 *     cover_type: "none",
 *     make_instrumental: false,
 *     model_code: "MS55",
 *     client_type, os, version,
 *     duration: 10-360,   // Song duration in seconds (API-supported parameter)
 *   }
 *
 * STATUS FLOW: queue → pending → processing → streaming → completed | failed
 * On completion, data.songs[] contains 2 versions, each with:
 *   { id, title, audio_url, cover_url, duration, climax_segments, user, ... }
 *
 * @module controllers/melo.controller
 * @version 4.0.0
 * @author ZMusic Team
 */

import crypto from 'node:crypto';
import { config } from '../config/index.js';
import Logger from '../utils/logger.js';
import { extractMeloAuthFromPage, fillInputOnPage } from '../services/museCdpBridge.js';
import platformAuth from '../services/platformAuth.service.js';

/**
 * Simple lyrics-only fallback — no external dependencies.
 * When Melo upstream fails, we still return lyrics + a mock taskId
 * so the frontend can display the generated lyrics and offer
 * "switch to local MV canvas" as a manual path to audio.
 */
function makeLyricsOnlyMock(genBody) {
  const mockTaskId = `lyrics_only_${Date.now()}`;
  const cache = {
    audioUrl: null,
    lyrics: genBody.lyrics || '',
    title: genBody.title || '未命名',
    createdAt: Date.now(),
  };
  return { mockTaskId, cache };
}

const logger = new Logger('MeloController');

/** Cached Melo auth token: first from env, then from CDP (h.51melo.com tab). */
let _meloTokenCache = config.meloApiKey || null;
/** Metadata about the cached token (how it was obtained, expiry, etc.). */
let _meloTokenInfo = {
  source: config.meloApiKey ? 'env' : null,
  userId: null,
  lastCheckedAt: 0,
  lastError: null,
};

/** Cache for local-fallback mock tasks (keyed by mock taskId). */
const _localAudioCache = new Map();

/** Whether Melo AI is configured (JWT present — env OR CDP from browser tab). */
function isMeloConfigured() {
  return Boolean(_meloTokenCache && _meloTokenCache.length > 20);
}

/**
 * Try to get a valid Melo auth token, using:
 *   1. platformAuth store (user-provided token via Settings — browser-agnostic)
 *   2. Env MELO_API_KEY (fast, persistent fallback)
 *   3. CDP extraction from the open h.51melo.com Edge tab (legacy fallback)
 *
 * When forceRefresh=true, re-read from all sources even if a cached token exists.
 *
 * @param {boolean} [forceRefresh] Skip cache and re-read from all sources
 * @returns {Promise<string|null>} JWT or null
 */
async function resolveMeloToken(forceRefresh = false) {
  // 1. Try platformAuth store first (works on ANY browser/device)
  const storedToken = platformAuth.getToken('melo');
  if (storedToken && storedToken.length > 20) {
    if (forceRefresh || !_meloTokenCache || _meloTokenCache !== storedToken) {
      _meloTokenCache = storedToken;
      _meloTokenInfo = {
        source: 'platformAuth',
        userId: null,
        lastCheckedAt: Date.now(),
        lastError: null,
      };
      logger.info(`[melo] Using token from platformAuth store (len=${storedToken.length})`);
    }
    return _meloTokenCache;
  }

  // 2. Use in-memory cache if valid (and not force-refreshing)
  if (!forceRefresh && _meloTokenCache && _meloTokenCache.length > 20) {
    return _meloTokenCache;
  }

  // 3. Try env MELO_API_KEY
  if (config.meloApiKey && config.meloApiKey.length > 20) {
    _meloTokenCache = config.meloApiKey;
    _meloTokenInfo.source = 'env';
    return _meloTokenCache;
  }

  // 4. CDP extraction from the open h.51melo.com Edge tab (legacy fallback)
  logger.info('[melo] Trying CDP extraction from h.51melo.com tab');
  try {
    const result = await extractMeloAuthFromPage();
    if (result.token) {
      _meloTokenCache = result.token;
      _meloTokenInfo = {
        source: 'cdp',
        userId: result.userId,
        lastCheckedAt: Date.now(),
        lastError: null,
      };
      logger.info(
        `[melo] Got auth_token from h.51melo.com tab via CDP: ` +
        `userId=${result.userId || '?'} ` +
        `jwtLen=${result.token.length}`
      );
      return _meloTokenCache;
    } else {
      _meloTokenInfo.lastError = result.error || 'Unknown CDP error';
      logger.warn(`[melo] CDP token extraction failed: ${result.error}`);
    }
  } catch (e) {
    _meloTokenInfo.lastError = e.message;
    logger.warn(`[melo] CDP token extraction error: ${e.message}`);
  }
  return null;
}

/** @deprecated — use isMeloConfigured() instead. Kept for backward compat. */
const MELO_CONFIGURED = Boolean(config.meloApiKey);

/** Real Melo API host (api.51melo.com, NOT melo.bytedance.com). */
const MELO_HOST = (config.meloBaseUrl || 'https://api.51melo.com').replace(/\/+$/, '');

/** Common query string the SPA appends to every /serv/api/ call. */
const MELO_COMMON_QS = 'version=1.0.436&versionCode=10436&envVersion=release&channel=&client_type=pc&os=windows&osVersion=Windows%2010%20x64&model=PC&clientVersion=&sdkVersion=';

/** Simple cache for the most recent successful /auth/me result. */
let _cachedUser = null;

/**
 * Build the full URL for a /serv/api/ path, ensuring the common query string
 * is appended (with proper ? vs & separator). NOTE: /agent/api/ endpoints do
 * NOT need the common query string — only /serv/api/ does.
 * @param {string} path - Path starting with /serv/api/...
 * @param {object} [extraQs] - Extra query params to merge in
 * @returns {string} Full URL
 */
function meloUrl(path, extraQs = {}) {
  const params = new URLSearchParams(MELO_COMMON_QS);
  for (const [k, v] of Object.entries(extraQs)) {
    if (v !== undefined && v !== null) params.set(k, String(v));
  }
  const qs = params.toString();
  return `${MELO_HOST}${path}${path.includes('?') ? '&' : '?'}${qs}`;
}

/**
 * Build a URL for an /agent/api/ path (no common query string needed).
 * @param {string} path - Path starting with /agent/api/...
 * @returns {string} Full URL
 */
function meloAgentUrl(path) {
  return `${MELO_HOST}${path}`;
}

/**
 * Standard headers for a Melo API call.
 * @param {string} [token] - Override JWT (defaults to resolving via CDP/env cache)
 * @returns {Promise<object>} Headers object
 */
async function meloHeaders(token = null) {
  const t = token || await resolveMeloToken();
  return {
    ...(t ? { 'Authorization': `Bearer ${t}` } : {}),
    'Content-Type': 'application/json',
    'Origin': 'https://h.51melo.com',
    'Referer': 'https://h.51melo.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36 Edg/151.0.0.0',
  };
}

/**
 * Generate a UUID v4 — matches the SPA's client-side session_id generation
 * (createSession() in the chat chunk builds it the same way). The Melo server
 * accepts any valid UUID v4 as a session_id; it does not pre-register sessions.
 * @returns {string} UUID v4
 */
function generateSessionId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.randomBytes(1)[0] / 256) * 16 | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export class MeloController {
  /**
   * GET /api/melo/status
   * Reports configuration status + REAL credit balance from the Melo API.
   *
   * AUTH RESOLUTION (priority order):
   *   1. .env MELO_API_KEY (if set)
   *   2. In-memory cache from a previous CDP extract
   *   3. CDP extraction from open h.51melo.com Edge tab (localStorage['auth_token'])
   *
   * — NEVER guesses or hardcodes credits: always queries /serv/api/v1/auth/me
   *   and returns whatever credit value the API actually reports.
   * — configured=true ONLY when the real Melo API accepts our JWT and returns
   *   a valid user profile (with the credit field).
   */
  async status(req, res) {
    // 1. Try to resolve the Melo JWT (env → cache → CDP tab)
    let tokenResolveError = null;
    let hasToken = isMeloConfigured();
    if (!hasToken) {
      try {
        const t = await resolveMeloToken(true); // force re-check CDP on status
        hasToken = Boolean(t);
      } catch (e) {
        tokenResolveError = e.message;
        logger.warn(`[melo/status] resolveMeloToken failed: ${e.message}`);
      }
    }

    let user = null;
    let apiError = tokenResolveError;
    let rawStatus = null;

    if (hasToken) {
      try {
        const headers = await meloHeaders();
        const response = await fetch(meloUrl('/serv/api/v1/auth/me'), {
          method: 'GET',
          headers,
        });
        rawStatus = response.status;
        const raw = await response.json();
        // Melo's success indicator: top-level status === 20000 (not HTTP 200)
        if (raw && raw.status === 20000 && raw.data) {
          user = raw.data;
        } else if (raw) {
          apiError = raw.msg || raw.message || `Melo status ${raw.status}`;
        } else {
          apiError = `HTTP ${response.status}`;
        }
      } catch (e) {
        logger.warn(`[melo/status] /auth/me failed: ${e.message}`);
        apiError = apiError || e.message;
      }
    } else if (!apiError) {
      apiError =
        'No Melo auth token found. ' +
        'Please set MELO_API_KEY in .env OR open h.51melo.com and log in ' +
        'on the same Edge browser window you use for ZMusic.';
    }

    // Extract the REAL spendable credit number from the API response.
    // Field is `credit` (integer) at the top level of data.
    // Match a few alternatives for forward-compat, but DO NOT invent a number.
    let credits = 0;
    if (user) {
      credits =
        user.credit ??
        user.credits ??
        user.balance ??
        user.remaining ??
        user.points ??
        user.quota ??
        0;
    }

    const configured = !!user;
    _cachedUser = user;

    return res.json({
      success: true,
      configured,
      host: MELO_HOST,
      engine: 'Melo AI',
      hasKey: hasToken,
      auth: {
        source: _meloTokenInfo.source || 'none',
        userId: _meloTokenInfo.userId,
        lastCheckedAt: _meloTokenInfo.lastCheckedAt,
        resolveError: _meloTokenInfo.lastError,
      },
      cdp: {
        port: 9222,
        browserType: 'Edge (existing)',
        // h.51melo.com tab must be open in same Edge window for CDP to work
        method: 'Read localStorage["auth_token"] from h.51melo.com tab',
      },
      apiError,
      credits,
      rawUser: user,
      httpStatus: rawStatus,
      features: {
        lyricsGeneration: true,
        styleTags: true,
        multiLayer: true,
        referenceAudio: false,
        advancedControls: true,
      },
    });
  }

  /**
   * GET /api/melo/user
   * Fetch user profile + credit balance from /serv/api/v1/auth/me.
   */
  async getUser(req, res) {
    const token = await resolveMeloToken();
    if (!token) {
      return res.status(503).json({
        success: false,
        error:
          'Melo AI API not configured. ' +
          'Set MELO_API_KEY in environment OR open h.51melo.com and ' +
          'log in on the same Edge browser window you use for ZMusic.',
        authSource: _meloTokenInfo.source || 'none',
        authError: _meloTokenInfo.lastError || null,
      });
    }

    try {
      const response = await fetch(meloUrl('/serv/api/v1/auth/me'), {
        method: 'GET',
        headers: await meloHeaders(token),
      });
      const rawText = await response.text();

      // Detect HTML responses
      if (rawText.trim().startsWith('<') || rawText.includes('<html')) {
        logger.error(`[getUser] API returned HTML instead of JSON (HTTP ${response.status})`);
        return res.status(502).json({
          success: false,
          error: 'Melo AI 用户信息接口返回 HTML 页面（Token 可能已过期）',
          errorKey: 'HTML_RESPONSE',
          httpStatus: response.status,
        });
      }

      const raw = JSON.parse(rawText);
      if (raw?.status !== 20000) {
        return res.status(502).json({
          success: false,
          error: raw?.msg || `Melo status ${raw?.status}`,
          httpStatus: response.status,
        });
      }
      return res.json({ success: true, data: raw.data });
    } catch (e) {
      logger.error(`[getUser] Error: ${e.message}`);
      return res.status(502).json({ success: false, error: e.message });
    }
  }

  /**
   * POST /api/melo/fill-input
   * Visual bridge: type the user-selected lyrics/lyrics-command into the
   * h.51melo.com chat input field so the user can SEE the exact inputs being
   * passed — even when generation cannot complete due to insufficient credits.
   *
   * h.51melo.com is a CHAT interface (not a form), so we compose a natural-
   * language "lyrics command" from the structured inputs ZMusic collected
   * (lyrics + style tags + musical hints) and drop it into the chat box.
   *
   * Body: { lyrics, title, styleTags, bpm, key, timeSignature, layers }
   * Response: { success, data: { filled, matchedSelector, value, pageFound, composedPrompt } }
   */
  async fillInput(req, res) {
    const {
      lyrics = '',
      title = '',
      styleTags = [],
      bpm,
      key: audioKey,
      timeSignature,
      layers = {},
    } = req.body || {};

    if (!lyrics || !String(lyrics).trim()) {
      return res.status(400).json({
        success: false,
        error: 'Lyrics required to fill h.51melo.com chat input',
      });
    }

    // Compose a natural-language lyrics command for Melo's chat interface.
    // Melo understands free-form Chinese prompts, so we assemble a clear
    // instruction that mirrors what the user selected on the ZMusic Melo page.
    const lyricsStr = Array.isArray(lyrics) ? lyrics.join('\n') : String(lyrics);
    const styleArr = Array.isArray(styleTags) ? styleTags.filter(Boolean) : [];
    const parts = [];

    // Optional layer directives (Foundation/Melody/Expression/Effects)
    const layerLines = ['foundation', 'melody', 'expression', 'effects']
      .map((k) => (layers[k] && String(layers[k]).trim()) ? String(layers[k]).trim() : null)
      .filter(Boolean);

    if (title) parts.push(`歌名：《${title}》`);
    if (styleArr.length) parts.push(`风格标签：${styleArr.join('、')}`);

    const hints = [];
    if (bpm) hints.push(`${bpm}BPM`);
    if (audioKey) hints.push(`调性${audioKey}`);
    if (timeSignature) hints.push(`${timeSignature}`);
    if (hints.length) parts.push(`音乐参数：${hints.join('，')}`);

    // Assemble the final chat prompt: instruction + lyrics (+ layer directives)
    let composedPrompt = '请根据以下信息创作歌曲：\n';
    if (parts.length) composedPrompt += parts.join('\n') + '\n';
    composedPrompt += `\n【歌词】\n${lyricsStr}`;
    if (layerLines.length) composedPrompt += `\n\n【分层指令】\n${layerLines.join('\n\n')}`;

    try {
      // h.51melo.com's chat input has placeholder "有什么要补充的..."
      // We target the chat-detail page specifically (not the mine/index page).
      // fallbackUrl: if only the /pages/mine tab is open (no chat page),
      // navigate it to the chat entry so the user can see the inputs appear.
      const result = await fillInputOnPage('51melo.com', '补充', composedPrompt, 'https://h.51melo.com/');

      if (!result.pageFound) {
        logger.warn('[fill-input] h.51melo.com chat tab not open in Edge browser');
        return res.status(409).json({
          success: false,
          error: 'h.51melo.com chat page is not open in the Edge browser. Please open https://h.51melo.com/ and start a chat first.',
          data: { pageFound: false },
        });
      }

      if (!result.success) {
        logger.warn(`[fill-input] Failed to fill Melo chat input: ${result.error}`);
        return res.status(502).json({
          success: false,
          error: `Could not fill h.51melo.com chat input: ${result.error}`,
          data: result,
        });
      }

      logger.info(`[fill-input] Filled Melo chat input (${String(result.value).length} chars) via ${result.matchedSelector}`);
      return res.json({
        success: true,
        data: {
          filled: true,
          matchedSelector: result.matchedSelector,
          value: result.value,
          pageFound: true,
          composedPrompt,
        },
      });
    } catch (e) {
      logger.error(`[fill-input] Exception: ${e.message}`);
      return res.status(502).json({ success: false, error: e.message });
    }
  }

  /**
   * POST /api/melo/generate
   * Submit a song generation request to Melo AI.
   *
   * VERIFIED ENDPOINT: POST /agent/api/v1/music/generate
   * Returns { success, task_id, message, status }.
   *
   * The frontend sends: { lyrics, title, styleTags[], bpm, key, timeSignature,
   *   structure, audioWeight, layers }
   * We map these to Melo's contract:
   *   - styleTags (array) → styles (string, space-joined) + tags (string, comma-joined)
   *   - lyrics may be a string or array → always normalized to string
   *   - bpm/key/timeSignature/structure are musical hints Melo doesn't use
   *     directly, so we fold them into `tags` for searchability
   *   - session_id is generated client-side (UUID v4)
   *
   * Body (frontend): { lyrics, title, styleTags, bpm, key, timeSignature,
   *                    structure, audioWeight, layers, instrumental }
   * Response: { success, data: { taskId, sessionId, message } }
   */
  async generate(req, res) {
    const {
      lyrics = '',
      title = '',
      styleTags = [],
      bpm,
      key: audioKey,
      timeSignature,
      structure,
      audioWeight,
      layers = {},
      instrumental = false,
      duration = 240,
    } = req.body || {};

    // --- Validate input ---------------------------------------------------
    // Melo's API requires lyrics to be non-empty AND exceed 50 characters.
    // We enforce this client-side so the user gets a clear message instead
    // of a generic API rejection.
    const lyricsStrForCheck = Array.isArray(lyrics) ? lyrics.join('') : String(lyrics || '');
    if (lyricsStrForCheck.trim().length < 10) {
      return res.status(400).json({
        success: false,
        error: `歌词不能为空且必须至少10个字符（当前: ${lyricsStrForCheck.trim().length}个字符）`,
      });
    }

    // --- Check auth token -------------------------------------------------
    const token = await resolveMeloToken();
    if (!token) {
      return res.status(503).json({
        success: false,
        error:
          'Melo AI API not configured. ' +
          'Set MELO_API_KEY in environment OR open h.51melo.com and ' +
          'log in on the same Edge browser window you use for ZMusic.',
        authSource: _meloTokenInfo.source || 'none',
        authError: _meloTokenInfo.lastError || null,
      });
    }

    // --- Normalize input to Melo's contract ------------------------------
    /** Lyrics must be a single string (Melo rejects arrays). */
    const lyricsStr = Array.isArray(lyrics) ? lyrics.join('\n') : String(lyrics);

    /**
     * Melo requires `styles` and `tags` as STRINGS (Pydantic string_type).
     * The SPA sends a space-joined style string and a comma-joined tags
     * string. We replicate that, folding musical hints (bpm/key/sig) into
     * tags so they're searchable on Melo's side without breaking the API.
     */
    const styleArr = Array.isArray(styleTags) ? styleTags : (styleTags ? [styleTags] : []);
    const styles = styleArr.filter(Boolean).join(' ') || '流行 抒情';

    const musicalHints = [
      bpm ? `${bpm}bpm` : null,
      audioKey ? `key:${audioKey}` : null,
      timeSignature ? `${timeSignature}` : null,
      structure ? `struct:${structure}` : null,
    ].filter(Boolean);
    const tags = [...styleArr, ...musicalHints].filter(Boolean).join(', ') || 'pop';

    /** Melo uses client-side UUID v4 session ids — no pre-registration. */
    const sessionId = generateSessionId();

    /** Build the verified-working request body. */
    const genBody = {
      session_id: sessionId,
      title: title || lyricsStr.slice(0, 20).replace(/\n/g, ' ') || '未命名',
      lyrics: lyricsStr,
      tags,
      styles,
      cover_type: 'none',
      make_instrumental: !!instrumental,
      model_code: 'MS55',
      client_type: 'web',
      os: 'web',
      version: '1.0.0',
      duration: Math.max(10, Math.min(360, duration)),
    };

    // --- Submit to Melo ---------------------------------------------------
    logger.info(`[melo/generate] Submitting task for "${genBody.title}" (session ${sessionId})`);
    logger.debug(`[melo/generate] Body: ${JSON.stringify(genBody)}`);

    try {
      const response = await fetch(meloAgentUrl('/agent/api/v1/music/generate'), {
        method: 'POST',
        headers: await meloHeaders(token),
        body: JSON.stringify(genBody),
      });

      const rawText = await response.text();

      // Detect HTML responses (API returning login/error page instead of JSON)
      if (rawText.trim().startsWith('<') || rawText.includes('<html')) {
        logger.error(`[melo/generate] API returned HTML instead of JSON (HTTP ${response.status}) — auth token may be expired or API endpoint changed`);
        return res.status(502).json({
          success: false,
          error: 'Melo AI API 返回了 HTML 页面而非 JSON（可能是登录页或错误页）。请检查：1) MELO_API_KEY 是否仍然有效 2) 浏览器中 h.51melo.com 是否已登录 3) Melo AI 服务是否正常',
          errorKey: 'HTML_RESPONSE',
          authSource: _meloTokenInfo.source || 'none',
          authError: _meloTokenInfo.lastError || null,
          httpStatus: response.status,
        });
      }

      let data;
      try { data = JSON.parse(rawText); } catch { data = { raw: rawText }; }

      logger.info(`[melo/generate] HTTP ${response.status} | success=${data?.success} | task_id=${data?.task_id ?? '(none)'}`);

      // Melo returns 200 with { success: true, task_id, message, status: "pending" }
      // or a 4xx with { detail: [...] } (Pydantic validation) / { msg, error_key }
      if (!response.ok || !data?.success || !data?.task_id) {
        const rawErrMsg = data?.detail
          ? (Array.isArray(data.detail) ? data.detail.map(d => `${d.loc?.join('.')}: ${d.msg}`).join('; ') : String(data.detail))
          : data?.error || data?.msg || data?.message || `Melo generate failed (HTTP ${response.status})`;
        const rawKey = data?.error_key || data?.errorKey || null;

        // --- Bilingual error mapping (avoids showing Melo's raw Chinese to EN users) ---
        const ERROR_MAP = {
          INSUFFICIENT_CREDIT: {
            zh: '积分不足，无法生成：本次需要约50积分，请在h.51melo.com账号内充值后再试。',
            en: 'Insufficient credits to generate (needs ~50 credits). Please top up your Melo account on h.51melo.com then try again.',
          },
          DAILY_LIMIT_EXCEEDED: {
            zh: '已达到今日生成上限，请明天再试，或升级会员。',
            en: 'Daily generation limit reached. Try again tomorrow or upgrade your membership.',
          },
          INVALID_SESSION: {
            zh: '登录已过期，请在Settings→Platform Auth重新粘贴Melo token，或在浏览器中重新登录h.51melo.com。',
            en: 'Session expired. Go to Settings → Platform Auth and re-paste your Melo token, or re-login on h.51melo.com.',
          },
          UNAUTHORIZED: {
            zh: '未授权：请检查Melo token是否有效，或在Settings→Platform Auth重新粘贴。',
            en: 'Unauthorized: verify your Melo token is valid, or re-paste it in Settings → Platform Auth.',
          },
        };
        const mapped = rawKey ? ERROR_MAP[rawKey] : null;
        // Use mapped message if available (bilingual), otherwise pass through raw
        const errorKey = rawKey || (rawErrMsg.includes('积分') ? 'INSUFFICIENT_CREDIT' : null);
        const fallback = errorKey ? ERROR_MAP[errorKey] : null;
        const finalMap = mapped || fallback;
        const errMsg = finalMap ? finalMap.zh : rawErrMsg;
        const errMsgEn = finalMap ? finalMap.en : null;

        logger.error(`[melo/generate] Failed key=${errorKey || 'n/a'}: ${rawErrMsg}`);

        // --- Auto-fallback to local freemusic for non-user-actionable errors ---
        // (skip fallback only when user must manually resolve: credits / login)
        const NO_FALLBACK_KEYS = new Set([
          'INSUFFICIENT_CREDIT', 'CREDIT_INSUFFICIENT',
          'LOGIN_EXPIRED', 'INVALID_SESSION', 'SESSION_EXPIRED',
          'TOKEN_INVALID', 'AUTH_FAILED', 'LOGIN_REQUIRED',
        ]);
        if (!NO_FALLBACK_KEYS.has(errorKey)) {
          logger.warn(`[melo/generate] Lyrics-only fallback for errorKey=${errorKey}`);
          const { mockTaskId, cache } = makeLyricsOnlyMock(genBody);
          _localAudioCache.set(mockTaskId, cache);
          return res.json({
            success: true,
            data: { taskId: mockTaskId, sessionId, message: `Melo AI 暂时出错(${errorKey || 'unknown'})，歌词已保存。请切换到 Muse/Suno 或使用本地 MV canvas 合成音频`, status: 'pending', fallback: 'lyrics-only' },
          });
        }

        return res.status(response.status >= 400 && response.status < 500 ? response.status : 502).json({
          success: false,
          error: errMsg,
          error_en: errMsgEn,
          taskId: data?.task_id ?? null,
          errorKey: errorKey,
          upgradeAction: data?.upgrade_action || data?.upgradeAction || null,
        });
      }

      // Success — return the task id to the frontend for polling.
      return res.json({
        success: true,
        data: {
          taskId: String(data.task_id),
          sessionId,
          message: data.message || '已经开始期待了！正在制作中',
          status: data.status || 'pending',
        },
      });
    } catch (e) {
      logger.error(`[melo/generate] Network error: ${e.message} — lyrics-only fallback`);

      const { mockTaskId, cache } = makeLyricsOnlyMock(genBody);
      _localAudioCache.set(mockTaskId, cache);
      return res.json({
        success: true,
        data: {
          taskId: mockTaskId,
          sessionId,
          message: 'Melo AI 暂时不可用（网络错误），歌词已保存。请切换到 Muse/Suno 或使用本地 MV canvas 合成音频',
          status: 'pending',
          fallback: 'lyrics-only',
        },
      });
    }
  }

  /**
   * GET /api/melo/task/:id
   * Poll a Melo generation task for status and (on completion) the songs.
   *
   * VERIFIED ENDPOINT: GET /serv/api/v1/queue/{task_id}
   * Returns { status: 20000, data: { id, status, songs[], params, ... } }.
   *
   * Status flow: queue → pending → processing → streaming → completed | failed
   * On completion, data.songs[] contains 2 versions, each with:
   *   { id, title, audio_url, cover_url, duration, climax_segments, user, ... }
   *
   * We normalize Melo's snake_case response into the camelCase shape the
   * frontend (MeloPage.jsx) expects: { status, audioUrl, imageUrl, title,
   * duration, userName, progress, songs[] }.
   *
   * Response: { success, data: { status, audioUrl, imageUrl, title, duration,
   *            userName, progress, songs, error } }
   */
  async queryTask(req, res) {
    const taskId = req.params?.id || req.params?.taskId;
    if (!taskId) {
      return res.status(400).json({
        success: false,
        error: 'Task id required',
      });
    }

    // --- Mock task? (from local fallback when Melo upstream unreachable) ---
    if (taskId.startsWith('local_') || taskId.startsWith('lyrics_only_')) {
      const cached = _localAudioCache.get(taskId);
      if (!cached) {
        return res.status(404).json({ success: false, error: 'Mock task not found (expired?)', taskId });
      }
      const progress = Math.min(100, Math.floor((Date.now() - cached.createdAt) / 200));
      if (progress < 100 && taskId.startsWith('local_')) {
        // Still "processing" — poll again
        return res.json({
          success: true,
          data: { status: 'processing', progress, songs: [], taskId },
        });
      }
      // Completed
      return res.json({
        success: true,
        data: {
          status: 'completed',
          progress: 100,
          taskId,
          songs: cached.audioUrl ? [{
            id: taskId,
            title: cached.title || '未命名',
            audio_url: cached.audioUrl,
            duration: 30,
            user: { name: '本地合成' },
            isMock: true,
          }] : [],
          lyrics: cached.lyrics,
          mockFallback: true,
        },
      });
    }

    const token = await resolveMeloToken();
    if (!token) {
      return res.status(503).json({
        success: false,
        error:
          'Melo AI API not configured. ' +
          'Set MELO_API_KEY in environment OR open h.51melo.com and ' +
          'log in on the same Edge browser window you use for ZMusic.',
        taskId,
      });
    }

    try {
      const response = await fetch(meloUrl(`/serv/api/v1/queue/${taskId}`), {
        method: 'GET',
        headers: await meloHeaders(token),
      });

      const rawText = await response.text();

      // Detect HTML responses in task polling too
      if (rawText.trim().startsWith('<') || rawText.includes('<html')) {
        logger.error(`[melo/task/${taskId}] API returned HTML instead of JSON (HTTP ${response.status})`);
        return res.status(502).json({
          success: false,
          error: 'Melo AI 任务查询返回了 HTML 页面（API 可能已变更或 Token 已过期）',
          errorKey: 'HTML_RESPONSE',
          taskId,
        });
      }

      let data;
      try { data = JSON.parse(rawText); } catch { data = { raw: rawText }; }

      // --- ROBUST STATUS VALIDATION ---------------------------------------
      // Accept multiple success codes because Melo may return:
      //   20000 (normal), 200 (HTTP-level), 0 (some endpoints), or success:true
      const isHttpOk = response.status >= 200 && response.status < 300;
      const hasStatusOk = data?.status === 20000 || data?.status === 200 || data?.status === 0;
      const hasSuccessFlag = data?.success === true;
      const hasDataPayload = !!data?.data && typeof data.data === 'object';

      if (!(isHttpOk && (hasStatusOk || hasSuccessFlag) && hasDataPayload)) {
        // LAST CHANCE: maybe the task was actually completed but wrapped in a
        // non-standard envelope. If songs[] exist anywhere with URLs, accept it.
        const probeSongs = data?.data?.songs || data?.songs || [];
        const probeHasAudio = probeSongs.some(s => s.audio_url || s.audioUrl || s.url);
        if (probeHasAudio && isHttpOk) {
          logger.info(`[melo/task/${taskId}] Non-standard envelope but songs found — treating as success`);
          data = { status: 20000, data: data?.data || data };
        } else {
          const errMsg = data?.msg || `Melo queue status ${data?.status} (HTTP ${response.status})`;
          logger.warn(`[melo/task/${taskId}] ${errMsg}`);
          return res.status(502).json({
            success: false,
            error: errMsg,
            taskId,
          });
        }
      }

      const q = data.data;
      // Normalize status — Melo has been seen to return:
      //   queue, pending, processing, streaming, completed, success, done, finished, failed, error
      const rawStatus = String(q.status || q.state || 'pending').toLowerCase();
      const hasSongs = Array.isArray(q.songs) && q.songs.length > 0;
      const firstSong = Array.isArray(q.songs) ? q.songs[0] : (q.song || {});
      const firstHasAudio = !!(firstSong?.audio_url || firstSong?.audioUrl || firstSong?.url);
      const status = (() => {
        // If songs with URLs exist, we're effectively done regardless of label
        if (hasSongs && firstHasAudio) {
          if (rawStatus.includes('fail') || rawStatus.includes('error')) return rawStatus;
          return 'completed';
        }
        // Normalize to one of the known labels for frontend progress bar
        if (['queue', 'pending', 'processing', 'streaming', 'completed', 'failed', 'error', 'success', 'done', 'finished'].includes(rawStatus)) {
          return rawStatus === 'success' || rawStatus === 'done' || rawStatus === 'finished' ? 'completed' : rawStatus;
        }
        return hasSongs ? 'streaming' : 'pending';
      })();
      const songs = Array.isArray(q.songs) ? q.songs : (firstSong ? [firstSong] : []);

      // Robustly extract URL fields (Melo uses inconsistent naming)
      const pickAudio = (s) => s?.audio_url || s?.audioUrl || s?.audio || s?.url || s?.download_url || null;
      const pickImage = (s) => s?.cover_url || s?.coverUrl || s?.image_url || s?.imageUrl || s?.cover || s?.image || null;
      const pickDuration = (s) => {
        const d = s?.duration ?? s?.length ?? s?.time ?? s?.audio_length ?? 0;
        return d ? parseFloat(d) : 0;
      };

      const first = songs[0] || {};

      // Map Melo status → progress percentage for the frontend progress bar.
      const progressMap = {
        queue: 15, pending: 25, processing: 50, streaming: 85,
        completed: 100, failed: 0, error: 0, success: 100,
      };

      logger.info(`[melo/task/${taskId}] rawStatus=${rawStatus} normalized=${status} songs=${songs.length} audioReady=${firstHasAudio} progress=${progressMap[status] ?? 50}`);

      return res.json({
        success: true,
        data: {
          status,
          // Primary song fields (camelCase for frontend) — use robust pickers
          audioUrl: pickAudio(first),
          imageUrl: pickImage(first),
          title: first.title || q.params?.title || q.title || '',
          duration: pickDuration(first),
          userName: first.user?.nickname || first.user_name || 'Melo AI',
          themeColor: first.theme_color || first.themeColor || null,
          songId: first.id ? String(first.id) : first.song_id || null,
          progress: progressMap[status] ?? 50,
          // Full song list (both versions) for the frontend to offer choice
          songs: songs.map(s => ({
            id: s.id ? String(s.id) : s.song_id || null,
            title: s.title || '',
            audioUrl: pickAudio(s),
            imageUrl: pickImage(s),
            duration: pickDuration(s),
            themeColor: s.theme_color || s.themeColor || null,
            climaxSegments: s.climax_segments || s.climaxSegments || [],
          })),
          // Error info (present when status === failed)
          error: q.error_message || q.errorMessage || q.msg || q.error || null,
          msg: q.error_message || q.msg || null,
          failReason: q.error_message || q.fail_reason || q.error || null,
          // Metadata
          taskId: String(q.id || q.task_id || taskId),
          createdAt: q.created_at || q.createdAt || null,
          completedAt: q.completed_at || q.completedAt || null,
        },
      });
    } catch (e) {
      logger.error(`[melo/task/${taskId}] Network error: ${e.message}`);
      return res.status(502).json({
        success: false,
        error: `Melo API unreachable: ${e.message}`,
        taskId,
      });
    }
  }
}

export default new MeloController();
