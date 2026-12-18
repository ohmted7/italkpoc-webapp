import { buildApiUrl } from './runtimeConfig.js';

async function requestApi(path, { method = 'POST', body = {}, session = null, extraHeaders = {} } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    clientId: 'poc-web',
    ...extraHeaders,
  };

  if (session?.acc) headers.acc = session.acc;
  if (session?.pwd) headers.pwd = session.pwd;

  const options = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    options.body = JSON.stringify(body);
  }

  const res = await fetch(buildApiUrl(path), options);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (HTTP ${res.status})`);
  }
}

export async function fetchHubStatus() {
  return requestApi('hub/status', { method: 'GET' });
}

export async function guestLogin(callsign, existingClientId = null) {
  const data = await requestApi('hub/guest-login', {
    method: 'POST',
    body: { callsign, clientId: existingClientId },
  });

  if (data.status !== 100) {
    throw new Error(data.msg || 'ไม่สามารถเข้าร่วมห้องวิทยุได้ในขณะนี้');
  }

  return {
    role: 'guest',
    callsign: data.callsign,
    clientId: data.clientId,
    activeGroupId: data.activeGroupId,
    setting: data.setting || {},
  };
}

export async function login(account, plainPassword) {
  const data = await requestApi('Applet/pttlogin', {
    method: 'POST',
    body: { name: account, pass: plainPassword },
    extraHeaders: { acc: account },
  });

  if (data.status !== 100) {
    throw new Error(data.msg || 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบบัญชีและรหัสผ่าน');
  }

  const setting = data.setting || {};
  return {
    role: 'admin',
    callsign: setting.name || 'OHM',
    clientId: `admin_${setting.uid || account}`,
    account,
    password: plainPassword,
    acc: data.acc || account,
    pwd: data.pwd,
    setting: {
      ...setting,
      masterUid: setting.uid,
    },
  };
}

export async function fetchGroups(session) {
  const uid = session?.setting?.masterUid || session?.setting?.uid || session?.acc || '';
  const data = await requestApi(`Group/userGroupList?uid=${encodeURIComponent(uid)}`, {
    method: 'GET',
    session,
  });

  if (data.status !== 100) {
    throw new Error(data.msg || 'ไม่สามารถดึงรายชื่อช่องสนทนาได้');
  }

  const rawGroups = Array.isArray(data.data)
    ? data.data
    : Array.isArray(data.data?.groups)
    ? data.data.groups
    : [];

  return rawGroups.map((g) => ({
    ...g,
    id: g.id ?? g.gid,
    name: g.name ?? g.gname ?? `CH ${g.id ?? g.gid}`,
    online_count: Number(g.onlineNum ?? g.online_count ?? g.online ?? 0),
    total_count: Number(g.total ?? g.total_count ?? 0),
  }));
}

export async function fetchGroupMembers(session, groupId) {
  const data = await requestApi(`Group/groupMemberList?gid=${encodeURIComponent(groupId)}`, {
    method: 'GET',
    session,
  });

  if (data.status !== 100) {
    throw new Error(data.msg || 'ไม่สามารถดึงรายชื่อสมาชิกในช่องได้');
  }

  const rawMembers = Array.isArray(data.data)
    ? data.data
    : Array.isArray(data.data?.members)
    ? data.data.members
    : [];

  return rawMembers.map((m) => ({
    ...m,
    uid: m.uid ?? m.id ?? m.acc,
    uname: m.name ?? m.uname ?? m.acc ?? String(m.uid ?? m.id),
    online: Number(m.online ?? m.status ?? 0),
    curgid: m.curgid ? String(m.curgid) : '',
    ingroup: Number(m.ingroup ?? 0),
  }));
}

export async function logout(session) {
  try {
    await requestApi('Applet/appLogOut', { method: 'POST', body: {}, session });
  } catch {
    // Ignore logout network errors
  }
}

export async function fetchAvailableDates() {
  return requestApi('v3/dates', { method: 'GET' });
}

export async function fetchDailyRecordings(dateStr) {
  const qs = dateStr ? `?date=${encodeURIComponent(dateStr)}` : '';
  const data = await requestApi(`v3/recordings${qs}`, { method: 'GET' });
  return Array.isArray(data.recordings) ? data.recordings : [];
}

export async function fetchDailyMedia(dateStr) {
  const qs = dateStr ? `?date=${encodeURIComponent(dateStr)}` : '';
  const data = await requestApi(`v3/media${qs}`, { method: 'GET' });
  return Array.isArray(data.media) ? data.media : [];
}

export async function uploadMediaDispatch(payload) {
  const data = await requestApi('v3/media', {
    method: 'POST',
    body: payload,
  });
  if (data.status !== 100) {
    throw new Error(data.msg || 'อัปโหลดรูปภาพ/วิดีโอไม่สำเร็จ');
  }
  return data.media;
}

