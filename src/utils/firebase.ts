import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
  limit,
  arrayUnion,
  arrayRemove
} from 'firebase/firestore';
import { Employee, Attendance, LeaveRequest, Logbook, OfficeSettings } from '../types';
import { isNonPpnpn, NON_PPNPN_IDS, isEmployeeDeleted, markEmployeeAsDeleted, unmarkEmployeeAsDeleted } from './storage';
import rawFirebaseConfig from '../../firebase-applet-config.json';

// Resolves Firebase config: prioritizes VITE_FIREBASE_* environment variables (for Vercel/production),
// fallback to firebase-applet-config.json
export const getActiveFirebaseConfig = () => {
  const env = (import.meta as any).env;
  if (env && env.VITE_FIREBASE_PROJECT_ID) {
    return {
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID || (rawFirebaseConfig as any).appId || '',
      apiKey: env.VITE_FIREBASE_API_KEY || (rawFirebaseConfig as any).apiKey || '',
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
      firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || (rawFirebaseConfig as any).firestoreDatabaseId || '(default)',
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || `${env.VITE_FIREBASE_PROJECT_ID}.firebasestorage.app`,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || (rawFirebaseConfig as any).messagingSenderId || ''
    };
  }
  return rawFirebaseConfig;
};

export const activeFirebaseConfig = getActiveFirebaseConfig();

// Initialize Firebase App
export const app = !getApps().length ? initializeApp(activeFirebaseConfig) : getApp();

// Initialize Firestore with persistent IndexedDB multi-tab cache for rock-solid stability
export const db = (() => {
  const databaseId = (activeFirebaseConfig as any).firestoreDatabaseId || '(default)';
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        experimentalAutoDetectLongPolling: true
      },
      databaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true
        },
        databaseId
      );
    } catch {
      return getFirestore(app, databaseId);
    }
  }
})();

export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

// Mappers to ensure data consistency
export const mapEmployeeToDb = (emp: Employee) => ({
  id: emp.id,
  name: emp.name || '',
  email: emp.email || `${emp.id}@ppnpn.com`,
  role: emp.role || 'pramubakti',
  password: emp.password || '123',
  position: emp.position || '',
  photo_url: emp.photoUrl || null,
  join_date: emp.joinDate || new Date().toISOString().split('T')[0],
  cuti_quota: typeof emp.cutiQuota === 'number' && !isNaN(emp.cutiQuota) ? emp.cutiQuota : 12,
  shift: emp.role === 'security' ? 'Fleksibel' : (emp.shift || null),
  status: emp.status || 'aktif',
  updated_at: emp.updatedAt || new Date().toISOString()
});

export const mapEmployeeFromDb = (row: any): Employee => {
  let mappedRole = row.role;
  if (!mappedRole || mappedRole === 'karyawan') {
    const pos = (row.position || '').toLowerCase();
    if (pos.includes('satpam') || pos.includes('security') || pos.includes('keamanan')) {
      mappedRole = 'security';
    } else if (pos.includes('sopir') || pos.includes('pengemudi') || pos.includes('driver')) {
      mappedRole = 'sopir';
    } else if (pos.includes('admin')) {
      mappedRole = 'admin';
    } else {
      mappedRole = 'pramubakti';
    }
  }
  return {
    id: row.id || row.username || '',
    name: row.name || 'Pegawai',
    email: row.email || `${row.id || 'user'}@ppnpn.com`,
    role: (mappedRole as any) || 'pramubakti',
    password: !row.password || row.password === 'password123' ? '123' : String(row.password),
    position: row.position || (mappedRole === 'security' ? 'Security' : mappedRole === 'sopir' ? 'Pengemudi / Sopir' : 'Pramubakti'),
    photoUrl: row.photo_url || row.photoUrl || undefined,
    joinDate: row.join_date || row.joinDate || new Date().toISOString().split('T')[0],
    cutiQuota: typeof row.cuti_quota === 'number' ? row.cuti_quota : (typeof row.cutiQuota === 'number' ? row.cutiQuota : 12),
    shift: mappedRole === 'security' ? 'Fleksibel' : (row.shift || undefined),
    status: row.status || 'aktif',
    updatedAt: row.updated_at || row.updatedAt || undefined
  };
};

export const normalizeEmployeeId = (id?: string | null): string =>
  (id || '').trim().toLowerCase();

export const buildAttendanceDocId = (employeeId: string, date: string): string =>
  `att_${normalizeEmployeeId(employeeId)}_${(date || '').trim()}`;

export const mapAttendanceToDb = (att: Attendance) => {
  const cleanEmpId = normalizeEmployeeId(att.employeeId);
  const cleanDate = (att.date || '').trim();
  const cleanId = att.id ? att.id.trim() : buildAttendanceDocId(cleanEmpId, cleanDate);
  const payload: Record<string, any> = {
    id: cleanId,
    employee_id: cleanEmpId,
    employee_name: (att.employeeName || '').trim(),
    date: cleanDate,
    check_in: att.checkIn ?? null,
    check_out: att.checkOut ?? null,
    check_in_status: att.checkInStatus ?? null,
    check_out_status: att.checkOutStatus ?? null,
    updated_at: att.updatedAt || new Date().toISOString()
  };
  const inPhoto = compactCloudPhoto(att.checkInPhoto);
  if (inPhoto) payload.check_in_photo = inPhoto;
  const outPhoto = compactCloudPhoto(att.checkOutPhoto);
  if (outPhoto) payload.check_out_photo = outPhoto;
  if (att.checkInLocation) {
    payload.check_in_location = typeof att.checkInLocation === 'string' ? att.checkInLocation : JSON.stringify(att.checkInLocation);
  }
  if (att.checkOutLocation) {
    payload.check_out_location = typeof att.checkOutLocation === 'string' ? att.checkOutLocation : JSON.stringify(att.checkOutLocation);
  }
  const inAddr = compactAddress(att.checkInAddress);
  if (inAddr) payload.check_in_address = inAddr;
  const outAddr = compactAddress(att.checkOutAddress);
  if (outAddr) payload.check_out_address = outAddr;
  if (att.logbookNotes) payload.logbook_notes = att.logbookNotes.slice(0, 500);
  if (att.shift) payload.shift = att.shift;
  return payload;
};

export const mapAttendanceFromDb = (row: any): Attendance => {
  const parseJson = (val: any) => {
    if (!val) return null;
    if (typeof val === 'object') return val;
    try { return JSON.parse(val); } catch (e) { return null; }
  };
  return {
    id: row.id,
    employeeId: normalizeEmployeeId(row.employee_id),
    employeeName: (row.employee_name || '').trim(),
    date: row.date,
    checkIn: row.check_in ?? null,
    checkOut: row.check_out ?? null,
    checkInPhoto: row.check_in_photo ?? null,
    checkOutPhoto: row.check_out_photo ?? null,
    checkInLocation: parseJson(row.check_in_location),
    checkOutLocation: parseJson(row.check_out_location),
    checkInAddress: row.check_in_address ?? null,
    checkOutAddress: row.check_out_address ?? null,
    checkInStatus: row.check_in_status ?? (row.check_in ? 'Tepat Waktu' : null),
    checkOutStatus: row.check_out_status ?? null,
    logbookNotes: row.logbook_notes ?? undefined,
    shift: row.shift ?? undefined,
    updatedAt: row.updated_at || undefined
  };
};

export const mapLeaveToDb = (leave: LeaveRequest) => ({
  id: leave.id,
  employee_id: leave.employeeId,
  employee_name: leave.employeeName,
  type: leave.type,
  start_date: leave.startDate,
  end_date: leave.endDate,
  reason: leave.reason,
  status: leave.status,
  created_at: leave.createdAt,
  approved_by: leave.approvedBy || null,
  approved_date: leave.approvedDate || null,
  work_days: leave.workDays || null,
  address: leave.address || null,
  backup1: leave.backup1 || null,
  backup2: leave.backup2 || null
});

export const mapLeaveFromDb = (row: any): LeaveRequest => ({
  id: row.id,
  employeeId: row.employee_id,
  employeeName: row.employee_name,
  type: row.type,
  startDate: row.start_date,
  endDate: row.end_date,
  reason: row.reason,
  status: row.status || 'Pending',
  createdAt: row.created_at,
  approvedBy: row.approved_by || undefined,
  approvedDate: row.approved_date || undefined,
  workDays: row.work_days || undefined,
  address: row.address || undefined,
  backup1: row.backup1 || undefined,
  backup2: row.backup2 || undefined
});

export const mapLogbookToDb = (log: Logbook) => ({
  id: log.id,
  employee_id: log.employeeId,
  employee_name: log.employeeName,
  date: log.date,
  time: log.time,
  content: log.content,
  status: log.status || 'Pending',
  approved_by: log.approvedBy || null
});

export const mapLogbookFromDb = (row: any): Logbook => ({
  id: row.id,
  employeeId: row.employee_id,
  employeeName: row.employee_name,
  date: row.date,
  time: row.time,
  content: row.content,
  status: row.status || 'Pending',
  approvedBy: row.approved_by || undefined
});

export const mapSettingsToDb = (set: OfficeSettings) => ({
  id: 'current_settings',
  check_in_start: set.checkInStart,
  check_in_end: set.checkInEnd,
  check_out_start: set.checkOutStart,
  office_lat: set.officeLat,
  office_lng: set.officeLng,
  office_radius_meters: set.officeRadiusMeters || 500,
  office_name: set.officeName || "Pekanbaru",
  sheet_id: set.sheetId || '',
  script_url: set.scriptUrl || '',
  security_shift_pagi_start: set.securityShiftPagiStart || null,
  security_shift_pagi_end: set.securityShiftPagiEnd || null,
  security_shift_pagi_out: set.securityShiftPagiOut || null,
  security_shift_malam_start: set.securityShiftMalamStart || null,
  security_shift_malam_end: set.securityShiftMalamEnd || null,
  security_shift_malam_out: set.securityShiftMalamOut || null
});

export const mapSettingsFromDb = (row: any): OfficeSettings => ({
  checkInStart: row.check_in_start || "06:00",
  checkInEnd: row.check_in_end || "08:00",
  checkOutStart: row.check_out_start || "16:00",
  officeLat: row.office_lat || 0.51504,
  officeLng: row.office_lng || 101.44792,
  officeRadiusMeters: row.office_radius_meters || row.office_radius || 1000,
  officeName: row.office_name || "Kantor Wilayah DJPb Provinsi Riau (Pekanbaru)",
  sheetId: row.sheet_id || '',
  scriptUrl: row.script_url || '',
  securityShiftPagiStart: row.security_shift_pagi_start || undefined,
  securityShiftPagiEnd: row.security_shift_pagi_end || undefined,
  securityShiftPagiOut: row.security_shift_pagi_out || undefined,
  securityShiftMalamStart: row.security_shift_malam_start || undefined,
  securityShiftMalamEnd: row.security_shift_malam_end || undefined,
  securityShiftMalamOut: row.security_shift_malam_out || undefined
});

export const isQuotaError = (err: any): boolean => {
  if (!err) return false;
  const msg = (err?.message || String(err || '')).toLowerCase();
  return (
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('free daily read units per project') ||
    msg.includes('free daily write units per project') ||
    msg.includes('free daily') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    err?.code === 'resource-exhausted'
  );
};

export const FIRESTORE_CONSOLE_UPGRADE_URL = `https://console.firebase.google.com/project/${(activeFirebaseConfig as any).projectId || 'sapariau-e99eb'}/firestore/databases/${(activeFirebaseConfig as any).firestoreDatabaseId || '(default)'}/data?openUpgradeDialog=true`;

const QUOTA_STORAGE_KEY = `firebase_quota_exceeded_${(activeFirebaseConfig as any).projectId || 'default'}`;
const getTodayStr = () => {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

// Persist daily quota state for the current Pacific day so repeated reloads stop hammering an exhausted free-tier DB
const readPersistedQuotaFlag = (): boolean => {
  try {
    const storedDate = localStorage.getItem(QUOTA_STORAGE_KEY);
    if (storedDate && storedDate === getTodayStr()) {
      return true;
    }
    if (storedDate && storedDate !== getTodayStr()) {
      localStorage.removeItem(QUOTA_STORAGE_KEY);
      localStorage.removeItem('firebase_firestore_quota_exceeded_date');
    }
    return false;
  } catch {
    return false;
  }
};

let lastFirebaseError: string | null = null;
let quotaExceededState = readPersistedQuotaFlag();

if (quotaExceededState) {
  lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier telah tercapai (reset otomatis tengah malam waktu Pasifik / sekitar 15:00 WIB).";
}

export const isFirebaseQuotaExceeded = (): boolean => quotaExceededState;
export const setFirebaseQuotaExceeded = (val: boolean) => {
  quotaExceededState = val;
  try {
    if (val) {
      localStorage.setItem(QUOTA_STORAGE_KEY, getTodayStr());
    } else {
      localStorage.removeItem(QUOTA_STORAGE_KEY);
      localStorage.removeItem('firebase_firestore_quota_exceeded_date');
    }
  } catch {}
};
export const getLastFirebaseError = (): string | null => lastFirebaseError;

const MAX_INLINE_PHOTO_CHARS = 24000;
const MAX_CACHE_PHOTO_CHARS = 8000;
const MAX_ADDRESS_CHARS = 220;
const ATTENDANCE_LIVE_WINDOW_DAYS = 90;

export const getRecentDateCutoffStr = (days = ATTENDANCE_LIVE_WINDOW_DAYS): string => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const compactCloudPhoto = (photo?: string | null): string | null => {
  if (!photo || typeof photo !== 'string') return null;
  if (photo.startsWith('data:image') && photo.length > MAX_INLINE_PHOTO_CHARS) {
    console.warn(`[Firebase] Foto inline (${photo.length} chars) melebihi batas hemat database (${MAX_INLINE_PHOTO_CHARS}). Konfigurasikan Google Drive URL untuk penyimpanan foto.`);
    return null;
  }
  return photo;
};

const compactAddress = (addr?: string | null): string | null => {
  if (!addr || typeof addr !== 'string') return null;
  const normalized = addr.replace(/\s+/g, ' ').trim();
  return normalized.length > MAX_ADDRESS_CHARS ? normalized.slice(0, MAX_ADDRESS_CHARS) : normalized;
};

const stripInlinePhotosForCache = (items: Attendance[]): Attendance[] =>
  items.map(att => ({
    ...att,
    checkInPhoto: att.checkInPhoto && att.checkInPhoto.startsWith('data:image') && att.checkInPhoto.length > MAX_CACHE_PHOTO_CHARS ? null : att.checkInPhoto,
    checkOutPhoto: att.checkOutPhoto && att.checkOutPhoto.startsWith('data:image') && att.checkOutPhoto.length > MAX_CACHE_PHOTO_CHARS ? null : att.checkOutPhoto
  }));

const stripInlinePhotosDeep = (value: any): any => {
  if (typeof value === 'string') {
    if (value.startsWith('data:image') && value.length > 1000) {
      return '';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stripInlinePhotosDeep);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = stripInlinePhotosDeep(v);
    }
    return out;
  }
  return value;
};

const isMissingIndexError = (err: any): boolean => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'failed-precondition' || msg.includes('requires an index') || msg.includes('no index');
};

const getLocalCache = <T>(key: string, fallback: T): T => {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch {
    return fallback;
  }
};

const setLocalCache = <T>(key: string, val: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
};

// Memory cache with 15-min TTL to prevent redundant Firestore bulk reads across reloads
const readCacheTimestamps: Record<string, number> = {};
const READ_CACHE_TTL_MS = 15 * 60 * 1000;

const isCacheValid = (key: string): boolean => {
  const ts = readCacheTimestamps[key];
  return !!ts && (Date.now() - ts < READ_CACHE_TTL_MS);
};

const markCacheFetched = (key: string) => {
  readCacheTimestamps[key] = Date.now();
};

export const checkFirebaseConnection = async (forceResetQuota: boolean = false): Promise<boolean> => {
  try {
    if (forceResetQuota) {
      setFirebaseQuotaExceeded(false);
      lastFirebaseError = null;
    } else if (quotaExceededState) {
      return false;
    }

    // Use a single lightweight server read instead of writing a health_check document
    const docRef = doc(db, 'ppnpn_settings', 'current_settings');
    const pingPromise = getDocFromServer(docRef);
    const timeoutPromise = new Promise<never>((_, reject) => 
      setTimeout(() => reject(new Error('Koneksi ke Firebase Firestore timed out (5s)')), 5000)
    );
    await Promise.race([pingPromise, timeoutPromise]);

    lastFirebaseError = null;
    setFirebaseQuotaExceeded(false);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier telah tercapai (reset otomatis tengah malam waktu Pasifik / sekitar 15:00 WIB).";
      console.warn(`[Firebase] Kuota harian Firestore tercapai. Detail: ${FIRESTORE_CONSOLE_UPGRADE_URL}`);
      return false;
    }
    const msg = (e?.message || '').toLowerCase();
    if (msg.includes('the client is offline')) {
      lastFirebaseError = "Perangkat sedang offline atau kuota harian Firestore telah tercapai. Data tetap tersimpan secara lokal.";
      console.warn("[Firebase] Client sedang offline saat uji koneksi:", e?.message || e);
      return false;
    }
    console.warn("Pemeriksaan koneksi Firebase gagal:", e?.message || e);
    lastFirebaseError = e?.message || "Gagal terhubung ke Firebase Firestore.";
    return false;
  }
};

export const testFirestoreConnection = async (): Promise<boolean> => {
  if (quotaExceededState) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error: any) {
    if (isQuotaError(error)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier telah tercapai (reset otomatis tengah malam waktu Pasifik / sekitar 15:00 WIB).";
      console.warn(`[Firebase] Kuota harian Firestore tercapai. Sistem berjalan dengan cache lokal. Upgrade/cek database: ${FIRESTORE_CONSOLE_UPGRADE_URL}`);
      return false;
    }
    const code = String(error?.code || '').toLowerCase();
    const message = error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase();
    if (code === 'invalid-api-key' || code === 'not-found' || message.includes('invalid api key') || message.includes('project not found')) {
      console.error("Konfigurasi Firebase tidak valid:", error?.message || error);
      lastFirebaseError = "Konfigurasi Firebase tidak valid. Periksa firebase-applet-config.json.";
      return false;
    }
    if (message.includes('the client is offline')) {
      // Firestore Web SDK also reports 'the client is offline' when offline or when a quota-rejected stream cannot connect
      const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      lastFirebaseError = isBrowserOffline
        ? "Perangkat sedang tidak terhubung ke internet. Aplikasi berjalan dalam mode lokal."
        : "Koneksi ke Firebase Firestore tertunda atau batas kuota harian tercapai. Aplikasi tetap berjalan dengan data lokal.";
      console.warn("[Firebase] Firestore offline notice:", error?.message || error);
      return false;
    }
    // Non-offline errors (e.g. missing test doc or permission) still confirm server reachability
    return true;
  }
};

export const forceFirebaseOnline = async (): Promise<boolean> => {
  return checkFirebaseConnection(true);
};

export const getEmployeesFromFirebase = async (force: boolean = false): Promise<Employee[] | null> => {
  if (quotaExceededState) {
    return getLocalCache<Employee[]>('ppnpn_employees', []);
  }
  if (!force && isCacheValid('employees')) {
    return getLocalCache<Employee[]>('ppnpn_employees', []);
  }
  try {
    const snap = await getDocs(collection(db, 'ppnpn_employees'));
    markCacheFetched('employees');
    if (snap.empty) return [];
    const list = snap.docs
      .map(doc => mapEmployeeFromDb({ id: doc.id, ...doc.data() }))
      .filter(emp => !isNonPpnpn(emp.id, emp.name) && !isEmployeeDeleted(emp.id, emp.name));
    return list;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan data tersimpan di perangkat.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil pegawai. Menggunakan data cache lokal.");
      return getLocalCache<Employee[]>('ppnpn_employees', []).filter(emp => !isNonPpnpn(emp.id, emp.name) && !isEmployeeDeleted(emp.id, emp.name));
    }
    console.warn("Gagal mengambil data pegawai dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<Employee[]>('ppnpn_employees', []).filter(emp => !isNonPpnpn(emp.id, emp.name) && !isEmployeeDeleted(emp.id, emp.name));
  }
};

export const getAttendanceFromFirebase = async (force: boolean = false): Promise<Attendance[] | null> => {
  if (quotaExceededState) {
    return getLocalCache<Attendance[]>('ppnpn_attendance', []);
  }
  if (!force && isCacheValid('attendance')) {
    return getLocalCache<Attendance[]>('ppnpn_attendance', []);
  }
  try {
    const cutoff = getRecentDateCutoffStr();
    let snap;
    try {
      const q = query(collection(db, 'ppnpn_attendance'), where('date', '>=', cutoff));
      snap = await getDocs(q);
    } catch (indexErr: any) {
      if (isMissingIndexError(indexErr)) {
        snap = await getDocs(collection(db, 'ppnpn_attendance'));
      } else {
        throw indexErr;
      }
    }
    markCacheFetched('attendance');
    if (snap.empty) return [];
    return snap.docs
      .map(doc => mapAttendanceFromDb({ id: doc.id, ...doc.data() }))
      .filter(att => !isNonPpnpn(att.employeeId, att.employeeName));
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan data absensi lokal.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil absensi. Menggunakan data cache lokal.");
      return getLocalCache<Attendance[]>('ppnpn_attendance', []).filter(att => !isNonPpnpn(att.employeeId, att.employeeName));
    }
    console.warn("Gagal mengambil absensi dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<Attendance[]>('ppnpn_attendance', []).filter(att => !isNonPpnpn(att.employeeId, att.employeeName));
  }
};

export const getLeavesFromFirebase = async (force: boolean = false): Promise<LeaveRequest[] | null> => {
  if (quotaExceededState) {
    return getLocalCache<LeaveRequest[]>('ppnpn_leaves', []);
  }
  if (!force && isCacheValid('leaves')) {
    return getLocalCache<LeaveRequest[]>('ppnpn_leaves', []);
  }
  try {
    const q = query(collection(db, 'ppnpn_leaves'), limit(100));
    const snap = await getDocs(q);
    markCacheFetched('leaves');
    if (snap.empty) return [];
    return snap.docs
      .map(doc => mapLeaveFromDb({ id: doc.id, ...doc.data() }))
      .filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan data cuti lokal.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil data cuti/izin. Menggunakan data cache lokal.");
      return getLocalCache<LeaveRequest[]>('ppnpn_leaves', []).filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
    }
    console.warn("Gagal mengambil data cuti dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<LeaveRequest[]>('ppnpn_leaves', []).filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
  }
};

export const getLogbooksFromFirebase = async (force: boolean = false): Promise<Logbook[] | null> => {
  if (quotaExceededState) {
    return getLocalCache<Logbook[]>('ppnpn_logbooks', []);
  }
  if (!force && isCacheValid('logbooks')) {
    return getLocalCache<Logbook[]>('ppnpn_logbooks', []);
  }
  try {
    const q = query(collection(db, 'ppnpn_logbooks'), limit(100));
    const snap = await getDocs(q);
    markCacheFetched('logbooks');
    if (snap.empty) return [];
    return snap.docs
      .map(doc => mapLogbookFromDb({ id: doc.id, ...doc.data() }))
      .filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan data logbook lokal.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil logbook. Menggunakan data cache lokal.");
      return getLocalCache<Logbook[]>('ppnpn_logbooks', []).filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
    }
    console.warn("Gagal mengambil logbook dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<Logbook[]>('ppnpn_logbooks', []).filter(l => !isNonPpnpn(l.employeeId, l.employeeName));
  }
};

export const getSettingsFromFirebase = async (force: boolean = false): Promise<OfficeSettings | null> => {
  if (quotaExceededState) {
    return getLocalCache<OfficeSettings | null>('ppnpn_settings', null);
  }
  if (!force && isCacheValid('settings')) {
    return getLocalCache<OfficeSettings | null>('ppnpn_settings', null);
  }
  try {
    const snap = await getDoc(doc(db, 'ppnpn_settings', 'current_settings'));
    markCacheFetched('settings');
    if (!snap.exists()) return null;
    return mapSettingsFromDb(snap.data());
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan pengaturan lokal.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil pengaturan. Menggunakan cache lokal.");
      return getLocalCache<OfficeSettings | null>('ppnpn_settings', null);
    }
    console.warn("Gagal mengambil pengaturan dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<OfficeSettings | null>('ppnpn_settings', null);
  }
};

export const getOvertimeFromFirebase = async (force: boolean = false): Promise<any[] | null> => {
  if (quotaExceededState) {
    return getLocalCache<any[]>('overtime_attendance_records', []);
  }
  if (!force && isCacheValid('overtime')) {
    return getLocalCache<any[]>('overtime_attendance_records', []);
  }
  try {
    const q = query(collection(db, 'ppnpn_overtime_records'), limit(100));
    const snap = await getDocs(q);
    markCacheFetched('overtime');
    if (snap.empty) return [];
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota harian Firebase Firestore Free Tier tercapai. Menampilkan data lembur lokal.";
      console.warn("[Firebase] Kuota baca Firestore tercapai saat mengambil data lembur. Menggunakan cache lokal.");
      return getLocalCache<any[]>('overtime_attendance_records', []);
    }
    console.warn("Gagal mengambil data lembur dari Firebase, menggunakan cache lokal:", e?.message || e);
    return getLocalCache<any[]>('overtime_attendance_records', []);
  }
};

export const upsertEmployeeToFirebase = async (employee: Employee, throwOnError = false): Promise<boolean> => {
  try {
    const cleanId = (employee?.id || '').trim().toLowerCase();
    if (!cleanId) return false;
    const nowIso = employee.updatedAt || new Date().toISOString();
    const cleanEmployee = { ...employee, id: cleanId, updatedAt: nowIso };
    const payload = mapEmployeeToDb(cleanEmployee);
    delete readCacheTimestamps['employees'];

    // Ensure employee is not marked as deleted locally
    unmarkEmployeeAsDeleted(cleanId, cleanEmployee.name);

    // Update local cache immediately so subsequent gets always have this updated employee
    try {
      const localEmps = getLocalCache<Employee[]>('ppnpn_employees', []);
      const updatedLocal = localEmps.filter(e => (e.id || '').trim().toLowerCase() !== cleanId);
      updatedLocal.push(cleanEmployee);
      setLocalCache('ppnpn_employees', updatedLocal);
    } catch {}

    // Write employee document first, then remove from deleted_records in Firestore
    const docRef = doc(db, 'ppnpn_employees', cleanId);
    const writePromise = setDoc(docRef, payload, { merge: true })
      .then(async () => {
        setFirebaseQuotaExceeded(false);
        await unmarkEmployeeAsDeletedInFirebase(cleanId, cleanEmployee.name).catch(() => false);
        return true;
      });
    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 5000));
    
    await Promise.race([writePromise, timeoutPromise]);
    delete readCacheTimestamps['employees'];
    return true;
  } catch (e: any) {
    delete readCacheTimestamps['employees'];
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota Firestore tercapai. Data tersimpan di penyimpanan lokal.";
      console.warn("[Firebase] Kuota Firestore tercapai saat menyimpan data pegawai. Tersimpan di penyimpanan lokal.");
      return true;
    }
    console.warn(`Gagal memperbarui pegawai ${employee.id} ke Firebase:`, e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.WRITE, `ppnpn_employees/${employee.id}`);
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

const PENDING_ATTENDANCE_QUEUE_KEY = 'ppnpn_pending_attendance_writes';

export interface AttendanceSaveResult {
  success: boolean;
  syncedToCloud: boolean;
  queued?: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

interface PendingAttendanceWrite {
  docId: string;
  eventType: 'masuk' | 'pulang';
  payload: Record<string, any>;
  employeeId: string;
  employeeName: string;
  date: string;
  createdAt: string;
}

const readPendingQueue = (): PendingAttendanceWrite[] => {
  try {
    const raw = localStorage.getItem(PENDING_ATTENDANCE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writePendingQueue = (items: PendingAttendanceWrite[]) => {
  try {
    if (items.length === 0) {
      localStorage.removeItem(PENDING_ATTENDANCE_QUEUE_KEY);
    } else {
      localStorage.setItem(PENDING_ATTENDANCE_QUEUE_KEY, JSON.stringify(items));
    }
  } catch {
    // If localStorage is tight, drop heavy base64 photos only after keeping most recent 10 entries
    try {
      const trimmed = items.slice(-10).map(item => ({
        ...item,
        payload: {
          ...item.payload,
          check_in_photo: item.payload.check_in_photo && String(item.payload.check_in_photo).length > 40000 ? null : item.payload.check_in_photo,
          check_out_photo: item.payload.check_out_photo && String(item.payload.check_out_photo).length > 40000 ? null : item.payload.check_out_photo
        }
      }));
      localStorage.setItem(PENDING_ATTENDANCE_QUEUE_KEY, JSON.stringify(trimmed));
    } catch {}
  }
};

const enqueuePendingAttendance = (item: PendingAttendanceWrite) => {
  const queue = readPendingQueue().filter(
    q => !(q.docId === item.docId && q.eventType === item.eventType)
  );
  queue.push(item);
  writePendingQueue(queue);
};

const removePendingAttendance = (docId: string, eventType: 'masuk' | 'pulang') => {
  const queue = readPendingQueue().filter(
    q => !(q.docId === docId && q.eventType === eventType)
  );
  writePendingQueue(queue);
};

export const getPendingAttendanceCount = (): number => readPendingQueue().length;

export const getAttendanceDocFromFirebase = async (docId: string): Promise<Attendance | null> => {
  if (!docId || quotaExceededState) return null;
  try {
    const snap = await getDoc(doc(db, 'ppnpn_attendance', docId));
    if (!snap.exists()) return null;
    return mapAttendanceFromDb({ id: snap.id, ...snap.data() });
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
    }
    return null;
  }
};

/**
 * Saves ONLY the fields relevant to the specific attendance event ('masuk' or 'pulang')
 * using Firestore merge: true so a Clock Out can NEVER erase an existing Clock In (and vice versa),
 * strictly attributed to the authenticated PPNPN's normalized employee_id & employee_name.
 */
export const saveAttendanceEventToFirebase = async (
  att: Attendance,
  eventType: 'masuk' | 'pulang',
  timeoutMs = 10000
): Promise<AttendanceSaveResult> => {
  const cleanEmpId = normalizeEmployeeId(att.employeeId);
  const cleanName = (att.employeeName || '').trim();
  const cleanDate = (att.date || '').trim();
  if (!cleanEmpId || !cleanDate) {
    return {
      success: false,
      syncedToCloud: false,
      error: 'ID pegawai atau tanggal presensi tidak valid.'
    };
  }
  const docId = att.id ? att.id.trim() : buildAttendanceDocId(cleanEmpId, cleanDate);
  const nowIso = new Date().toISOString();

  const payload: Record<string, any> = {
    id: docId,
    employee_id: cleanEmpId,
    employee_name: cleanName,
    date: cleanDate,
    updated_at: nowIso
  };

  if (eventType === 'masuk') {
    if (att.checkIn !== undefined && att.checkIn !== null) payload.check_in = att.checkIn;
    const compactPhoto = compactCloudPhoto(att.checkInPhoto);
    if (compactPhoto) payload.check_in_photo = compactPhoto;
    if (att.checkInLocation) {
      payload.check_in_location = typeof att.checkInLocation === 'string'
        ? att.checkInLocation
        : JSON.stringify(att.checkInLocation);
    }
    const addr = compactAddress(att.checkInAddress);
    if (addr) payload.check_in_address = addr;
    payload.check_in_status = att.checkInStatus ?? 'Tepat Waktu';
    if (att.logbookNotes !== undefined && att.logbookNotes !== '') {
      payload.logbook_notes = att.logbookNotes.slice(0, 500);
    }
    if (att.shift !== undefined) {
      payload.shift = att.shift;
    }
  } else {
    if (att.checkOut !== undefined && att.checkOut !== null) payload.check_out = att.checkOut;
    const compactPhoto = compactCloudPhoto(att.checkOutPhoto);
    if (compactPhoto) payload.check_out_photo = compactPhoto;
    if (att.checkOutLocation) {
      payload.check_out_location = typeof att.checkOutLocation === 'string'
        ? att.checkOutLocation
        : JSON.stringify(att.checkOutLocation);
    }
    const addr = compactAddress(att.checkOutAddress);
    if (addr) payload.check_out_address = addr;
    payload.check_out_status = att.checkOutStatus ?? 'Tepat Waktu';
    if (att.shift !== undefined) {
      payload.shift = att.shift;
    }
  }

  // Always queue before network write so offline/dropped mobile connections never lose attendance
  const pendingItem: PendingAttendanceWrite = {
    docId,
    eventType,
    payload,
    employeeId: cleanEmpId,
    employeeName: cleanName,
    date: cleanDate,
    createdAt: nowIso
  };
  enqueuePendingAttendance(pendingItem);

  if (quotaExceededState) {
    return {
      success: true,
      syncedToCloud: false,
      queued: true,
      quotaExceeded: true,
      error: 'Batas kuota harian Firebase Firestore tercapai. Presensi tersimpan di antrean perangkat dan otomatis disinkronkan saat kuota reset.'
    };
  }

  const path = `ppnpn_attendance/${docId}`;
  try {
    const writePromise = setDoc(doc(db, 'ppnpn_attendance', docId), payload, { merge: true });
    let timedOut = false;
    const result = await Promise.race([
      writePromise.then(() => 'ok' as const),
      new Promise<'timeout'>(resolve => setTimeout(() => { timedOut = true; resolve('timeout'); }, timeoutMs))
    ]);

    if (result === 'ok') {
      removePendingAttendance(docId, eventType);
      setFirebaseQuotaExceeded(false);
      lastFirebaseError = null;
      return { success: true, syncedToCloud: true };
    }

    // Wait-timeout: keep in pending queue and still resolve write in background
    if (timedOut) {
      writePromise
        .then(() => {
          removePendingAttendance(docId, eventType);
          setFirebaseQuotaExceeded(false);
        })
        .catch((bgErr: any) => {
          if (isQuotaError(bgErr)) {
            setFirebaseQuotaExceeded(true);
          }
          handleFirestoreError(bgErr, OperationType.WRITE, path);
        });
      return {
        success: true,
        syncedToCloud: false,
        queued: true,
        error: 'Koneksi lambat; presensi masuk antrean sinkronisasi otomatis.'
      };
    }
    return { success: true, syncedToCloud: false, queued: true };
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = 'Batas kuota harian Firebase Firestore tercapai. Presensi masuk antrean sinkronisasi otomatis.';
      return {
        success: true,
        syncedToCloud: false,
        queued: true,
        quotaExceeded: true,
        error: lastFirebaseError
      };
    }
    handleFirestoreError(e, OperationType.WRITE, path);
    return {
      success: false,
      syncedToCloud: false,
      queued: true,
      error: e?.message || String(e)
    };
  }
};

export const flushPendingAttendanceQueue = async (): Promise<{ flushed: number; remaining: number }> => {
  const queue = readPendingQueue();
  if (queue.length === 0 || quotaExceededState) return { flushed: 0, remaining: queue.length };
  let flushed = 0;
  for (const item of queue) {
    try {
      const writePromise = setDoc(doc(db, 'ppnpn_attendance', item.docId), item.payload, { merge: true });
      const res = await Promise.race([
        writePromise.then(() => 'ok' as const),
        new Promise<'timeout'>(resolve => setTimeout(() => resolve('timeout'), 6000))
      ]);
      if (res === 'ok') {
        removePendingAttendance(item.docId, item.eventType);
        flushed++;
      } else {
        break; // Still offline/slow, stop retrying the rest for now
      }
    } catch (e: any) {
      if (isQuotaError(e)) {
        setFirebaseQuotaExceeded(true);
      } else {
        handleFirestoreError(e, OperationType.WRITE, `ppnpn_attendance/${item.docId}`);
      }
      break;
    }
  }
  return { flushed, remaining: readPendingQueue().length };
};

export const upsertAttendanceToFirebase = async (att: Attendance, throwOnError = false): Promise<boolean> => {
  if (quotaExceededState) {
    return false;
  }
  const cleanEmpId = normalizeEmployeeId(att.employeeId);
  const docId = att.id ? att.id.trim() : buildAttendanceDocId(cleanEmpId, att.date);
  try {
    const payload = mapAttendanceToDb({ ...att, id: docId, employeeId: cleanEmpId });
    await setDoc(doc(db, 'ppnpn_attendance', docId), payload, { merge: true });
    setFirebaseQuotaExceeded(false);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota Firestore tercapai. Data belum tersimpan ke server cloud.";
      console.warn(`[Firebase] Kuota Firestore tercapai saat menyimpan absensi ${docId}.`);
      return false;
    }
    console.error(`[Firebase] Gagal memperbarui absensi ${docId} ke Firebase:`, e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.WRITE, `ppnpn_attendance/${docId}`);
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

export const deleteAttendanceFromFirebase = async (id: string, throwOnError = false): Promise<boolean> => {
  try {
    await deleteDoc(doc(db, 'ppnpn_attendance', id));
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      console.warn(`[Firebase] Kuota Firestore tercapai saat menghapus absensi ${id}.`);
      return true;
    }
    console.warn(`Gagal menghapus absensi ${id} dari Firebase:`, e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.DELETE, `ppnpn_attendance/${id}`);
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

export const upsertLeaveToFirebase = async (leave: LeaveRequest, throwOnError = false): Promise<boolean> => {
  try {
    const payload = mapLeaveToDb(leave);
    const writePromise = setDoc(doc(db, 'ppnpn_leaves', leave.id), payload, { merge: true }).then(() => true);
    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 2500));
    await Promise.race([writePromise, timeoutPromise]);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota Firestore tercapai. Data cuti tersimpan di penyimpanan lokal.";
      console.warn(`[Firebase] Kuota Firestore tercapai saat menyimpan permohonan cuti ${leave.id}. Tersimpan lokal.`);
      return true;
    }
    console.warn(`Gagal memperbarui permohonan cuti ${leave.id} ke Firebase:`, e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.WRITE, `ppnpn_leaves/${leave.id}`);
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

export const deleteLeaveFromFirebase = async (id: string): Promise<boolean> => {
  try {
    await deleteDoc(doc(db, 'ppnpn_leaves', id));
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      return true;
    }
    console.warn(`Gagal menghapus cuti ${id} dari Firebase:`, e?.message || e);
    return false;
  }
};

export const upsertLogbookToFirebase = async (log: Logbook, throwOnError = false): Promise<boolean> => {
  try {
    const payload = mapLogbookToDb(log);
    const writePromise = setDoc(doc(db, 'ppnpn_logbooks', log.id), payload, { merge: true }).then(() => true);
    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 2500));
    await Promise.race([writePromise, timeoutPromise]);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      lastFirebaseError = "Batas kuota Firestore tercapai. Logbook tersimpan di penyimpanan lokal.";
      console.warn(`[Firebase] Kuota Firestore tercapai saat menyimpan logbook ${log.id}. Tersimpan lokal.`);
      return true;
    }
    console.warn(`Gagal memperbarui logbook ${log.id} ke Firebase:`, e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.WRITE, `ppnpn_logbooks/${log.id}`);
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

export const upsertSettingsToFirebase = async (settings: OfficeSettings, throwOnError = false): Promise<boolean> => {
  try {
    const payload = mapSettingsToDb(settings);
    const writePromise = setDoc(doc(db, 'ppnpn_settings', 'current_settings'), payload, { merge: true }).then(() => true);
    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 2500));
    await Promise.race([writePromise, timeoutPromise]);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      console.warn("[Firebase] Kuota Firestore tercapai saat menyimpan pengaturan. Tersimpan lokal.");
      return true;
    }
    console.warn("Gagal memperbarui pengaturan ke Firebase:", e?.message || e);
    if (throwOnError) {
      handleFirestoreError(e, OperationType.WRITE, 'ppnpn_settings/current_settings');
      throw new Error(e?.message || String(e));
    }
    return false;
  }
};

export const deleteEmployeeFromFirebase = async (id: string, name?: string): Promise<boolean> => {
  try {
    delete readCacheTimestamps['employees'];
    const cleanId = (id || '').trim();
    if (!cleanId) return false;
    const cleanIdLower = cleanId.toLowerCase();

    // Mark as deleted in storage immediately
    markEmployeeAsDeleted(cleanId, name);
    if (cleanIdLower !== cleanId) {
      markEmployeeAsDeleted(cleanIdLower, name);
    }

    // 1. Direct delete attempts by exact and lower ID
    try {
      await deleteDoc(doc(db, 'ppnpn_employees', cleanId));
    } catch (e: any) {
      if (isQuotaError(e)) {
        setFirebaseQuotaExceeded(true);
        return true;
      }
    }
    if (cleanIdLower !== cleanId) {
      try {
        await deleteDoc(doc(db, 'ppnpn_employees', cleanIdLower));
      } catch (e: any) {
        if (isQuotaError(e)) {
          setFirebaseQuotaExceeded(true);
          return true;
        }
      }
    }

    // 2. Targeted query ONLY for legacy documents where Firestore auto-generated document ID was used but 'id' matches
    // Strictly does not scan the whole collection and does not delete by name alone
    try {
      const q = query(collection(db, 'ppnpn_employees'), where('id', '==', cleanId), limit(5));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (err: any) {
      if (isQuotaError(err)) {
        setFirebaseQuotaExceeded(true);
        return true;
      }
      console.warn("Notice during employee query deletion in Firebase:", err);
    }

    // 3. Record in Firestore 'ppnpn_settings/deleted_records' using atomic arrayUnion (no getDoc needed!)
    try {
      const delDocRef = doc(db, 'ppnpn_settings', 'deleted_records');
      await setDoc(delDocRef, {
        deletedEmployeeIds: arrayUnion(cleanIdLower, cleanId),
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (err: any) {
      if (isQuotaError(err)) {
        setFirebaseQuotaExceeded(true);
        return true;
      }
      console.warn("Notice saving deleted record to Firebase:", err);
    }

    delete readCacheTimestamps['employees'];
    return true;
  } catch (e: any) {
    delete readCacheTimestamps['employees'];
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      return true;
    }
    console.warn(`Gagal menghapus pegawai ${id} dari Firebase:`, e?.message || e);
    return false;
  }
};

export const upsertOvertimeToFirebase = async (rec: any, throwOnError = false): Promise<boolean> => {
  try {
    if (!rec || !rec.id) return false;
    const compactRec: Record<string, any> = {
      ...rec,
      clockInPhoto: compactCloudPhoto(rec.clockInPhoto),
      clockOutPhoto: compactCloudPhoto(rec.clockOutPhoto),
      clockInAddress: compactAddress(rec.clockInAddress),
      clockOutAddress: compactAddress(rec.clockOutAddress)
    };
    Object.keys(compactRec).forEach(k => {
      if (compactRec[k] === null || compactRec[k] === undefined) {
        delete compactRec[k];
      }
    });
    await setDoc(doc(db, 'ppnpn_overtime_records', rec.id), compactRec, { merge: true });
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      console.warn("[Firebase] Kuota Firestore tercapai saat menyimpan lembur. Tersimpan lokal.");
      return true;
    }
    console.warn(`Gagal memperbarui rekap lembur ke Firebase:`, e?.message || e);
    if (throwOnError) throw new Error(e?.message || String(e));
    return false;
  }
};

export interface AttendanceSubscriptionOptions {
  employeeId?: string;
  windowDays?: number;
}

export const subscribeToAttendanceFromFirebase = (
  callback: (records: Attendance[], isFromCache: boolean) => void,
  onError?: (err: any) => void,
  options?: AttendanceSubscriptionOptions
) => {
  if (quotaExceededState) {
    return () => {};
  }
  let innerUnsub: (() => void) | null = null;
  let cancelled = false;
  const scopedEmpId = options?.employeeId ? normalizeEmployeeId(options.employeeId) : '';
  const windowDays = options?.windowDays ?? ATTENDANCE_LIVE_WINDOW_DAYS;

  const attachListener = (useFilter: boolean) => {
    const cutoff = getRecentDateCutoffStr(windowDays);
    const q = scopedEmpId
      ? query(collection(db, 'ppnpn_attendance'), where('employee_id', '==', scopedEmpId))
      : useFilter
        ? query(collection(db, 'ppnpn_attendance'), where('date', '>=', cutoff))
        : collection(db, 'ppnpn_attendance');
    innerUnsub = onSnapshot(q, (snap) => {
      const isFromCache = snap.metadata.fromCache;
      if (!isFromCache) {
        setFirebaseQuotaExceeded(false);
      }
      if (!snap.empty) {
        const list = snap.docs
          .map(doc => mapAttendanceFromDb({ id: doc.id, ...doc.data() }))
          .filter(att => !isNonPpnpn(att.employeeId, att.employeeName))
          .filter(att => !scopedEmpId || !att.date || att.date >= cutoff);
        // Only overwrite the shared local cache when receiving the full admin window
        if (!scopedEmpId) {
          setLocalCache('ppnpn_attendance', stripInlinePhotosForCache(list));
          markCacheFetched('attendance');
        }
        callback(list, isFromCache);
      } else {
        callback([], isFromCache);
      }
    }, (error) => {
      if (!scopedEmpId && useFilter && isMissingIndexError(error) && !cancelled) {
        try { innerUnsub?.(); } catch {}
        attachListener(false);
        return;
      }
      console.warn("[Firebase] onSnapshot attendance error:", error?.message || error);
      if (isQuotaError(error)) {
        setFirebaseQuotaExceeded(true);
      }
      if (onError) onError(error);
    });
  };

  try {
    attachListener(true);
    return () => {
      cancelled = true;
      try { innerUnsub?.(); } catch {}
    };
  } catch (err) {
    console.warn("[Firebase] subscribeToAttendanceFromFirebase caught error:", err);
    if (isQuotaError(err)) {
      setFirebaseQuotaExceeded(true);
    }
    if (onError) onError(err);
    return () => {};
  }
};

export const subscribeToEmployeesFromFirebase = (
  callback: (emps: Employee[], isFromCache: boolean) => void,
  onError?: (err: any) => void
) => {
  if (quotaExceededState) {
    return () => {};
  }
  try {
    return onSnapshot(collection(db, 'ppnpn_employees'), (snap) => {
      const isFromCache = snap.metadata.fromCache;
      if (!isFromCache) {
        setFirebaseQuotaExceeded(false);
      }
      if (snap.empty) {
        callback([], isFromCache);
        return;
      }
      const rawList = snap.docs
        .map(doc => mapEmployeeFromDb({ id: doc.id, ...doc.data() }))
        .filter(emp => !isNonPpnpn(emp.id, emp.name));
      const filteredList = rawList.filter(emp => !isEmployeeDeleted(emp.id, emp.name));
      
      setLocalCache('ppnpn_employees', filteredList);
      markCacheFetched('employees');
      callback(rawList, isFromCache);
    }, (error) => {
      console.warn("[Firebase] onSnapshot employees error:", error?.message || error);
      if (isQuotaError(error)) {
        setFirebaseQuotaExceeded(true);
      }
      if (onError) onError(error);
    });
  } catch (err) {
    console.warn("[Firebase] subscribeToEmployeesFromFirebase caught error:", err);
    if (isQuotaError(err)) {
      setFirebaseQuotaExceeded(true);
    }
    if (onError) onError(err);
    return () => {};
  }
};

export const getDeletedEmployeesFromFirebase = async (): Promise<string[]> => {
  if (quotaExceededState) return [];
  try {
    const delDocRef = doc(db, 'ppnpn_settings', 'deleted_records');
    const delSnap = await getDoc(delDocRef);
    if (delSnap.exists()) {
      return delSnap.data()?.deletedEmployeeIds || [];
    }
    return [];
  } catch (err) {
    if (isQuotaError(err)) setFirebaseQuotaExceeded(true);
    console.warn("Notice reading deleted employee IDs from Firebase:", err);
    return [];
  }
};

export const unmarkEmployeeAsDeletedInFirebase = async (id: string, name?: string): Promise<boolean> => {
  if (quotaExceededState) return false;
  try {
    const cleanId = (id || '').trim();
    if (!cleanId) return false;
    const cleanIdLower = cleanId.toLowerCase();
    const cleanNameLower = (name || '').trim().toLowerCase();
    const delDocRef = doc(db, 'ppnpn_settings', 'deleted_records');
    const toRemove = [cleanId, cleanIdLower];
    if (cleanNameLower) {
      toRemove.push(`name:${cleanNameLower}`, cleanNameLower);
    }
    
    // Atomically remove without getDoc
    await setDoc(delDocRef, {
      deletedEmployeeIds: arrayRemove(...toRemove),
      updatedAt: new Date().toISOString()
    }, { merge: true });
    return true;
  } catch (err) {
    console.warn("Notice unmarking deleted employee in Firebase:", err);
    return false;
  }
};

export const subscribeToDeletedEmployeesFromFirebase = (
  callback: (deletedIds: string[], isFromCache: boolean) => void,
  onError?: (err: any) => void
) => {
  if (quotaExceededState) {
    return () => {};
  }
  try {
    return onSnapshot(doc(db, 'ppnpn_settings', 'deleted_records'), (snap) => {
      const isFromCache = snap.metadata.fromCache;
      if (!isFromCache) {
        setFirebaseQuotaExceeded(false);
      }
      if (snap.exists()) {
        const ids: string[] = snap.data()?.deletedEmployeeIds || [];
        callback(ids, isFromCache);
      } else {
        // Dokumen yang belum ada menghasilkan daftar kosong
        callback([], isFromCache);
      }
    }, (error) => {
      console.warn("[Firebase] onSnapshot deleted_records error:", error?.message || error);
      if (isQuotaError(error)) {
        setFirebaseQuotaExceeded(true);
      }
      if (onError) onError(error);
    });
  } catch (err) {
    console.warn("[Firebase] subscribeToDeletedEmployeesFromFirebase caught error:", err);
    if (isQuotaError(err)) {
      setFirebaseQuotaExceeded(true);
    }
    if (onError) onError(err);
    return () => {};
  }
};

export const clearAttendanceFromFirebase = async (): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    const snap = await getDocs(collection(db, 'ppnpn_attendance'));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      quotaExceededState = true;
      return true;
    }
    console.warn("Gagal mengosongkan absensi di Firebase:", e?.message || e);
    return false;
  }
};

export const clearLogbooksFromFirebase = async (): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    const snap = await getDocs(collection(db, 'ppnpn_logbooks'));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      quotaExceededState = true;
      return true;
    }
    console.warn("Gagal mengosongkan logbook di Firebase:", e?.message || e);
    return false;
  }
};

export const clearOvertimeFromFirebase = async (): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    const snap = await getDocs(collection(db, 'ppnpn_overtime_records'));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      quotaExceededState = true;
      return true;
    }
    console.warn("Gagal mengosongkan rekap lembur di Firebase:", e?.message || e);
    return false;
  }
};

export const clearLeavesFromFirebase = async (): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    const snap = await getDocs(collection(db, 'ppnpn_leaves'));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      quotaExceededState = true;
      return true;
    }
    console.warn("Gagal mengosongkan data cuti di Firebase:", e?.message || e);
    return false;
  }
};

export const resetEmployeeQuotasTo12InFirebase = async (quota: number = 12): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    const snap = await getDocs(collection(db, 'ppnpn_employees'));
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.update(d.ref, { cuti_quota: quota }));
    await batch.commit();
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      quotaExceededState = true;
      return true;
    }
    console.warn("Gagal mereset kuota cuti pegawai di Firebase:", e?.message || e);
    return false;
  }
};

export const clearTransactionsFromFirebase = async (): Promise<boolean> => {
  try {
    await clearAttendanceFromFirebase();
    await clearLeavesFromFirebase();
    await clearLogbooksFromFirebase();
    await clearOvertimeFromFirebase();
    return true;
  } catch (e: any) {
    console.warn("Gagal mengosongkan transaksi di Firebase:", e?.message || e);
    return false;
  }
};

export const resetAllEmployeeQuotasInFirebase = async (quota: number = 12): Promise<boolean> => {
  return resetEmployeeQuotasTo12InFirebase(quota);
};

export const purgeNonPpnpnFromFirebase = async (): Promise<boolean> => {
  if (quotaExceededState) return true;
  try {
    // Delete specifically by known non-PPNPN IDs without scanning entire collections
    for (const id of NON_PPNPN_IDS) {
      try {
        await deleteDoc(doc(db, 'ppnpn_employees', id));
      } catch (err: any) {
        if (isQuotaError(err)) {
          setFirebaseQuotaExceeded(true);
          return true;
        }
      }
    }
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      setFirebaseQuotaExceeded(true);
      return true;
    }
    console.warn("Gagal membersihkan data non-PPNPN di Firebase:", e?.message || e);
    return false;
  }
};

export interface CloudSnapshotMeta {
  id: string;
  createdAt: string;
  createdBy: string;
  note?: string;
  counts: {
    employees: number;
    attendance: number;
    leaves: number;
    logbooks: number;
  };
  dataJson?: string;
}

export const saveBackupSnapshotToFirebase = async (
  pkg: any,
  note: string = "Snapshot Cloud Manual"
): Promise<{ success: boolean; id?: string; error?: string }> => {
  if (quotaExceededState) {
    return {
      success: false,
      error: 'Kuota harian Firebase Firestore sedang tercapai. Gunakan ekspor file JSON lokal.'
    };
  }
  try {
    const id = `snapshot_${Date.now()}`;
    // Strip heavy inline base64 photos from cloud backup snapshots to stay compact and well under Firestore's 1MB limit
    const compactPkg = stripInlinePhotosDeep(pkg);
    const dataJson = JSON.stringify(compactPkg);
    if (dataJson.length > 850000) {
      return {
        success: false,
        error: 'Ukuran data cadangan terlalu besar (>850KB). Gunakan ekspor file JSON lokal.'
      };
    }
    const payload = {
      id,
      createdAt: new Date().toISOString(),
      createdBy: pkg.exportedBy || 'Administrator',
      note: note.trim() || 'Snapshot Cloud Manual',
      counts: {
        employees: Array.isArray(pkg.employees) ? pkg.employees.length : 0,
        attendance: Array.isArray(pkg.attendance) ? pkg.attendance.length : 0,
        leaves: Array.isArray(pkg.leaves) ? pkg.leaves.length : 0,
        logbooks: Array.isArray(pkg.logbooks) ? pkg.logbooks.length : 0
      },
      dataJson
    };
    await setDoc(doc(db, 'ppnpn_backups', id), payload);
    return { success: true, id };
  } catch (err: any) {
    if (isQuotaError(err)) setFirebaseQuotaExceeded(true);
    console.warn("Gagal menyimpan snapshot ke Firebase:", err?.message || err);
    return { success: false, error: err?.message || String(err) };
  }
};

export const getBackupSnapshotsFromFirebase = async (): Promise<CloudSnapshotMeta[]> => {
  if (quotaExceededState) return [];
  try {
    const snap = await getDocs(query(collection(db, 'ppnpn_backups'), limit(10)));
    if (snap.empty) return [];
    const list: CloudSnapshotMeta[] = snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        createdAt: data.createdAt || new Date().toISOString(),
        createdBy: data.createdBy || 'Admin',
        note: data.note || 'Snapshot Cloud',
        counts: data.counts || { employees: 0, attendance: 0, leaves: 0, logbooks: 0 },
        dataJson: data.dataJson
      };
    });
    return list.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    if (isQuotaError(err)) setFirebaseQuotaExceeded(true);
    console.warn("Gagal mengambil daftar snapshot dari Firebase:", err);
    return [];
  }
};

export const deleteBackupSnapshotFromFirebase = async (id: string): Promise<boolean> => {
  if (quotaExceededState) return false;
  try {
    await deleteDoc(doc(db, 'ppnpn_backups', id));
    return true;
  } catch (err) {
    if (isQuotaError(err)) setFirebaseQuotaExceeded(true);
    console.warn("Gagal menghapus snapshot dari Firebase:", err);
    return false;
  }
};
