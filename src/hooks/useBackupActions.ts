import { useEffect, useMemo, useRef, useState } from "react";
import { exportBackup, shareBackup, prepareShare, sharePrepared, type PreparedShare, canShareBackupFiles, importBackup, mergeBackup, restoreSnapshot, type MergeResult } from "../backup";
import { PassphraseRequiredError, WrongPassphraseError, validatePassphrase } from "../backupCrypto";
import { getPeriodStartDay, monthKeyLocal } from "../dateUtils";
import { isNativeAndroid } from "../nativeBridge";
import { getBackupEncryptPref, setBackupEncryptPref, getLastBackupAt, requestPersistence, type PersistStatus } from "../storage";
import type { ConfirmState } from "../ConfirmDialog";

export type PendingBackup = { file: File; mode: "replace" | "merge" };

function formatMergeSummary(s: MergeResult): string {
  const parts: string[] = [];
  if (s.addedTransactions) parts.push(`${s.addedTransactions} transaksi baru`);
  if (s.updatedTransactions) parts.push(`${s.updatedTransactions} transaksi diperbarui`);
  if (s.addedAccounts) parts.push(`${s.addedAccounts} rekening`);
  if (s.addedCategories) parts.push(`${s.addedCategories} kategori`);
  if (s.addedBudgets) parts.push(`${s.addedBudgets} anggaran`);
  if (s.addedRules) parts.push(`${s.addedRules} tagihan`);
  if (s.addedGoals) parts.push(`${s.addedGoals} tabungan`);
  if (s.addedDebts) parts.push(`${s.addedDebts} catatan hutang`);
  if (s.addedPayments) parts.push(`${s.addedPayments} cicilan hutang`);
  return parts.length ? `Data digabung: ${parts.join(", ")}.` : "Tidak ada data baru untuk digabungkan.";
}

interface Deps {
  page: string;
  setPageToBackup: () => void;
  setPeriodStartDayState: (d: number) => void;
  setBudgetMonth: (m: string) => void;
  setReportMonth: (m: string) => void;
  setPersist: (p: PersistStatus) => void;
  refreshAndSyncAccount: () => Promise<void>;
  flash: (text: string, action?: { label: string; run: () => void }) => void;
  clearNotice: () => void;
  setConfirmState: (state: ConfirmState | null) => void;
}

export function useBackupActions({
  page, setPageToBackup, setPeriodStartDayState, setBudgetMonth, setReportMonth,
  setPersist, refreshAndSyncAccount, flash, clearNotice, setConfirmState
}: Deps) {
  const [backupPass, setBackupPass] = useState("");
  const [backupPass2, setBackupPass2] = useState("");
  const [exportError, setExportError] = useState("");
  const [pendingRestore, setPendingRestore] = useState<PendingBackup | null>(null);
  const [restorePass, setRestorePass] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [lastBackup, setLastBackup] = useState<Date | null>(() => getLastBackupAt());
  const canShareBackup = useMemo(() => canShareBackupFiles(), []);
  const preparedShareRef = useRef<PreparedShare | null>(null);

  useEffect(() => {
    preparedShareRef.current = null;
    if (page !== "backup" || !canShareBackup || isNativeAndroid()) return;
    const encrypt = backupPass !== "" || backupPass2 !== "";
    if (encrypt && (validatePassphrase(backupPass) || backupPass !== backupPass2)) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      prepareShare(encrypt ? backupPass : undefined)
        .then(p => { if (!cancelled) preparedShareRef.current = p; })
        .catch(() => { /* gagal siap: klik berikutnya jatuh ke jalur dua-ketukan */ });
    }, 400);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [page, backupPass, backupPass2, canShareBackup]);

  function readExportPassphrase(): string | undefined | false {
    const encrypt = backupPass !== "" || backupPass2 !== "";
    if (encrypt) {
      const bad = validatePassphrase(backupPass);
      if (bad) { setExportError(bad); return false; }
      if (backupPass !== backupPass2) { setExportError("Ulangi password tidak sama."); return false; }
    }
    setExportError("");
    return encrypt ? backupPass : undefined;
  }

  async function doExport() {
    const pass = readExportPassphrase();
    if (pass === false) return;
    const encrypt = pass !== undefined;
    try {
      const at = await exportBackup(pass);
      if (!at) return;
      setLastBackup(at);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Gagal membuat backup.");
      return;
    }
    setBackupEncryptPref(encrypt);
    setBackupPass(""); setBackupPass2("");
    flash(encrypt
      ? "Backup terenkripsi diunduh. Simpan passwordnya terpisah dari file-nya; lupa password = file tidak bisa dibuka."
      : "Backup diunduh. Simpan file-nya di luar browser (flashdisk atau cloud).");
  }

  async function doShare() {
    const pass = readExportPassphrase();
    if (pass === false) return;
    const encrypt = pass !== undefined;
    let at: Date | null;
    try {
      if (isNativeAndroid()) {
        at = await shareBackup(pass);
      } else {
        const ready = preparedShareRef.current;
        const fresh = ready && ready.passphrase === (pass ?? "") && Date.now() - ready.builtAt < 120_000;
        if (fresh) {
          preparedShareRef.current = null;
          at = await sharePrepared(ready);
        } else {
          preparedShareRef.current = await prepareShare(pass);
          if (!preparedShareRef.current) throw new Error("Browser ini tidak mendukung Bagikan file. Pakai Download backup.");
          flash("File backup siap. Tekan Bagikan sekali lagi.");
          return;
        }
      }
    } catch (err) {
      clearNotice();
      setExportError(err instanceof Error ? err.message : "Gagal membagikan backup.");
      return;
    }
    if (!at) {
      clearNotice();
      return;
    }
    setLastBackup(at);
    setBackupEncryptPref(encrypt);
    setBackupPass(""); setBackupPass2("");
    flash(encrypt
      ? "Menu Bagikan selesai. Pastikan file terenkripsi benar-benar tersimpan di tujuan, dan simpan passwordnya terpisah; lupa password = file tidak bisa dibuka."
      : "Menu Bagikan selesai. Pastikan file backup benar-benar tersimpan di tujuan (mis. Drive); browser tidak bisa memastikannya.");
  }

  async function quickExport() {
    if (getBackupEncryptPref()) {
      setPageToBackup();
      flash("Backup terakhirmu terenkripsi. Isi password backup di sini, atau kosongkan untuk backup biasa.");
      return;
    }
    await doExport();
  }

  async function afterRestore(message: string, dayBefore: number) {
    const day = getPeriodStartDay();
    setPeriodStartDayState(day);
    if (day !== dayBefore) {
      const now = monthKeyLocal(new Date());
      setBudgetMonth(now);
      setReportMonth(now);
    }
    await refreshAndSyncAccount();
    flash(message, { label: "Urungkan restore", run: requestUndoRestore });
  }

  async function runUndoRestore() {
    const dayBefore = getPeriodStartDay();
    try {
      await restoreSnapshot();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal memulihkan salinan.");
      return;
    }
    await afterRestore("Data dikembalikan ke kondisi sebelum restore.", dayBefore);
  }

  function requestUndoRestore() {
    setConfirmState({
      title: "Pulihkan data sebelum restore?",
      message: "Data sekarang akan diganti dengan salinan sebelum restore. Data sekarang disimpan sebagai salinan baru. Lanjutkan?",
      confirmLabel: "Pulihkan",
      danger: true,
      onConfirm: runUndoRestore
    });
  }

  async function executeBackupFile(pending: PendingBackup, passphrase?: string) {
    const dayBefore = getPeriodStartDay();
    try {
      if (pending.mode === "merge") {
        const stats = await mergeBackup(pending.file, passphrase);
        await afterRestore(formatMergeSummary(stats), dayBefore);
      } else {
        await importBackup(pending.file, passphrase);
        await afterRestore("Backup berhasil dipulihkan.", dayBefore);
      }
    } catch (err) {
      if (err instanceof PassphraseRequiredError) {
        setRestorePass("");
        setRestoreError("");
        setPendingRestore(pending);
        return;
      }
      flash(err instanceof Error ? err.message : "Gagal membaca backup.");
    }
  }

  function restore(file?: File) {
    if (!file) return;
    setConfirmState({
      title: "Restore backup?",
      message: "Restore akan mengganti seluruh data saat ini. Salinan data sekarang disimpan otomatis dan bisa dipulihkan lewat \"Urungkan restore\", tapi itu bukan pengganti backup. Lanjutkan?",
      confirmLabel: "Pulihkan",
      danger: true,
      onConfirm: () => executeBackupFile({ file, mode: "replace" })
    });
  }

  function merge(file?: File) {
    if (!file) return;
    setConfirmState({
      title: "Gabungkan backup?",
      message: "Data baru dari file backup akan ditambahkan ke data saat ini tanpa menghapus catatan yang sudah ada. Salinan data sekarang tetap disimpan otomatis. Lanjutkan?",
      confirmLabel: "Gabungkan",
      onConfirm: () => executeBackupFile({ file, mode: "merge" })
    });
  }

  async function submitRestorePassphrase(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingRestore) return;
    const dayBefore = getPeriodStartDay();
    try {
      if (pendingRestore.mode === "merge") {
        const stats = await mergeBackup(pendingRestore.file, restorePass);
        setPendingRestore(null);
        setRestorePass("");
        await afterRestore(formatMergeSummary(stats), dayBefore);
      } else {
        await importBackup(pendingRestore.file, restorePass);
        setPendingRestore(null);
        setRestorePass("");
        await afterRestore("Backup berhasil dipulihkan.", dayBefore);
      }
    } catch (err) {
      setRestoreError(err instanceof WrongPassphraseError || err instanceof Error ? err.message : "Gagal membaca backup.");
    }
  }

  async function enablePersistence() {
    const result = await requestPersistence();
    setPersist(result);
    flash(
      result === "granted"
        ? "Penyimpanan permanen aktif."
        : result === "unsupported"
          ? "Browser ini tidak mendukung penyimpanan permanen. Andalkan backup berkala."
          : "Browser belum memberi izin. Keputusannya ada di browser, jadi tetap andalkan backup berkala."
    );
  }

  return {
    backupPass, setBackupPass, backupPass2, setBackupPass2, exportError,
    pendingRestore, setPendingRestore, restorePass, setRestorePass, restoreError,
    lastBackup, canShareBackup,
    doExport, doShare, quickExport, restore, merge, requestUndoRestore, submitRestorePassphrase, enablePersistence
  };
}
