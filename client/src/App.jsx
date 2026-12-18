import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import * as api from './services/api.js';
import { PocSocketClient } from './services/pocSocket.js';
import LoginScreen from './components/LoginScreen.jsx';
import HeaderBar from './components/HeaderBar.jsx';
import ChannelSidebar from './components/ChannelSidebar.jsx';
import PttConsole from './components/PttConsole.jsx';
import MemberGrid from './components/MemberGrid.jsx';
import DailyArchivePanel from './components/DailyArchivePanel.jsx';

const SESSION_KEY = 'italkpoc_session_v2';
const DEFAULT_GROUP_ID = 6278; // 152.800

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ได้'));
    reader.readAsDataURL(file);
  });
}

async function compressImageToBase64(file, maxDim = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('ไม่สามารถประมวลผลรูปภาพได้'));
    };
    img.src = url;
  });
}

export default function App() {
  const [session, setSession] = useState(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.role === 'guest' && parsed?.callsign) return parsed;
      if (!parsed?.account || !parsed?.password) return null;
      return parsed;
    } catch {
      return null;
    }
  });
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [wsStatus, setWsStatus] = useState('disconnected');
  const [groups, setGroups] = useState([]);
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [members, setMembers] = useState([]);
  const [webClients, setWebClients] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);

  const [isTransmitting, setIsTransmitting] = useState(false);
  const [micRequested, setMicRequested] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState(null);
  const [callHistory, setCallHistory] = useState([]);
  const [micLevel, setMicLevel] = useState(0);
  const [volume, setVolume] = useState(1.0);
  const [gainBoost, setGainBoost] = useState(10.0);
  const [muted, setMuted] = useState(false);
  const [latchMode, setLatchMode] = useState(false);
  const [mobileTab, setMobileTab] = useState('ptt');
  const [rightPanel, setRightPanel] = useState('members'); // 'members' | 'archive'
  const [toast, setToast] = useState(null);

  // v3.0 GPS + Daily Archive & Media state
  const [gpsLocation, setGpsLocation] = useState(null);
  const [archiveDates, setArchiveDates] = useState([]);
  const [selectedArchiveDate, setSelectedArchiveDate] = useState('');
  const [dailyRecordings, setDailyRecordings] = useState([]);
  const [dailyMedia, setDailyMedia] = useState([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);

  const socketRef = useRef(null);
  const activeGroupIdRef = useRef(activeGroupId);
  const selectedArchiveDateRef = useRef(selectedArchiveDate);
  const gpsLocationRef = useRef(gpsLocation);

  useEffect(() => {
    activeGroupIdRef.current = activeGroupId;
  }, [activeGroupId]);

  useEffect(() => {
    selectedArchiveDateRef.current = selectedArchiveDate;
  }, [selectedArchiveDate]);

  useEffect(() => {
    gpsLocationRef.current = gpsLocation;
  }, [gpsLocation]);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadMembers = useCallback(
    async (sess, gid) => {
      if (!sess || !gid) return;
      setMembersLoading(true);
      try {
        const list = await api.fetchGroupMembers(sess, gid);
        setMembers(list);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        setMembersLoading(false);
      }
    },
    [showToast]
  );

  const loadDashboardData = useCallback(
    async (sess, preferredGid = null) => {
      try {
        const groupList = await api.fetchGroups(sess);
        setGroups(groupList);
        if (groupList.length > 0) {
          const candidateId = preferredGid || sess?.activeGroupId || activeGroupId || DEFAULT_GROUP_ID;
          const targetId =
            candidateId && groupList.some((g) => String(g.id) === String(candidateId))
              ? candidateId
              : groupList[0].id;
          setActiveGroupId(targetId);
          if (sess?.role === 'admin') {
            socketRef.current?.enterGroup(targetId);
          }
          await loadMembers(sess, targetId);
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    [activeGroupId, loadMembers, showToast]
  );

  // Initialize WebSocket when session is active
  useEffect(() => {
    if (!session) return;

    const client = new PocSocketClient({
      status: (st) => setWsStatus(st),
      loginAck: (info) => {
        showToast('เชื่อมต่อระบบสื่อสาร PTT สำเร็จ', 'success');
        const targetGid = session?.activeGroupId || DEFAULT_GROUP_ID || info?.gid;
        loadDashboardData(session, targetGid);
      },
      hubState: (st) => {
        if (Array.isArray(st.webClients)) {
          setWebClients(st.webClients);
        }
        if (Array.isArray(st.callHistory)) {
          setCallHistory(st.callHistory);
        }
        if (st.activeGroupId && String(st.activeGroupId) !== String(activeGroupIdRef.current)) {
          activeGroupIdRef.current = st.activeGroupId;
          setActiveGroupId(st.activeGroupId);
          loadMembers(session, st.activeGroupId);
        }
      },
      callHistory: (list) => {
        setCallHistory(Array.isArray(list) ? list : []);
      },
      channelChanged: (msg) => {
        if (msg?.groupId) {
          setActiveGroupId(msg.groupId);
          loadMembers(session, msg.groupId);
          showToast(`แม่ข่ายสลับไปยังช่อง ${msg.groupName || msg.groupId}`, 'info');
        }
      },
      mutedByAdmin: (isMuted) => {
        showToast(
          isMuted ? 'แม่ข่าย (Admin) ได้ปิดไมโครโฟนของคุณชั่วคราว' : 'แม่ข่าย (Admin) เปิดสิทธิ์ไมโครโฟนให้คุณแล้ว',
          isMuted ? 'warning' : 'success'
        );
      },
      kickedByAdmin: (reason) => {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
        setSession(null);
        setGroups([]);
        setMembers([]);
        setWebClients([]);
        setActiveGroupId(null);
        setLoginError(reason || 'แม่ข่ายเชิญคุณออกจากห้องสนทนา');
      },
      micGranted: () => {
        setMicRequested(false);
        setIsTransmitting(true);
      },
      micDenied: (reason) => {
        setMicRequested(false);
        setIsTransmitting(false);
        showToast(
          typeof reason === 'string' && reason
            ? reason
            : 'ช่องสนทนากำลังมีผู้พูดอยู่ (คิวไมค์ไม่ว่าง)',
          'warning'
        );
      },
      micReleased: () => {
        setMicRequested(false);
        setIsTransmitting(false);
      },
      memberSpeaking: (info) => {
        setActiveSpeaker(info);
      },
      memberStopped: () => {
        setActiveSpeaker(null);
      },
      micLevel: (lvl) => setMicLevel(lvl),
      sosAlarm: (alarm) => {
        showToast(`🚨 แจ้งเตือน SOS จาก ${alarm.uname || alarm.uid}`, 'error');
      },
      newRecording: (rec) => {
        if (!selectedArchiveDateRef.current || rec.date === selectedArchiveDateRef.current) {
          setDailyRecordings((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)]);
        }
      },
      newMedia: (med) => {
        showToast(`📷 ${med.uname} ส่ง${med.mediaType === 'video' ? 'วิดีโอสั้น' : 'รูปภาพ'}ใหม่เข้ามา`, 'info');
        if (!selectedArchiveDateRef.current || med.date === selectedArchiveDateRef.current) {
          setDailyMedia((prev) => [med, ...prev.filter((m) => m.id !== med.id)]);
        }
      },
      error: (msg) => {
        showToast(msg, 'error');
      },
    });

    socketRef.current = client;
    client.connect(session).catch((err) => showToast(err.message, 'error'));

    return () => {
      client.disconnect();
      socketRef.current = null;
    };
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update speaker volume & gain boost
  useEffect(() => {
    if (socketRef.current) {
      socketRef.current.setVolume(muted ? 0 : volume, gainBoost);
    }
  }, [volume, gainBoost, muted]);

  const handleLogin = async (account, password) => {
    setLoginLoading(true);
    setLoginError('');
    try {
      const sess = await api.login(account, password);
      localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
      setSession(sess);
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleGuestLogin = async (callsign, clientId) => {
    setLoginLoading(true);
    setLoginError('');
    try {
      const sess = await api.guestLogin(callsign, clientId);
      localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
      setSession(sess);
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    socketRef.current?.disconnect(true);
    await api.logout(session);
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    setSession(null);
    setGroups([]);
    setMembers([]);
    setWebClients([]);
    setActiveGroupId(null);
  };

  const isAdmin = session?.role === 'admin';

  const handleSelectGroup = async (group) => {
    if (!isAdmin) {
      showToast('เฉพาะแม่ข่าย (Admin OHM) เท่านั้นที่สามารถเปลี่ยนช่องสนทนาหลักได้', 'warning');
      return;
    }
    setActiveGroupId(group.id);
    socketRef.current?.enterGroup(group.id, group.name);
    setMobileTab('ptt');
    await loadMembers(session, group.id);
  };

  const handlePrivateCall = (member) => {
    if (!isAdmin) return;
    socketRef.current?.startPrivateCall(member.uid);
    showToast(`กำลังเรียกส่วนตัวไปยัง ${member.uname || member.uid}`, 'info');
  };

  const handleTempGroupCall = (uids) => {
    if (!isAdmin) return;
    socketRef.current?.startTempGroupCall(uids);
    showToast(`กำลังสร้างการเรียกกลุ่มชั่วคราว (${uids.length} เครื่อง)`, 'info');
  };

  const handleMuteGuest = (clientId, muteFlag) => {
    if (!isAdmin) return;
    socketRef.current?.adminMuteGuest(clientId, muteFlag);
  };

  const handleKickGuest = (clientId) => {
    if (!isAdmin) return;
    socketRef.current?.adminKickGuest(clientId);
  };

  const loadArchiveData = useCallback(
    async (targetDate = null) => {
      setArchiveLoading(true);
      try {
        const datesRes = await api.fetchAvailableDates();
        const datesList = Array.isArray(datesRes?.dates) ? datesRes.dates : [];
        setArchiveDates(datesList);
        const chosenDate = targetDate || selectedArchiveDateRef.current || datesRes?.today || datesList[0] || '';
        setSelectedArchiveDate(chosenDate);

        const [recs, med] = await Promise.all([
          api.fetchDailyRecordings(chosenDate),
          api.fetchDailyMedia(chosenDate),
        ]);
        setDailyRecordings(recs);
        setDailyMedia(med);
      } catch (err) {
        console.warn('loadArchiveData error:', err.message);
      } finally {
        setArchiveLoading(false);
      }
    },
    []
  );

  // GPS tracking (Android Bridge + Browser Geolocation fallback)
  useEffect(() => {
    if (!session) return;
    let watchId = null;

    const updateLoc = (lat, lng, accuracy = 0) => {
      if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return;
      const loc = {
        lat: Number(lat),
        lng: Number(lng),
        accuracy: Number(accuracy || 0),
        timestamp: new Date().toISOString(),
      };
      setGpsLocation(loc);
      socketRef.current?.sendLocation(loc);
    };

    // 1. Try Android Native Bridge first if running inside APK
    if (window.AndroidBridge && typeof window.AndroidBridge.getLastLocation === 'function') {
      try {
        const raw = window.AndroidBridge.getLastLocation();
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number') {
            updateLoc(parsed.lat, parsed.lng, parsed.accuracy);
          }
        }
      } catch {
        // ignore
      }
    }

    // 2. Standard Geolocation watch
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          updateLoc(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        },
        () => {
          // GPS denied or unavailable -> graceful fallback
        },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 }
      );
    }

    loadArchiveData();

    return () => {
      if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [session, loadArchiveData]);

  const handlePressPtt = useCallback(() => {
    if (!socketRef.current) return;
    if (gpsLocationRef.current) {
      socketRef.current.sendLocation(gpsLocationRef.current);
    }
    setMicRequested(true);
    socketRef.current.requestMic();
  }, []);

  const handleReleasePtt = useCallback(() => {
    if (!socketRef.current) return;
    setMicRequested(false);
    setIsTransmitting(false);
    socketRef.current.releaseMic();
  }, []);

  // Expose Hardware PTT hooks for Android APK (Volume Down key)
  useEffect(() => {
    window.__pocHardwarePttDown = () => {
      handlePressPtt();
    };
    window.__pocHardwarePttUp = () => {
      handleReleasePtt();
    };
    return () => {
      delete window.__pocHardwarePttDown;
      delete window.__pocHardwarePttUp;
    };
  }, [handlePressPtt, handleReleasePtt]);

  const handleSendMediaFile = async (file, captureSource = 'camera') => {
    if (!file || !session) return;
    const isVideo = file.type.startsWith('video/');
    if (isVideo && file.size > 12 * 1024 * 1024) {
      showToast('ไฟล์วิดีโอใหญ่เกิน 12 MB กรุณาถ่ายคลิปสั้นไม่เกิน 15 วินาที', 'warning');
      return;
    }

    setMediaUploading(true);
    try {
      const base64Data = isVideo ? await readFileAsBase64(file) : await compressImageToBase64(file);
      const saved = await api.uploadMediaDispatch({
        base64Data,
        mimeType: isVideo ? file.type || 'video/mp4' : 'image/jpeg',
        mediaType: isVideo ? 'video' : 'photo',
        captureSource,
        caption: '',
        uid: session.clientId || session.account || '',
        uname: session.callsign || session.setting?.name || 'ลูกข่าย',
        role: session.role || 'guest',
        groupId: activeGroupId || DEFAULT_GROUP_ID,
        location: gpsLocationRef.current || null,
      });
      setDailyMedia((prev) => [saved, ...prev.filter((m) => m.id !== saved.id)]);
      showToast('ส่งรูปภาพ/วิดีโอสั้นเข้าห้องวิทยุสำเร็จ', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setMediaUploading(false);
    }
  };

  if (!session) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onGuestLogin={handleGuestLogin}
        loading={loginLoading}
        error={loginError}
      />
    );
  }

  const activeGroup = groups.find((g) => String(g.id) === String(activeGroupId)) || null;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#050b14] text-slate-100">
      <HeaderBar
        session={session}
        wsStatus={wsStatus}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        onRefresh={() => {
          loadDashboardData(session, activeGroupId);
          loadArchiveData(selectedArchiveDate);
        }}
        onLogout={handleLogout}
        mobileTab={mobileTab}
        onChangeMobileTab={setMobileTab}
        rightPanel={rightPanel}
        onChangeRightPanel={setRightPanel}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm animate-fade-in">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-2xl backdrop-blur-md ${
              toast.type === 'error'
                ? 'border-rose-500/60 bg-rose-950/90 text-rose-100'
                : toast.type === 'warning'
                ? 'border-amber-500/60 bg-amber-950/90 text-amber-100'
                : toast.type === 'success'
                ? 'border-emerald-500/60 bg-emerald-950/90 text-emerald-100'
                : 'border-cyan-500/60 bg-slate-900/95 text-cyan-100'
            }`}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{toast.message}</span>
            <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[280px_340px_1fr]">
        {/* Channels Sidebar */}
        <div className={`min-h-0 ${mobileTab === 'channels' ? 'block' : 'hidden'} lg:block`}>
          <ChannelSidebar
            groups={groups}
            activeGroupId={activeGroupId}
            onSelectGroup={handleSelectGroup}
            isAdmin={isAdmin}
          />
        </div>

        {/* Center PTT Console */}
        <div className={`min-h-0 ${mobileTab === 'ptt' ? 'block' : 'hidden'} lg:block`}>
          <PttConsole
            activeGroup={activeGroup}
            wsStatus={wsStatus}
            isTransmitting={isTransmitting}
            micRequested={micRequested}
            activeSpeaker={activeSpeaker}
            callHistory={callHistory}
            micLevel={micLevel}
            volume={muted ? 0 : volume}
            onVolumeChange={(v) => {
              setMuted(false);
              setVolume(v);
            }}
            gainBoost={gainBoost}
            onGainBoostChange={(b) => {
              setMuted(false);
              setGainBoost(b);
            }}
            onPressPtt={handlePressPtt}
            onReleasePtt={handleReleasePtt}
            latchMode={latchMode}
            onToggleLatch={() => setLatchMode((l) => !l)}
            gpsLocation={gpsLocation}
            onSendMediaFile={handleSendMediaFile}
            mediaUploading={mediaUploading}
          />
        </div>

        {/* Right Panel: Members Grid OR Daily Archive Panel */}
        <div
          className={`min-h-0 ${
            mobileTab === 'members' || mobileTab === 'archive' ? 'block' : 'hidden'
          } lg:block`}
        >
          {mobileTab === 'archive' || (mobileTab !== 'members' && rightPanel === 'archive') ? (
            <DailyArchivePanel
              dates={archiveDates}
              selectedDate={selectedArchiveDate}
              onSelectDate={(d) => loadArchiveData(d)}
              recordings={dailyRecordings}
              mediaList={dailyMedia}
              loading={archiveLoading}
              onRefresh={() => loadArchiveData(selectedArchiveDate)}
            />
          ) : (
            <MemberGrid
              members={members}
              webClients={webClients}
              groups={groups}
              activeGroupId={activeGroupId}
              loading={membersLoading}
              currentUid={session?.setting?.masterUid || session?.setting?.uid || session?.acc}
              currentClientId={session?.clientId}
              isAdmin={isAdmin}
              activeSpeaker={activeSpeaker}
              onPrivateCall={handlePrivateCall}
              onTempGroupCall={handleTempGroupCall}
              onMuteGuest={handleMuteGuest}
              onKickGuest={handleKickGuest}
            />
          )}
        </div>
      </main>
    </div>
  );
}
