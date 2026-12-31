// Redirect layer forwarding all database calls to Firebase Firestore
import {
  checkFirebaseConnection,
  getEmployeesFromFirebase,
  getAttendanceFromFirebase,
  getLeavesFromFirebase,
  getLogbooksFromFirebase,
  getSettingsFromFirebase,
  getOvertimeFromFirebase,
  upsertEmployeeToFirebase,
  upsertAttendanceToFirebase,
  saveAttendanceEventToFirebase,
  getAttendanceDocFromFirebase,
  flushPendingAttendanceQueue,
  getPendingAttendanceCount,
  testFirestoreConnection,
  FIRESTORE_CONSOLE_UPGRADE_URL,
  normalizeEmployeeId,
  buildAttendanceDocId,
  type AttendanceSaveResult,
  deleteAttendanceFromFirebase,
  upsertLeaveToFirebase,
  deleteLeaveFromFirebase,
  upsertLogbookToFirebase,
  upsertSettingsToFirebase,
  deleteEmployeeFromFirebase,
  upsertOvertimeToFirebase,
  subscribeToAttendanceFromFirebase,
  subscribeToEmployeesFromFirebase,
  clearAttendanceFromFirebase,
  clearLogbooksFromFirebase,
  clearOvertimeFromFirebase,
  clearLeavesFromFirebase,
  resetEmployeeQuotasTo12InFirebase,
  clearTransactionsFromFirebase,
  resetAllEmployeeQuotasInFirebase,
  purgeNonPpnpnFromFirebase,
  getLastFirebaseError,
  isFirebaseQuotaExceeded,
  forceFirebaseOnline,
  saveBackupSnapshotToFirebase,
  getBackupSnapshotsFromFirebase,
  deleteBackupSnapshotFromFirebase,
  isQuotaError,
  mapEmployeeToDb,
  mapEmployeeFromDb,
  mapAttendanceToDb,
  mapAttendanceFromDb,
  mapLeaveToDb,
  mapLeaveFromDb,
  mapLogbookToDb,
  mapLogbookFromDb,
  mapSettingsToDb,
  mapSettingsFromDb,
  activeFirebaseConfig,
  getDeletedEmployeesFromFirebase,
  unmarkEmployeeAsDeletedInFirebase,
  subscribeToDeletedEmployeesFromFirebase,
  db
} from './firebase';

export {
  db,
  activeFirebaseConfig,
  isFirebaseQuotaExceeded,
  isQuotaError,
  mapEmployeeToDb,
  mapEmployeeFromDb,
  mapAttendanceToDb,
  mapAttendanceFromDb,
  mapLeaveToDb,
  mapLeaveFromDb,
  mapLogbookToDb,
  mapLogbookFromDb,
  mapSettingsToDb,
  mapSettingsFromDb
};

export interface OvertimeAttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  clockIn: string | null;
  clockOut: string | null;
  clockInPhoto: string | null;
  clockOutPhoto: string | null;
  clockInLocation: { lat: number; lng: number } | null;
  clockOutLocation: { lat: number; lng: number } | null;
  clockInAddress: string | null;
  clockOutAddress: string | null;
  hours: number;
  status?: 'Pending' | 'Approved' | 'Rejected';
}

export const getLastSupabaseError = getLastFirebaseError;
export const isSupabaseQuotaExceeded = isFirebaseQuotaExceeded;
export const forceSupabaseOnline = forceFirebaseOnline;

export const checkSupabaseConnection = checkFirebaseConnection;
export const getEmployeesFromSupabase = getEmployeesFromFirebase;
export const getAttendanceFromSupabase = getAttendanceFromFirebase;
export const getLeavesFromSupabase = getLeavesFromFirebase;
export const getLogbooksFromSupabase = getLogbooksFromFirebase;
export const getSettingsFromSupabase = getSettingsFromFirebase;
export const getOvertimeFromSupabase = getOvertimeFromFirebase;

export const upsertEmployeeToSupabase = upsertEmployeeToFirebase;
export const upsertAttendanceToSupabase = upsertAttendanceToFirebase;
export const saveAttendanceEventToSupabase = saveAttendanceEventToFirebase;
export const getAttendanceDocFromSupabase = getAttendanceDocFromFirebase;
export {
  flushPendingAttendanceQueue,
  getPendingAttendanceCount,
  testFirestoreConnection,
  FIRESTORE_CONSOLE_UPGRADE_URL,
  normalizeEmployeeId,
  buildAttendanceDocId,
  type AttendanceSaveResult
};
export const deleteAttendanceFromSupabase = deleteAttendanceFromFirebase;
export const upsertLeaveToSupabase = upsertLeaveToFirebase;
export const deleteLeaveFromSupabase = deleteLeaveFromFirebase;
export const upsertLogbookToSupabase = upsertLogbookToFirebase;
export const upsertSettingsToSupabase = upsertSettingsToFirebase;
export const deleteEmployeeFromSupabase = deleteEmployeeFromFirebase;
export const upsertOvertimeToSupabase = upsertOvertimeToFirebase;
export const subscribeToAttendanceFromSupabase = subscribeToAttendanceFromFirebase;
export const subscribeToEmployeesFromSupabase = subscribeToEmployeesFromFirebase;
export const getDeletedEmployeesFromSupabase = getDeletedEmployeesFromFirebase;
export const unmarkEmployeeAsDeletedFromSupabase = unmarkEmployeeAsDeletedInFirebase;
export const subscribeToDeletedEmployeesFromSupabase = subscribeToDeletedEmployeesFromFirebase;

export const clearAttendanceFromSupabase = clearAttendanceFromFirebase;
export const clearLogbooksFromSupabase = clearLogbooksFromFirebase;
export const clearOvertimeFromSupabase = clearOvertimeFromFirebase;
export const clearLeavesFromSupabase = clearLeavesFromFirebase;
export const resetEmployeeQuotasTo12InSupabase = resetEmployeeQuotasTo12InFirebase;
export const clearTransactionsFromSupabase = clearTransactionsFromFirebase;
export const resetAllEmployeeQuotasInSupabase = resetAllEmployeeQuotasInFirebase;
export const purgeNonPpnpnFromSupabase = purgeNonPpnpnFromFirebase;

export const saveBackupSnapshotToSupabase = saveBackupSnapshotToFirebase;
export const getBackupSnapshotsFromSupabase = getBackupSnapshotsFromFirebase;
export const deleteBackupSnapshotFromSupabase = deleteBackupSnapshotFromFirebase;

export const SQL_CREATION_SCRIPT = `-- Firebase Firestore Database Inisialisasi
-- Aplikasi PPNPN telah bermigrasi penuh ke Firebase Firestore!
-- Tidak memerlukan manual SQL script, seluruh koleksi & aturan telah aktif di Firebase.`;
