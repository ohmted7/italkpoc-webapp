import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_ROOT = process.env.ITALKPOC_DATA_DIR || path.resolve(process.cwd(), 'data');
export const RECORDINGS_DIR = path.join(DATA_ROOT, 'recordings');
export const MEDIA_DIR = path.join(DATA_ROOT, 'media');
export const APK_DIR = path.join(DATA_ROOT, 'apk');
export const GDRIVE_SYNC_LOG = path.join(DATA_ROOT, 'gdrive-sync-status.json');

// Optional local Google Drive Desktop mirror (when running on PC with G:\My Drive)
const LOCAL_GDRIVE_CANDIDATES = [
  process.env.ITALKPOC_GDRIVE_MIRROR_DIR || '',
  'G:\\My Drive\\ที่ทำงาน สภ.นาเฉลียง\\ส่วนตัวโอม\\Anti google\\วิทยุสื่อสาร_iTalkPOC_Archive',
].filter(Boolean);

function ensureDir(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch {
    // ignore
  }
}

ensureDir(RECORDINGS_DIR);
ensureDir(MEDIA_DIR);
ensureDir(APK_DIR);

export function getBangkokDateStr(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function getBangkokTimeSlug(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  const ss = parts.find((p) => p.type === 'second')?.value || '00';
  return `${hh}${mm}${ss}`;
}

/**
 * Create a standard 44-byte RIFF WAV header + PCM payload (8000 Hz, 16-bit, Mono)
 */
export function buildWavBuffer(pcmBuffer, sampleRate = 8000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  header.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function readJsonIndex(indexPath) {
  try {
    if (fs.existsSync(indexPath)) {
      const raw = fs.readFileSync(indexPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeJsonIndex(indexPath, items) {
  try {
    fs.writeFileSync(indexPath, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    console.warn('[v3Storage] Failed to write index:', err.message);
  }
}

/**
 * Mirror file to local Google Drive Desktop folder (if mounted on PC)
 * or upload to Google Drive REST API (if GOOGLE_OAUTH_TOKEN_JSON is set)
 */
const driveFolderCache = new Map();
let cachedAccessToken = null;
let cachedTokenExpiryMs = 0;

async function getGoogleDriveAccessToken() {
  if (cachedAccessToken && Date.now() < cachedTokenExpiryMs) {
    return cachedAccessToken;
  }
  const rawToken = process.env.GOOGLE_OAUTH_TOKEN_JSON || '';
  if (!rawToken) return null;
  try {
    const tok = JSON.parse(rawToken);
    if (!tok.refresh_token || !tok.client_id || !tok.client_secret) return null;
    const res = await fetch(tok.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: tok.client_id,
        client_secret: tok.client_secret,
        refresh_token: tok.refresh_token,
        grant_type: 'refresh_token',
      }),
    });
    const data = await res.json();
    if (data.access_token) {
      cachedAccessToken = data.access_token;
      const ttlMs = Math.max(60, Number(data.expires_in || 3600) - 300) * 1000;
      cachedTokenExpiryMs = Date.now() + ttlMs;
      return cachedAccessToken;
    }
    return null;
  } catch {
    return null;
  }
}

async function getOrCreateDriveFolder(accessToken, parentId, folderName) {
  const key = `${parentId}:${folderName}`;
  if (driveFolderCache.has(key)) return driveFolderCache.get(key);

  const q = `name = '${folderName.replace(/'/g, "\\'")}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)`;
  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const searchJson = await searchRes.json();
  if (searchJson.files && searchJson.files.length > 0) {
    const id = searchJson.files[0].id;
    driveFolderCache.set(key, id);
    return id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });
  const createJson = await createRes.json();
  if (createJson.id) {
    driveFolderCache.set(key, createJson.id);
    return createJson.id;
  }
  return null;
}

export async function backupFileToGoogleDrive({ dateStr, category, filename, fileBuffer, mimeType = 'application/octet-stream' }) {
  let syncedVia = null;
  let webViewLink = null;

  // 1. Check local Google Drive Desktop mount first (Windows only)
  if (process.platform === 'win32') {
    for (const baseCandidate of LOCAL_GDRIVE_CANDIDATES) {
      try {
        const parentDrive = path.dirname(baseCandidate);
        if (fs.existsSync(parentDrive)) {
          const targetDir = path.join(baseCandidate, dateStr, category);
          fs.mkdirSync(targetDir, { recursive: true });
          fs.writeFileSync(path.join(targetDir, filename), fileBuffer);
          syncedVia = 'google_drive_desktop';
          break;
        }
      } catch {
        // ignore
      }
    }
  }

  // 2. Check Google Drive API (OAuth2)
  const accessToken = await getGoogleDriveAccessToken();
  if (accessToken) {
    try {
      const rootParentId = process.env.GDRIVE_PARENT_FOLDER_ID || '1PGIhyIn4hVfJ5P8riKRwnv4aScg_ZbGr';
      const mainFolderId = await getOrCreateDriveFolder(accessToken, rootParentId, 'วิทยุสื่อสาร_iTalkPOC');
      const dateFolderId = await getOrCreateDriveFolder(accessToken, mainFolderId, dateStr);
      const catFolderId = await getOrCreateDriveFolder(accessToken, dateFolderId, category);

      if (catFolderId) {
        const boundary = `-------italkpoc_${crypto.randomBytes(8).toString('hex')}`;
        const metadata = JSON.stringify({ name: filename, parents: [catFolderId] });
        const multipartBody = Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
            'utf8'
          ),
          fileBuffer,
          Buffer.from(`\r\n--${boundary}--`, 'utf8'),
        ]);

        const upRes = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: multipartBody,
          }
        );
        const upJson = await upRes.json();
        if (upJson.id) {
          syncedVia = 'google_drive_api';
          webViewLink = upJson.webViewLink || `https://drive.google.com/file/d/${upJson.id}/view`;
        }
      }
    } catch (err) {
      console.warn('[v3Storage] Google Drive API upload failed:', err.message);
    }
  }

  return { synced: Boolean(syncedVia), syncedVia, webViewLink };
}

/**
 * Save a decoded PCM voice transmission as a daily .wav file
 */
export async function saveVoiceRecording({
  pcmChunks,
  uid = '',
  uname = '',
  source = 'radio',
  groupId = 6278,
  location = null,
  startedAt = new Date(),
}) {
  if (!pcmChunks || pcmChunks.length === 0) return null;
  const totalPcm = Buffer.concat(pcmChunks);
  // Ignore super short noise clicks (< 0.25 sec = 4000 bytes @ 8kHz Int16)
  if (totalPcm.length < 3200) return null;

  const durationSec = Number((totalPcm.length / 16000).toFixed(1));
  const dateStr = getBangkokDateStr(startedAt);
  const timeSlug = getBangkokTimeSlug(startedAt);
  const safeName = String(uname || uid || 'unknown')
    .replace(/[^a-zA-Z0-9ก-๙_-]/g, '_')
    .slice(0, 24);
  const id = `rec_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const filename = `${timeSlug}_${source}_${safeName}_${id.slice(-4)}.wav`;

  const dayDir = path.join(RECORDINGS_DIR, dateStr);
  ensureDir(dayDir);

  const wavBuffer = buildWavBuffer(totalPcm, 8000, 1, 16);
  const filePath = path.join(dayDir, filename);
  fs.writeFileSync(filePath, wavBuffer);

  const gdriveRes = await backupFileToGoogleDrive({
    dateStr,
    category: 'เสียงสนทนา',
    filename,
    fileBuffer: wavBuffer,
    mimeType: 'audio/wav',
  });

  const recordItem = {
    id,
    date: dateStr,
    filename,
    url: `/api/v3/recordings/file/${dateStr}/${encodeURIComponent(filename)}`,
    uid: String(uid || ''),
    uname: String(uname || uid || 'ไม่ทราบชื่อ'),
    source, // 'radio' | 'web' | 'admin'
    groupId: Number(groupId || 6278),
    durationSec,
    sizeBytes: wavBuffer.length,
    location: location && typeof location.lat === 'number' ? location : null,
    gdriveSynced: gdriveRes.synced,
    gdriveUrl: gdriveRes.webViewLink || null,
    timestamp: startedAt.toISOString(),
  };

  const indexPath = path.join(dayDir, 'index.json');
  const existing = readJsonIndex(indexPath);
  const updated = [recordItem, ...existing].slice(0, 500);
  writeJsonIndex(indexPath, updated);

  return recordItem;
}

/**
 * Save a dispatched photo or short video clip
 */
export async function saveMediaDispatch({
  base64Data,
  mimeType = 'image/jpeg',
  mediaType = 'photo', // 'photo' | 'video'
  captureSource = 'camera', // 'camera' | 'gallery'
  caption = '',
  uid = '',
  uname = '',
  role = 'guest',
  groupId = 6278,
  location = null,
}) {
  if (!base64Data) throw new Error('ไม่พบข้อมูลไฟล์รูปภาพหรือวิดีโอ');

  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const fileBuffer = Buffer.from(cleanBase64, 'base64');

  // Enforce 12MB max limit for fast 4G/5G transfer
  if (fileBuffer.length > 12 * 1024 * 1024) {
    throw new Error('ขนาดไฟล์เกิน 12 MB กรุณาถ่ายคลิปสั้นลง (ไม่เกิน 15 วินาที)');
  }

  const now = new Date();
  const dateStr = getBangkokDateStr(now);
  const timeSlug = getBangkokTimeSlug(now);
  const ext =
    mimeType.includes('mp4')
      ? 'mp4'
      : mimeType.includes('webm')
      ? 'webm'
      : mimeType.includes('png')
      ? 'png'
      : 'jpg';

  const id = `med_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const safeName = String(uname || uid || 'user')
    .replace(/[^a-zA-Z0-9ก-๙_-]/g, '_')
    .slice(0, 20);
  const filename = `${timeSlug}_${mediaType}_${captureSource}_${safeName}_${id.slice(-4)}.${ext}`;

  const dayDir = path.join(MEDIA_DIR, dateStr);
  ensureDir(dayDir);

  const filePath = path.join(dayDir, filename);
  fs.writeFileSync(filePath, fileBuffer);

  const gdriveRes = await backupFileToGoogleDrive({
    dateStr,
    category: 'รูปภาพและวิดีโอ',
    filename,
    fileBuffer,
    mimeType,
  });

  const mediaItem = {
    id,
    date: dateStr,
    filename,
    url: `/api/v3/media/file/${dateStr}/${encodeURIComponent(filename)}`,
    mediaType, // 'photo' | 'video'
    captureSource, // 'camera' | 'gallery'
    mimeType,
    caption: String(caption || '').trim().slice(0, 200),
    uid: String(uid || ''),
    uname: String(uname || uid || 'ไม่ทราบชื่อ'),
    role,
    groupId: Number(groupId || 6278),
    sizeBytes: fileBuffer.length,
    location: location && typeof location.lat === 'number' ? location : null,
    gdriveSynced: gdriveRes.synced,
    gdriveUrl: gdriveRes.webViewLink || null,
    timestamp: now.toISOString(),
  };

  const indexPath = path.join(dayDir, 'index.json');
  const existing = readJsonIndex(indexPath);
  const updated = [mediaItem, ...existing].slice(0, 300);
  writeJsonIndex(indexPath, updated);

  return mediaItem;
}

export function listAvailableDates() {
  const set = new Set([getBangkokDateStr()]);
  for (const base of [RECORDINGS_DIR, MEDIA_DIR]) {
    try {
      if (fs.existsSync(base)) {
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name)) {
            set.add(entry.name);
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return Array.from(set).sort().reverse();
}

export function listRecordingsByDate(dateStr = getBangkokDateStr()) {
  const safeDate = String(dateStr || '').replace(/[^0-9-]/g, '');
  const indexPath = path.join(RECORDINGS_DIR, safeDate, 'index.json');
  return readJsonIndex(indexPath);
}

export function listMediaByDate(dateStr = getBangkokDateStr()) {
  const safeDate = String(dateStr || '').replace(/[^0-9-]/g, '');
  const indexPath = path.join(MEDIA_DIR, safeDate, 'index.json');
  return readJsonIndex(indexPath);
}

/**
 * Sync any unsynced local recordings/media in Railway Volume up to Google Drive.
 */
let syncInProgress = false;
export async function syncUnsyncedToGoogleDrive(maxItems = 500) {
  if (syncInProgress) return { skipped: true };
  const token = await getGoogleDriveAccessToken();
  if (!token) return { ok: false, reason: 'No Google Drive token configured' };

  syncInProgress = true;
  let uploadedCount = 0;
  let failedCount = 0;

  try {
    const targets = [
      { rootDir: RECORDINGS_DIR, category: 'เสียงสนทนา', defaultMime: 'audio/wav' },
      { rootDir: MEDIA_DIR, category: 'รูปภาพและวิดีโอ', defaultMime: 'image/jpeg' },
    ];

    for (const { rootDir, category, defaultMime } of targets) {
      if (!fs.existsSync(rootDir)) continue;
      for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
        const dateStr = entry.name;
        const dayDir = path.join(rootDir, dateStr);
        const indexPath = path.join(dayDir, 'index.json');
        const items = readJsonIndex(indexPath);
        let changed = false;

        const pending = items.filter((item) => !(item.gdriveSynced && item.gdriveUrl) && fs.existsSync(path.join(dayDir, item.filename))).slice(0, maxItems - uploadedCount);

        const BATCH_SIZE = 6;
        for (let i = 0; i < pending.length; i += BATCH_SIZE) {
          const batch = pending.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (item) => {
              const filePath = path.join(dayDir, item.filename);
              try {
                const fileBuffer = fs.readFileSync(filePath);
                const gdriveRes = await backupFileToGoogleDrive({
                  dateStr,
                  category,
                  filename: item.filename,
                  fileBuffer,
                  mimeType: item.mimeType || defaultMime,
                });
                if (gdriveRes.synced) {
                  item.gdriveSynced = true;
                  item.gdriveUrl = gdriveRes.webViewLink || item.gdriveUrl;
                  changed = true;
                  uploadedCount += 1;
                } else {
                  failedCount += 1;
                }
              } catch {
                failedCount += 1;
              }
            })
          );
          if (changed) {
            writeJsonIndex(indexPath, items);
            changed = false;
          }
        }
      }
    }
    return { ok: true, uploadedCount, failedCount };
  } finally {
    syncInProgress = false;
  }
}

/**
 * Daily Auto-Cleanup: syncs unsynced files first, then removes daily folders older than retentionDays.
 */
export async function cleanupOldDailyFolders(retentionDays = 1) {
  await syncUnsyncedToGoogleDrive(500).catch(() => {});
  const todayStr = getBangkokDateStr();
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const removed = [];

  for (const [label, rootDir] of [
    ['recordings', RECORDINGS_DIR],
    ['media', MEDIA_DIR],
  ]) {
    try {
      if (!fs.existsSync(rootDir)) continue;
      for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
        if (entry.name === todayStr) continue; // Never delete today's active folder during auto-cleanup
        const folderDateMs = new Date(`${entry.name}T00:00:00+07:00`).getTime();
        if (folderDateMs < cutoffMs) {
          const target = path.join(rootDir, entry.name);
          fs.rmSync(target, { recursive: true, force: true });
          removed.push(`${label}/${entry.name}`);
        }
      }
    } catch (err) {
      console.warn(`[v3Storage] Cleanup error in ${label}:`, err.message);
    }
  }

  return removed;
}
