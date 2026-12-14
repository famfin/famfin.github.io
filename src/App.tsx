import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, ArrowLeftRight, Wallet, Settings, Download, Plus, Menu, X, RefreshCw, AlertTriangle, PiggyBank, BarChart3, CalendarClock, Target, HandCoins, Tags
} from "lucide-react";
import { db, seedDatabase, formatRupiah, calculateBalances, type Account, type AccountType, type BudgetItem, type Category, type Debt, type DebtPayment, type RecurringRule, type SavingsGoal, type Transaction } from "./db";
import { exportBackup, shareBackup, prepareShare, sharePrepared, type PreparedShare, canShareBackupFiles, importBackup, restoreSnapshot, getSnapshotInfo, type SnapshotInfo } from "./backup";
import { PassphraseRequiredError, WrongPassphraseError, validatePassphrase } from "./backupCrypto";
import { PinGate } from "./PinGate";
import { todayLocal, monthKeyLocal, dateInputValue, getPeriodStartDay, setPeriodStartDay } from "./dateUtils";
import { parseTransactionInput, buildTransaction, type TransactionFormValues } from "./transactionRules";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL, parseAccountInput, archiveBlocker, restoreBlocker } from "./accountRules";
import {
  getBackupEncryptPref, setBackupEncryptPref, getLastBackupAt, backupStatus, backupBannerText,
  checkPersisted, requestPersistence, hasAskedPersistence, markPersistenceAsked, type PersistStatus
} from "./storage";
import { TransactionsPage } from "./TransactionsPage";
import { EMPTY_FILTER, type TxFilter } from "./transactionFilter";
import { DashboardPage } from "./DashboardPage";
import { AccountsPage } from "./AccountsPage";
import { initNativeAndroid, isNativeAndroid } from "./nativeBridge";
import { initWebBack } from "./webBack";
import { ModalForm } from "./ModalForm";
import { BackupPage } from "./BackupPage";
import { BudgetPage } from "./BudgetPage";
import { CategoryPage } from "./CategoryPage";
import { CATEGORY_TYPES, CATEGORY_TYPE_LABEL, MAX_CATEGORY_NAME, parseCategoryInput, sortCategories, selectableCategories, categoryUsage, usageOf, archiveBlocker as categoryArchiveBlocker, deleteBlocker as categoryDeleteBlocker, type CategoryType } from "./categoryRules";
import { saveCategory, setCategoryActive, deleteCategory, restoreCategory } from "./categoryActions";
import { ReportPage } from "./ReportPage";
import { RecurringPage, formatDateKey } from "./RecurringPage";
import { SavingsPage } from "./SavingsPage";
import { DebtPage, debtGroupLabel } from "./DebtPage";
import { DIRECTIONS, DIRECTION_LABEL, MAX_NOTE, MAX_PERSON, debtProgress, debtTotals, paymentsByDebt, parseDebtInput, parsePaymentInput, type DebtFormValues, type PaymentFormValues } from "./debtRules";
import { saveDebt, addPayment, removePayment, restorePayment, deleteDebt, restoreDebt } from "./debtActions";
import { NEW_ACCOUNT, freeAccounts, parseGoalInput, type GoalFormValues } from "./savingsRules";
import { createGoal, updateGoal, markGoalDone, reopenGoal, deleteGoal, restoreGoal } from "./savingsActions";
import { upcomingBills, canRewindSchedule, parseRuleInput, FREQUENCIES, FREQUENCY_LABEL, type RuleFormValues } from "./recurringRules";
import { payBill, undoPay, skipBill, undoSkip, saveRule, setRuleActive, deleteBillPayment, restoreBillPayment, type PayResult } from "./recurringActions";
import { BillPaymentDeleteDialog } from "./BillPaymentDeleteDialog";
import { monthTotals, buildTrend, compareCategories, periodPace } from "./reportRules";
import { buildPeriodCsv, downloadCsv } from "./reportCsv";
import { APP_NAME, SHORT_TAGLINE } from "./brand";
import { summarizeBudget, budgetAlerts, shiftMonth, monthLabel, parseLimit, type BudgetRow } from "./budgetRules";
import { PWA_OFFLINE_READY, PWA_NEED_REFRESH, type PwaRefreshDetail } from "./pwa-events";

type Page = "dashboard" | "transactions" | "budgets" | "categories" | "bills" | "savings" | "debts" | "reports" | "accounts" | "backup";
type Notice = { text: string; action?: { label: string; run: () => void } };
type BudgetForm = { categoryId: string; limit: string; editing: boolean };
/** onSaved dipanggil setelah kategori tersimpan, dipakai untuk langsung memilihnya di form yang memanggil (transaksi/anggaran/tagihan). */
type CategoryForm = { id?: string; name: string; type: CategoryType; lockType: boolean; onSaved?: (id: string) => void };
type RuleForm = RuleFormValues & { id?: string };
type GoalForm = GoalFormValues & { id?: string };
type DebtForm = DebtFormValues & { id?: string };
type PayForm = PaymentFormValues & { debtId: string };
type AccountForm = { id?: string; name: string; type: AccountType; initialBalance: string };

const money = formatRupiah;
const EMPTY_ACCOUNT_FORM: AccountForm = { name: "", type: "bank", initialBalance: "" };

function AppContent({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]); // termasuk yang di sampah
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  const [periodStartDay, setPeriodStartDayState] = useState(() => getPeriodStartDay());
  const [budgetMonth, setBudgetMonth] = useState(() => monthKeyLocal(new Date()));
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [goalForm, setGoalForm] = useState<GoalForm | null>(null);
  const [goalError, setGoalError] = useState("");
  const [savingGoalId, setSavingGoalId] = useState<string | null>(null);
  // Form tabungan dipakai dua arah: setor (ke rekening target) dan tarik (dari rekening target).
  const [savingMode, setSavingMode] = useState<"deposit" | "withdraw">("deposit");
  const [backupPass, setBackupPass] = useState("");
  const [backupPass2, setBackupPass2] = useState("");
  const [exportError, setExportError] = useState("");
  const [pendingRestore, setPendingRestore] = useState<File | null>(null);
  const [restorePass, setRestorePass] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [snapshot, setSnapshot] = useState<SnapshotInfo | null>(null);
  // Dialog pilihan saat menghapus transaksi pembayaran tagihan (hapus + mundurkan jadwal / hapus saja / batal).
  const [billDelete, setBillDelete] = useState<{ txId: string; ruleName: string; dueLabel: string } | null>(null);
  // Filter halaman Transaksi dipegang di sini supaya tidak hilang saat pindah halaman.
  const [txFilter, setTxFilter] = useState<TxFilter>(EMPTY_FILTER);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [debtPayments, setDebtPayments] = useState<DebtPayment[]>([]);
  const [debtForm, setDebtForm] = useState<DebtForm | null>(null);
  const [debtError, setDebtError] = useState("");
  const [payForm, setPayForm] = useState<PayForm | null>(null);
  const [payError, setPayError] = useState("");
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [ruleForm, setRuleForm] = useState<RuleForm | null>(null);
  const [ruleError, setRuleError] = useState("");
  const [payingRuleId, setPayingRuleId] = useState<string | null>(null);
  const [reportMonth, setReportMonth] = useState(() => monthKeyLocal(new Date()));
  const [budgetForm, setBudgetForm] = useState<BudgetForm | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  // Menu HP terbuka: halaman di belakang tidak ikut ter-scroll, Esc menutup menu.
  useEffect(() => {
    if (!mobileMenu) return;
    document.body.classList.add("menu-open");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.classList.remove("menu-open"); window.removeEventListener("keydown", onKey); };
  }, [mobileMenu]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [accountForm, setAccountForm] = useState<AccountForm | null>(null);
  const [accountError, setAccountError] = useState("");
  const [lastBackup, setLastBackup] = useState<Date | null>(() => getLastBackupAt());
  const canShareBackup = useMemo(() => canShareBackupFiles(), []);
  // File backup untuk menu Bagikan dibangun duluan di background. Web Share menolak kalau ada proses lama antara klik dan share().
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
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [persist, setPersist] = useState<PersistStatus>("not-granted");
  const [pwaUpdate, setPwaUpdate] = useState<(() => void) | null>(null);
  const [form, setForm] = useState<TransactionFormValues>({
    type: "expense", date: todayLocal(), amount: "", accountId: "", toAccountId: "",
    categoryId: "", description: ""
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [txError, setTxError] = useState("");
  const [categoryForm, setCategoryForm] = useState<CategoryForm | null>(null);
  const [categoryError, setCategoryError] = useState("");

  const flash = (text: string, action?: Notice["action"]) => setNotice({ text, action });

  // Tombol Back Android: tutup lapisan teratas (dialog/form/menu), lalu kembali ke Dashboard, baru keluar.
  const backRef = { current: (): boolean => false };
  backRef.current = () => {
    if (billDelete) { setBillDelete(null); return true; }
    if (pendingRestore) { setPendingRestore(null); return true; }
    if (showForm) { closeForm(); return true; }
    if (payForm) { setPayForm(null); return true; }
    if (goalForm) { setGoalForm(null); return true; }
    if (debtForm) { setDebtForm(null); return true; }
    if (ruleForm) { setRuleForm(null); return true; }
    if (budgetForm) { setBudgetForm(null); return true; }
    if (categoryForm) { setCategoryForm(null); return true; }
    if (accountForm) { setAccountForm(null); return true; }
    if (mobileMenu) { setMobileMenu(false); return true; }
    if (showTrash) { setShowTrash(false); return true; }
    if (page !== "dashboard") { setPage("dashboard"); return true; }
    return false;
  };
  const backHandlerRef = useRef(backRef.current);
  backHandlerRef.current = backRef.current;
  useEffect(() => initNativeAndroid(() => backHandlerRef.current()), []);
  useEffect(() => initWebBack(() => backHandlerRef.current()), []);
  /** Dari Dashboard ke Anggaran: buka periode berjalan (yang dipakai peringatan), bukan bulan lama yang tersisa di state. */
  function navigateFromDashboard(target: "bills" | "accounts" | "transactions" | "budgets") {
    if (target === "budgets") setBudgetMonth(monthKey);
    setPage(target);
  }
  function changePeriodStartDay(day: number) {
    if (!setPeriodStartDay(day)) return;
    setPeriodStartDayState(day);
    // Kunci periode berubah arti, jadi arahkan tampilan ke periode yang sedang berjalan.
    const now = monthKeyLocal(new Date());
    setBudgetMonth(now);
    setReportMonth(now);
    flash(day === 1 ? "Periode kembali ke bulan kalender (tanggal 1)." : `Periode keuangan sekarang mulai tanggal ${day} tiap bulan.`);
  }
  const periodWord = periodStartDay > 1 ? "periode ini" : "bulan ini";

  async function refresh() {
    const [a, c, t, b, rr, sg, dd, dp] = await Promise.all([
      db.accounts.toArray(), db.categories.toArray(),
      db.transactions.orderBy("date").reverse().toArray(),
      db.budgetItems.toArray(),
      db.recurringRules.toArray(),
      db.savingsGoals.toArray(),
      db.debts.toArray(),
      db.debtPayments.toArray()
    ]);
    setAccounts(a);
    setCategories(sortCategories(c));
    setTransactions(t);
    setBudgetItems(b);
    setRules(rr);
    setGoals(sg);
    setDebts(dd);
    setDebtPayments(dp);
    setSnapshot(await getSnapshotInfo());
    const active = a.filter(x => x.isActive);
    setForm(f => ({ ...f, accountId: active.some(x => x.id === f.accountId) ? f.accountId : active[0]?.id || "" }));
  }

  useEffect(() => {
    seedDatabase().then(refresh);
    checkPersisted().then(setPersist);
  }, []);

  // Data dimuat sekali lalu diperbarui oleh aksi di tab ini. Kalau aplikasi juga terbuka di tab/jendela lain (misalnya PWA + browser),
  // muat ulang saat tab ini kembali terlihat supaya tidak menampilkan data basi.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Event dari service worker (lihat pwa.ts). Update dipasang hanya kalau pengguna menekan "Muat ulang".
  useEffect(() => {
    const onReady = () => flash("Aplikasi siap dipakai offline.");
    const onRefresh = (e: Event) => {
      const update = (e as CustomEvent<PwaRefreshDetail>).detail.update;
      setPwaUpdate(() => update);
      flash("Versi baru tersedia.", { label: "Muat ulang", run: update });
    };
    window.addEventListener(PWA_OFFLINE_READY, onReady);
    window.addEventListener(PWA_NEED_REFRESH, onRefresh);
    return () => {
      window.removeEventListener(PWA_OFFLINE_READY, onReady);
      window.removeEventListener(PWA_NEED_REFRESH, onRefresh);
    };
  }, []);

  // Pindah halaman selalu mulai dari atas, supaya transisi terasa bersih (tidak nyangkut di posisi scroll halaman sebelumnya).
  useEffect(() => {
    const el = document.scrollingElement;
    if (el) el.scrollTop = 0;
  }, [page]);

  // Notifikasi hilang sendiri; yang punya tombol "Urungkan" diberi waktu lebih lama.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.action ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const live = useMemo(() => transactions.filter(t => !t.deletedAt), [transactions]);
  const trash = useMemo(
    () => transactions.filter(t => t.deletedAt).sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime()),
    [transactions]
  );
  const activeAccounts = useMemo(() => accounts.filter(a => a.isActive), [accounts]);
  const balances = useMemo(() => calculateBalances(accounts, live), [accounts, live]);
  const activeBalances = balances.filter(a => a.isActive);
  const archivedBalances = balances.filter(a => !a.isActive);
  const totalBalance = activeBalances.reduce((s, a) => s + a.balance, 0);

  const monthKey = monthKeyLocal(new Date());
  const budgetSummary = useMemo(() => summarizeBudget(budgetMonth, budgetItems, categories, live), [budgetMonth, budgetItems, categories, live, periodStartDay]);
  // Dashboard selalu menunjukkan periode berjalan, terlepas dari bulan yang sedang dibuka di halaman Anggaran.
  const dashboardBudgetAlerts = useMemo(
    () => budgetAlerts(summarizeBudget(monthKey, budgetItems, categories, live)),
    [monthKey, budgetItems, categories, live, periodStartDay]
  );
  const todayKey = todayLocal();
  const upcoming = useMemo(() => upcomingBills(rules, todayKey), [rules, todayKey]);
  const payingRule = payingRuleId ? rules.find(r => r.id === payingRuleId) : undefined;
  const savingGoal = savingGoalId ? goals.find(g => g.id === savingGoalId) : undefined;
  const withdrawing = !!savingGoal && savingMode === "withdraw";
  const debtSummary = useMemo(() => debtTotals(debts, debtPayments, todayKey), [debts, debtPayments, todayKey]);
  const payingDebt = payForm ? debts.find(d => d.id === payForm.debtId) : undefined;
  const balanceById = useMemo(() => new Map(balances.map(a => [a.id, a.balance])), [balances]);
  const reportTotals = useMemo(() => monthTotals(reportMonth, live), [reportMonth, live, periodStartDay]);
  const reportTrend = useMemo(() => buildTrend(reportMonth, 6, live), [reportMonth, live, periodStartDay]);
  const reportComparison = useMemo(() => compareCategories(reportMonth, categories, live), [reportMonth, categories, live, periodStartDay, todayKey]);
  const reportPace = useMemo(() => periodPace(reportMonth, reportTotals.income, reportTotals.expense), [reportMonth, reportTotals, periodStartDay, todayKey]);
  const expenseCategories = useMemo(() => categories.filter(c => c.type === "expense" && c.isActive), [categories]);
  const formKeepCategoryId = payingRule?.categoryId ?? (editingId ? transactions.find(x => x.id === editingId)?.categoryId : undefined);
  const ruleKeepCategoryId = ruleForm?.id ? rules.find(r => r.id === ruleForm.id)?.categoryId : undefined;
  const catUsage = useMemo(() => categoryUsage(transactions, budgetItems, rules), [transactions, budgetItems, rules]);
  const budgetedNow = new Set(budgetItems.filter(i => i.month === budgetMonth).map(i => i.categoryId));
  const addableCategories = expenseCategories.filter(c => !budgetedNow.has(c.id));
  const copyableCount = budgetItems.filter(i => i.month === shiftMonth(budgetMonth, -1) && !budgetedNow.has(i.categoryId)).length;
  const monthTransactions = live.filter(t => monthKeyLocal(t.date) === monthKey);
  const income = monthTransactions.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const expense = monthTransactions.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0);

  // Pengingat backup: hanya muncul kalau sudah ada data. Ditutup = hanya untuk sesi ini.
  const bStatus = backupStatus(lastBackup, transactions.length > 0);
  const showBanner = !bannerDismissed && bStatus.level !== "ok";

  // ---------- Transaksi ----------

  function closeForm() {
    setShowForm(false);
    setTxError("");
    if (editingId || payingRuleId || savingGoalId) { // batal/selesai edit, bayar, atau setor: kosongkan form supaya nilai lama tidak bocor ke form "tambah"
      setEditingId(null);
      setPayingRuleId(null);
      setSavingGoalId(null);
      setForm({ type: "expense", date: todayLocal(), amount: "", accountId: activeAccounts[0]?.id || "", toAccountId: "", categoryId: "", description: "" });
    }
  }

  function openEdit(id: string) {
    const t = live.find(x => x.id === id);
    if (!t) return;
    const blocked = restoreBlocker(t, accounts, "mengedit");
    if (blocked) { flash(blocked); return; }
    setTxError("");
    setSavingGoalId(null);
    setEditingId(id);
    setForm({
      type: t.type, date: dateInputValue(t.date), amount: String(t.amount), accountId: t.accountId,
      toAccountId: t.toAccountId ?? "", categoryId: t.categoryId ?? "", description: t.description
    });
    setShowForm(true);
  }

  async function submitTransaction(e: React.FormEvent) {
    e.preventDefault();
    const keepCategoryId = payingRule?.categoryId ?? (editingId ? live.find(x => x.id === editingId)?.categoryId : undefined);
    const parsed = parseTransactionInput(form, accounts, categories, keepCategoryId);
    if (!parsed.ok) { setTxError(parsed.error); return; }
    const now = new Date();

    if (payingRuleId) {
      try {
        const res = await payBill(payingRuleId, parsed.value, now);
        closeForm();
        await refresh();
        flash(`Tagihan dibayar. Jatuh tempo berikutnya ${formatDateKey(res.nextDueDate)}.`, { label: "Urungkan", run: () => undoPayment(res) });
        await askPersistenceOnce();
      } catch (err) {
        setTxError(err instanceof Error ? err.message : "Gagal membayar tagihan.");
      }
      return;
    }

    if (editingId) {
      const prev = await db.transactions.get(editingId);
      if (!prev || prev.deletedAt) { closeForm(); await refresh(); flash("Transaksi sudah tidak ada."); return; }
      const blocked = restoreBlocker(prev, await db.accounts.toArray(), "mengedit");
      if (blocked) { setTxError(blocked); return; }
      await db.transactions.put(buildTransaction(parsed.value, {
        id: prev.id, createdAt: prev.createdAt, updatedAt: now,
        // Record dibangun ulang, jadi tautan ke tagihan harus dibawa manual agar tidak hilang saat transaksi pembayaran diedit.
        recurringId: prev.recurringId, recurringDue: prev.recurringDue, recurringPrevPaidAt: prev.recurringPrevPaidAt
      }));
      closeForm();
      await refresh();
      flash("Transaksi diperbarui.", { label: "Urungkan", run: () => undoEdit(prev, now) });
      return;
    }

    if (withdrawing && savingGoal) {
      // Rekening asal terkunci di form; dicek lagi di sini supaya tidak bergantung pada tampilan.
      if (parsed.value.accountId !== savingGoal.accountId) { setTxError("Penarikan harus dari rekening target tabungan."); return; }
      const saved = balanceById.get(savingGoal.accountId) ?? 0;
      if (parsed.value.amount > saved) { setTxError(`Nominal melebihi saldo tabungan (${money(saved)}).`); return; }
    }
    await db.transactions.add(buildTransaction(parsed.value, { id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
    if (savingGoal) {
      closeForm();
      flash(withdrawing
        ? `Penarikan ${money(parsed.value.amount)} dari "${savingGoal.name}" dicatat.`
        : `Setoran ${money(parsed.value.amount)} ke "${savingGoal.name}" dicatat.`);
    } else {
      setShowForm(false);
      setTxError("");
      setForm(f => ({ ...f, amount: "", description: "", categoryId: "", toAccountId: "" }));
      flash("Transaksi berhasil disimpan.");
    }
    await refresh();

    await askPersistenceOnce();
  }

  /** Setelah ada data yang layak dilindungi, minta penyimpanan permanen — sekali saja. */
  async function askPersistenceOnce() {
    if (hasAskedPersistence()) return;
    markPersistenceAsked();
    setPersist(await requestPersistence());
  }

  /** Kembalikan isi sebelum edit — hanya kalau transaksi belum diubah/dihapus lagi sejak itu. */
  async function undoEdit(prev: Transaction, savedAt: Date) {
    const cur = await db.transactions.get(prev.id);
    if (!cur || cur.deletedAt || cur.updatedAt.getTime() !== savedAt.getTime()) {
      flash("Transaksi sudah berubah lagi, jadi edit ini tidak bisa dibatalkan.");
      return;
    }
    const blocked = restoreBlocker(prev, await db.accounts.toArray(), "mengembalikan");
    if (blocked) { flash(blocked); return; }
    await db.transactions.put(prev);
    await refresh();
    flash("Perubahan dibatalkan.");
  }

  /** Hapus transaksi. Pembayaran tagihan yang jadwalnya masih bisa dimundurkan menampilkan pilihan dulu; selain itu langsung ke sampah. */
  async function deleteTransaction(id: string) {
    const tx = await db.transactions.get(id);
    if (tx?.recurringId && !tx.deletedAt) {
      const rule = await db.recurringRules.get(tx.recurringId);
      if (canRewindSchedule(rule, tx)) {
        setBillDelete({ txId: id, ruleName: rule.name, dueLabel: formatDateKey(tx.recurringDue!) });
        return;
      }
    }
    await trashTransaction(id, false);
  }

  async function trashTransaction(id: string, rewind: boolean) {
    const linked = !!(await db.transactions.get(id))?.recurringId;
    let message = "Transaksi dipindahkan ke sampah.";
    if (linked) {
      try {
        const res = await deleteBillPayment(id, rewind);
        if (res.rewound) message = `Pembayaran "${res.ruleName}" dihapus. Jadwal tagihan dimundurkan ke ${formatDateKey(res.nextDueDate!)}.`;
        else if (rewind) message = "Transaksi dipindahkan ke sampah. Jadwal tagihan tidak dimundurkan karena sudah berjalan lebih jauh.";
      } catch (err) {
        await refresh();
        flash(err instanceof Error ? err.message : "Gagal menghapus transaksi.");
        return;
      }
    } else {
      const now = new Date();
      await db.transactions.update(id, { deletedAt: now, updatedAt: now });
    }
    await refresh();
    flash(message, { label: "Urungkan", run: () => restoreTransaction(id) });
  }

  async function chooseBillDelete(rewind: boolean) {
    const pending = billDelete;
    if (!pending) return;
    setBillDelete(null);
    await trashTransaction(pending.txId, rewind);
  }

  async function restoreTransaction(id: string) {
    const tx = await db.transactions.get(id);
    if (!tx) return;
    const blocked = restoreBlocker(tx, await db.accounts.toArray());
    if (blocked) { flash(blocked); return; }
    const res = await restoreBillPayment(id);
    await refresh();
    flash(res.readvanced
      ? `Transaksi dipulihkan. Jadwal tagihan "${res.ruleName}" dimajukan lagi ke ${formatDateKey(res.nextDueDate!)}.`
      : "Transaksi dipulihkan.");
  }

  async function purgeTransaction(id: string) {
    if (!confirm("Hapus permanen transaksi ini? Tindakan ini tidak bisa dibatalkan.")) return;
    await db.transactions.delete(id);
    await refresh();
    flash("Transaksi dihapus permanen.");
  }

  async function emptyTrash() {
    if (trash.length === 0) return;
    if (!confirm(`Hapus permanen ${trash.length} transaksi di sampah? Tindakan ini tidak bisa dibatalkan.`)) return;
    await db.transactions.bulkDelete(trash.map(t => t.id));
    await refresh();
    flash("Sampah dikosongkan.");
  }

  // ---------- Rekening ----------

  function openAccountForm(initial: AccountForm) {
    setAccountError("");
    setAccountForm(initial);
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accountForm) return;
    const parsed = parseAccountInput(accountForm, accounts, accountForm.id);
    if (!parsed.ok) { setAccountError(parsed.error); return; }
    if (accountForm.id) {
      await db.accounts.update(accountForm.id, parsed.value);
      flash("Rekening diperbarui.");
    } else {
      await db.accounts.add({ id: crypto.randomUUID(), ...parsed.value, isActive: true, createdAt: new Date() });
      flash("Rekening ditambahkan.");
    }
    setAccountForm(null);
    await refresh();
  }

  async function archiveAccount(a: Account & { balance: number }) {
    const blocked = archiveBlocker(a, accounts, goals);
    if (blocked) { flash(blocked); return; }
    await db.accounts.update(a.id, { isActive: false });
    await refresh();
    flash(`Rekening "${a.name}" diarsipkan.`, { label: "Urungkan", run: () => unarchiveAccount(a.id) });
  }

  async function unarchiveAccount(id: string) {
    await db.accounts.update(id, { isActive: true });
    await refresh();
    flash("Rekening diaktifkan kembali.");
  }

  // ---------- Anggaran ----------

  function openBudgetForm(f: BudgetForm) {
    setBudgetError("");
    setBudgetForm(f);
  }

  async function saveBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!budgetForm) return;
    const limit = parseLimit(budgetForm.limit);
    if (!limit.ok) { setBudgetError(limit.error); return; }
    const category = categories.find(c => c.id === budgetForm.categoryId && c.type === "expense" && (c.isActive || budgetForm.editing));
    if (!category) { setBudgetError("Pilih kategori pengeluaran."); return; }

    const existing = await db.budgetItems.where("[month+categoryId]").equals([budgetMonth, category.id]).first();
    if (existing && !budgetForm.editing) { setBudgetError("Kategori ini sudah punya anggaran bulan ini."); return; }
    await db.budgetItems.put({ id: existing?.id ?? crypto.randomUUID(), month: budgetMonth, categoryId: category.id, limit: limit.value });
    setBudgetForm(null);
    await refresh();
    flash(existing ? "Anggaran diperbarui." : "Anggaran ditambahkan.");
  }

  async function removeBudget(row: BudgetRow) {
    const item = budgetItems.find(i => i.id === row.itemId);
    if (!item) return;
    await db.budgetItems.delete(item.id);
    await refresh();
    flash(`Anggaran "${row.categoryName}" dihapus.`, { label: "Urungkan", run: () => restoreBudget(item) });
  }

  async function restoreBudget(item: BudgetItem) {
    const clash = await db.budgetItems.where("[month+categoryId]").equals([item.month, item.categoryId]).first();
    if (clash) { flash("Kategori itu sudah punya anggaran baru, jadi tidak bisa dikembalikan."); return; }
    await db.budgetItems.put(item);
    await refresh();
    flash("Anggaran dikembalikan.");
  }

  /** Salin anggaran bulan lalu; hanya kategori yang BELUM punya anggaran bulan ini (tidak menimpa). */
  async function copyPreviousBudget() {
    const prev = shiftMonth(budgetMonth, -1);
    const all = await db.budgetItems.toArray();
    const have = new Set(all.filter(i => i.month === budgetMonth).map(i => i.categoryId));
    const toAdd = all.filter(i => i.month === prev && !have.has(i.categoryId));
    if (toAdd.length === 0) { flash("Tidak ada anggaran yang perlu disalin."); return; }
    await db.budgetItems.bulkAdd(toAdd.map(i => ({ id: crypto.randomUUID(), month: budgetMonth, categoryId: i.categoryId, limit: i.limit })));
    await refresh();
    flash(`${toAdd.length} anggaran disalin dari ${monthLabel(prev)}.`);
  }

  // ---------- Kategori ----------

  function openCategoryForm(f: CategoryForm) {
    setCategoryError("");
    setCategoryForm(f);
  }

  async function submitCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryForm) return;
    // Baca ulang dari database: daftar di state bisa basi kalau app terbuka di tab lain.
    const parsed = parseCategoryInput(categoryForm, await db.categories.toArray(), categoryForm.id);
    if (!parsed.ok) { setCategoryError(parsed.error); return; }
    let id: string;
    try {
      id = await saveCategory(parsed.value, categoryForm.id);
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : "Gagal menyimpan kategori.");
      return;
    }
    const { onSaved } = categoryForm;
    const renamed = !!categoryForm.id;
    setCategoryForm(null);
    await refresh();
    onSaved?.(id);
    flash(renamed ? "Kategori diperbarui." : `Kategori "${parsed.value.name}" ditambahkan.`);
  }

  async function archiveCategory(c: Category) {
    const blocked = categoryArchiveBlocker(c, categories);
    if (blocked) { flash(blocked); return; }
    await setCategoryActive(c.id, false);
    await refresh();
    flash(`Kategori "${c.name}" diarsipkan. Riwayatnya tetap tersimpan.`, { label: "Urungkan", run: () => unarchiveCategory(c.id) });
  }

  async function unarchiveCategory(id: string) {
    await setCategoryActive(id, true);
    await refresh();
    flash("Kategori diaktifkan kembali.");
  }

  async function removeCategory(c: Category) {
    const blocked = categoryDeleteBlocker(c, categories, usageOf(catUsage, c.id));
    if (blocked) { flash(blocked); return; }
    try {
      const gone = await deleteCategory(c.id);
      await refresh();
      flash(`Kategori "${gone.name}" dihapus.`, { label: "Urungkan", run: async () => { await restoreCategory(gone); await refresh(); flash("Kategori dikembalikan."); } });
    } catch (err) {
      await refresh();
      flash(err instanceof Error ? err.message : "Gagal menghapus kategori.");
    }
  }

  // ---------- Tagihan rutin ----------

  function openRuleForm(r?: RecurringRule) {
    setRuleError("");
    setRuleForm(r
      ? { id: r.id, name: r.name, amount: String(r.amount), categoryId: r.categoryId,
          accountId: activeAccounts.some(a => a.id === r.accountId) ? r.accountId : activeAccounts[0]?.id ?? "",
          frequency: r.frequency, dueDate: r.nextDueDate }
      : { name: "", amount: "", categoryId: expenseCategories[0]?.id ?? "", accountId: activeAccounts[0]?.id ?? "", frequency: "monthly", dueDate: todayKey });
  }

  async function submitRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleForm) return;
    const parsed = parseRuleInput(ruleForm, accounts, categories, ruleForm.id ? rules.find(r => r.id === ruleForm.id)?.categoryId : undefined);
    if (!parsed.ok) { setRuleError(parsed.error); return; }
    const existing = ruleForm.id ? await db.recurringRules.get(ruleForm.id) : undefined;
    if (ruleForm.id && !existing) { setRuleError("Tagihan ini sudah tidak ada."); return; }
    await saveRule(parsed.value, existing);
    setRuleForm(null);
    await refresh();
    flash(existing ? "Tagihan diperbarui." : "Tagihan ditambahkan.");
  }

  function openPay(r: RecurringRule) {
    setEditingId(null);
    setSavingGoalId(null);
    setTxError("");
    setPayingRuleId(r.id);
    setForm({
      type: "expense", date: todayKey, amount: String(r.amount),
      accountId: activeAccounts.some(a => a.id === r.accountId) ? r.accountId : activeAccounts[0]?.id ?? "",
      toAccountId: "", categoryId: r.categoryId, description: r.name
    });
    setShowForm(true);
  }

  async function undoPayment(res: PayResult) {
    const r = await undoPay(res);
    await refresh();
    flash(r.ok ? "Pembayaran dibatalkan." : r.error);
  }

  async function skipRule(r: RecurringRule) {
    try {
      const res = await skipBill(r.id);
      await refresh();
      flash(`"${r.name}" dilewati. Jatuh tempo berikutnya ${formatDateKey(res.nextDueDate)}.`, {
        label: "Urungkan",
        run: async () => { const u = await undoSkip(res); await refresh(); flash(u.ok ? "Dibatalkan." : u.error); }
      });
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal melewati tagihan.");
    }
  }

  async function toggleRule(r: RecurringRule) {
    try {
      await setRuleActive(r.id, !r.isActive, todayKey);
      await refresh();
      flash(r.isActive ? `"${r.name}" dijeda.` : `"${r.name}" diaktifkan kembali.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal mengubah tagihan.");
    }
  }

  async function deleteRule(r: RecurringRule) {
    await db.recurringRules.delete(r.id);
    await refresh();
    flash(`Tagihan "${r.name}" dihapus. Transaksi yang sudah dicatat tidak ikut terhapus.`, {
      label: "Urungkan",
      run: async () => { await db.recurringRules.put(r); await refresh(); flash("Tagihan dikembalikan."); }
    });
  }

  // ---------- Tabungan ----------

  function openGoalForm(g?: SavingsGoal) {
    setGoalError("");
    setGoalForm(g
      ? { id: g.id, name: g.name, targetAmount: String(g.targetAmount), accountId: g.accountId, targetDate: g.targetDate ?? "" }
      : { name: "", targetAmount: "", accountId: NEW_ACCOUNT, targetDate: "" });
  }

  async function submitGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!goalForm) return;
    const existing = goalForm.id ? goals.find(g => g.id === goalForm.id) : undefined;
    const parsed = parseGoalInput(goalForm, accounts, goals, todayKey, existing);
    if (!parsed.ok) { setGoalError(parsed.error); return; }

    let newAccount;
    if (parsed.value.accountId === NEW_ACCOUNT) {
      const acc = parseAccountInput({ name: parsed.value.name, type: "bank", initialBalance: "" }, accounts);
      if (!acc.ok) { setGoalError(`${acc.error} Pilih rekening yang sudah ada atau ubah nama target.`); return; }
      newAccount = acc.value;
    }
    try {
      if (existing) await updateGoal(existing, parsed.value, newAccount);
      else await createGoal(parsed.value, newAccount);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : "Gagal menyimpan target.");
      return;
    }
    setGoalForm(null);
    await refresh();
    flash(existing ? "Target diperbarui." : newAccount ? `Target ditambahkan, rekening "${newAccount.name}" dibuat.` : "Target ditambahkan.");
  }

  function openDeposit(g: SavingsGoal) {
    const source = activeAccounts.find(a => a.id !== g.accountId);
    if (!source) { flash("Belum ada rekening sumber dana selain rekening target ini. Tambahkan rekening dulu di halaman Rekening."); return; }
    setEditingId(null);
    setPayingRuleId(null);
    setTxError("");
    setSavingGoalId(g.id);
    setSavingMode("deposit");
    setForm({ type: "transfer", date: todayKey, amount: "", accountId: source.id, toAccountId: g.accountId, categoryId: "", description: `Setoran ${g.name}` });
    setShowForm(true);
  }

  /** Tarik dari tabungan = transfer KELUAR dari rekening target. Rekening asal terkunci; tujuan dipilih. */
  function openWithdraw(g: SavingsGoal) {
    const saved = balanceById.get(g.accountId) ?? 0;
    if (saved <= 0) { flash(`Saldo "${g.name}" masih nol, belum ada yang bisa ditarik.`); return; }
    const dest = activeAccounts.find(a => a.id !== g.accountId);
    if (!dest) { flash("Belum ada rekening tujuan selain rekening target ini. Tambahkan rekening dulu di halaman Rekening."); return; }
    setEditingId(null);
    setPayingRuleId(null);
    setTxError("");
    setSavingGoalId(g.id);
    setSavingMode("withdraw");
    setForm({ type: "transfer", date: todayKey, amount: "", accountId: g.accountId, toAccountId: dest.id, categoryId: "", description: `Penarikan ${g.name}` });
    setShowForm(true);
  }

  async function finishGoal(g: SavingsGoal) {
    const r = await markGoalDone(g.id);
    await refresh();
    flash(r.ok ? `Target "${g.name}" ditandai selesai. Rekeningnya bisa dipakai target lain.` : r.error, r.ok ? { label: "Urungkan", run: () => reopen(g) } : undefined);
  }

  async function reopen(g: SavingsGoal) {
    const r = await reopenGoal(g.id);
    await refresh();
    flash(r.ok ? `Target "${g.name}" dibuka kembali.` : r.error);
  }

  async function removeGoal(g: SavingsGoal) {
    await deleteGoal(g.id);
    await refresh();
    flash(`Target "${g.name}" dihapus. Rekening dan transaksinya tidak ikut terhapus.`, {
      label: "Urungkan",
      run: async () => { const r = await restoreGoal(g); await refresh(); flash(r.ok ? "Target dikembalikan." : r.error); }
    });
  }

  // ---------- Hutang & piutang ----------

  function openDebtForm(d?: Debt) {
    setDebtError("");
    setDebtForm(d
      ? { id: d.id, direction: d.direction, person: d.person, amount: String(d.principal), startDate: d.startDate, dueDate: d.dueDate ?? "", note: d.note }
      : { direction: "owe", person: "", amount: "", startDate: todayKey, dueDate: "", note: "" });
  }

  async function submitDebt(e: React.FormEvent) {
    e.preventDefault();
    if (!debtForm) return;
    const existing = debtForm.id ? debts.find(d => d.id === debtForm.id) : undefined;
    const paid = existing ? (paymentsByDebt(debtPayments).get(existing.id) ?? []).reduce((s, p) => s + p.amount, 0) : 0;
    const parsed = parseDebtInput(debtForm, paid);
    if (!parsed.ok) { setDebtError(parsed.error); return; }
    try {
      await saveDebt(parsed.value, existing?.id);
    } catch (err) {
      setDebtError(err instanceof Error ? err.message : "Gagal menyimpan catatan.");
      return;
    }
    setDebtForm(null);
    await refresh();
    flash(existing ? "Catatan diperbarui." : "Catatan ditambahkan.");
    await askPersistenceOnce();
  }

  function openPayForm(d: Debt) {
    const pr = debtProgress(d, paymentsByDebt(debtPayments).get(d.id) ?? [], todayKey);
    if (pr.settled) { flash("Catatan ini sudah lunas."); return; }
    setPayError("");
    setPayForm({ debtId: d.id, amount: "", date: todayKey < d.startDate ? d.startDate : todayKey, note: "" });
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payForm || !payingDebt) return;
    const remaining = debtProgress(payingDebt, paymentsByDebt(debtPayments).get(payingDebt.id) ?? [], todayKey).remaining;
    const parsed = parsePaymentInput(payForm, payingDebt, remaining);
    if (!parsed.ok) { setPayError(parsed.error); return; }
    let payment: DebtPayment;
    try {
      payment = await addPayment(payingDebt.id, parsed.value);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Gagal mencatat pembayaran.");
      return;
    }
    setPayForm(null);
    await refresh();
    const left = remaining - parsed.value.amount;
    flash(
      left === 0 ? `Lunas! ${debtGroupLabel(payingDebt)} sudah selesai.` : `Pembayaran ${money(parsed.value.amount)} dicatat. Sisa ${money(left)}.`,
      { label: "Urungkan", run: () => undoDebtPayment(payment) }
    );
    await askPersistenceOnce();
  }

  async function undoDebtPayment(payment: DebtPayment) {
    await removePayment(payment.id);
    await refresh();
    flash("Pembayaran dibatalkan.");
  }

  async function deletePaymentRow(payment: DebtPayment) {
    await removePayment(payment.id);
    await refresh();
    flash("Pembayaran dihapus.", {
      label: "Urungkan",
      run: async () => { const r = await restorePayment(payment); await refresh(); flash(r.ok ? "Pembayaran dikembalikan." : r.error); }
    });
  }

  async function removeDebt(d: Debt) {
    const deleted = await deleteDebt(d.id);
    await refresh();
    if (!deleted) { flash("Catatan ini sudah tidak ada."); return; }
    flash(`${debtGroupLabel(d)} dihapus beserta riwayat pembayarannya.`, {
      label: "Urungkan",
      run: async () => { const r = await restoreDebt(deleted); await refresh(); flash(r.ok ? "Catatan dikembalikan." : r.error); }
    });
  }

  // ---------- Backup ----------

  /** Password untuk export/bagikan: `undefined` = tanpa enkripsi, string = dienkripsi, `false` = isian tidak valid (error sudah ditampilkan). */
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
      if (!at) return; // menu Simpan ditutup tanpa memilih tujuan (Android): bukan backup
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

  /** Bagikan lewat menu share sistem. Kalau menu ditutup tanpa memilih tujuan, tidak dihitung sebagai backup dan isian tetap. */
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
          // Tidak ada await sebelum ini: share() harus terpanggil langsung di dalam klik.
          preparedShareRef.current = null;
          at = await sharePrepared(ready);
        } else {
          // Belum siap (mis. enkripsi masih jalan): bangun sekarang, lalu minta tekan sekali lagi.
          preparedShareRef.current = await prepareShare(pass);
          if (!preparedShareRef.current) throw new Error("Browser ini tidak mendukung Bagikan file. Pakai Download backup.");
          flash("File backup siap. Tekan Bagikan sekali lagi.");
          return;
        }
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Gagal membagikan backup.");
      return;
    }
    if (!at) return;
    setLastBackup(at);
    setBackupEncryptPref(encrypt);
    setBackupPass(""); setBackupPass2("");
    flash(encrypt
      ? "Menu Bagikan selesai. Pastikan file terenkripsi benar-benar tersimpan di tujuan, dan simpan passwordnya terpisah; lupa password = file tidak bisa dibuka."
      : "Menu Bagikan selesai. Pastikan file backup benar-benar tersimpan di tujuan (mis. Drive); browser tidak bisa memastikannya.");
  }

  // Tombol cepat di banner. Kalau backup terakhir dienkripsi, jangan diam-diam membuat file polos: arahkan ke halaman Backup.
  async function quickExport() {
    if (getBackupEncryptPref()) {
      setPage("backup");
      flash("Backup terakhirmu terenkripsi. Isi password backup di sini, atau kosongkan untuk backup biasa.");
      return;
    }
    await doExport();
  }

  /** Setelah data diganti (restore / urungkan): sinkronkan pengaturan periode yang mungkin ikut berubah, lalu muat ulang. */
  async function afterRestore(message: string, dayBefore: number) {
    // dayBefore dibaca tepat sebelum operasi, bukan dari state: aksi "Urungkan" menyimpan closure lama.
    const day = getPeriodStartDay();
    setPeriodStartDayState(day);
    if (day !== dayBefore) {
      const now = monthKeyLocal(new Date());
      setBudgetMonth(now);
      setReportMonth(now);
    }
    await refresh();
    flash(message, { label: "Urungkan restore", run: undoRestore });
  }

  /** Kembali ke data sebelum restore terakhir. Bisa dibalik lagi karena data sekarang disimpan sebagai salinan baru. */
  async function undoRestore() {
    const dayBefore = getPeriodStartDay();
    try {
      await restoreSnapshot();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal memulihkan salinan.");
      return;
    }
    await afterRestore("Data dikembalikan ke kondisi sebelum restore.", dayBefore);
  }

  async function restore(file?: File) {
    if (!file) return;
    if (!confirm("Restore akan mengganti seluruh data saat ini. Salinan data sekarang disimpan otomatis dan bisa dipulihkan lewat \"Urungkan restore\", tapi itu bukan pengganti backup. Lanjutkan?")) return;
    const dayBefore = getPeriodStartDay();
    try {
      await importBackup(file);
      await afterRestore("Backup berhasil dipulihkan.", dayBefore);
    } catch (err) {
      if (err instanceof PassphraseRequiredError) { setRestorePass(""); setRestoreError(""); setPendingRestore(file); return; }
      flash(err instanceof Error ? err.message : "Gagal membaca backup.");
    }
  }

  async function submitRestorePassphrase(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingRestore) return;
    const dayBefore = getPeriodStartDay();
    try {
      await importBackup(pendingRestore, restorePass);
    } catch (err) {
      setRestoreError(err instanceof WrongPassphraseError || err instanceof Error ? err.message : "Gagal membaca backup.");
      return;
    }
    setPendingRestore(null); setRestorePass("");
    await afterRestore("Backup berhasil dipulihkan.", dayBefore);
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

  const nav = [
    { id: "dashboard" as Page, label: "Dashboard", icon: LayoutDashboard },
    { id: "transactions" as Page, label: "Transaksi", icon: ArrowLeftRight },
    { id: "budgets" as Page, label: "Anggaran", icon: PiggyBank },
    { id: "categories" as Page, label: "Kategori", icon: Tags },
    { id: "bills" as Page, label: "Tagihan", icon: CalendarClock, badge: upcoming.length, badgeLabel: "tagihan perlu perhatian" },
    { id: "savings" as Page, label: "Tabungan", icon: Target },
    { id: "debts" as Page, label: "Hutang", icon: HandCoins, badge: debtSummary.attention, badgeLabel: "hutang atau piutang perlu perhatian" },
    { id: "reports" as Page, label: "Laporan", icon: BarChart3 },
    { id: "accounts" as Page, label: "Rekening", icon: Wallet },
    { id: "backup" as Page, label: "Backup & Restore", icon: Settings }
  ];

  return (
    <div className="app-shell">
      <div className={`sidebar-scrim ${mobileMenu ? "open" : ""}`} onClick={() => setMobileMenu(false)} aria-hidden="true" />
      <aside className={`sidebar ${mobileMenu ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-icon"><Wallet size={21} /></div>
          <div><strong>{APP_NAME}</strong><small>{SHORT_TAGLINE}</small></div>
          <button className="mobile-close" aria-label="Tutup menu" onClick={() => setMobileMenu(false)}><X /></button>
        </div>
        <div className="nav-label">MENU UTAMA</div>
        {nav.map(item => {
          const Icon = item.icon;
          return (
            <button key={item.id} className={`nav-item ${page === item.id ? "active" : ""}`} onClick={() => { setPage(item.id); setMobileMenu(false); }}>
              <Icon size={18} />{item.label}
              {"badge" in item && item.badge ? <span className="nav-badge" aria-label={`${item.badge} ${item.badgeLabel}`}>{item.badge}</span> : null}
            </button>
          );
        })}
        {pwaUpdate && <button className="update-button" onClick={pwaUpdate}><RefreshCw size={14} /> Versi baru tersedia · Muat ulang</button>}
        <div className="sidebar-note"><span className="status-dot" /> Data tersimpan di perangkat ini</div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="menu-button" aria-label="Buka menu" onClick={() => setMobileMenu(true)}><Menu /></button>
          <div><div className="eyebrow">PERSONAL FINANCE</div><h1 key={page} className="page-title">{nav.find(n => n.id === page)?.label}</h1></div>
          <button className="primary-button top-add" onClick={() => setShowForm(true)}><Plus size={17} /> Catat transaksi</button>
        </header>

        {showBanner && (
          <div className="backup-banner" role="alert">
            <AlertTriangle size={17} />
            <span>{backupBannerText(bStatus)}</span>
            <button className="primary-button small" onClick={quickExport}><Download size={14} /> Backup sekarang</button>
            <button className="icon-button" aria-label="Tutup pengingat" onClick={() => setBannerDismissed(true)}><X size={15} /></button>
          </div>
        )}

        {notice && (
          <div className="notice" role="status">
            <span>{notice.text}</span>
            {notice.action && (
              <button className="notice-action" onClick={() => { const run = notice.action!.run; setNotice(null); run(); }}>
                {notice.action.label}
              </button>
            )}
            <button aria-label="Tutup notifikasi" onClick={() => setNotice(null)}><X size={15} /></button>
          </div>
        )}

        {page === "dashboard" && (
          <DashboardPage
            totalBalance={totalBalance}
            income={income}
            expense={expense}
            periodWord={periodWord}
            activeBalances={activeBalances}
            upcoming={upcoming}
            alerts={dashboardBudgetAlerts}
            live={live}
            accounts={accounts}
            categories={categories}
            onNavigate={navigateFromDashboard}
            onPay={openPay}
          />
        )}

        {page === "transactions" && (
          <TransactionsPage
            filter={txFilter}
            onFilterChange={setTxFilter}
            live={live}
            trash={trash}
            accounts={accounts}
            categories={categories}
            showTrash={showTrash}
            periodKey={monthKey}
            periodLabel={periodStartDay > 1 ? "Periode ini" : "Bulan ini"}
            onShowTrash={setShowTrash}
            onAdd={() => setShowForm(true)}
            onEdit={openEdit}
            onDelete={deleteTransaction}
            onRestore={restoreTransaction}
            onPurge={purgeTransaction}
            onEmptyTrash={emptyTrash}
          />
        )}

        {page === "budgets" && (
          <BudgetPage
            month={budgetMonth}
            isCurrentMonth={budgetMonth === monthKey}
            summary={budgetSummary}
            copyableCount={copyableCount}
            canAdd={addableCategories.length > 0}
            onShiftMonth={d => setBudgetMonth(m => shiftMonth(m, d))}
            onGoCurrent={() => setBudgetMonth(monthKey)}
            onAdd={() => openBudgetForm({ categoryId: addableCategories[0]?.id ?? "", limit: "", editing: false })}
            onEdit={r => openBudgetForm({ categoryId: r.categoryId, limit: String(r.limit), editing: true })}
            onRemove={removeBudget}
            onSetUnbudgeted={id => openBudgetForm({ categoryId: id, limit: "", editing: false })}
            onCopyPrevious={copyPreviousBudget}
          />
        )}

        {page === "categories" && (
          <CategoryPage
            categories={categories}
            usage={catUsage}
            onAdd={type => openCategoryForm({ name: "", type, lockType: false })}
            onRename={c => openCategoryForm({ id: c.id, name: c.name, type: c.type, lockType: true })}
            onArchive={archiveCategory}
            onUnarchive={c => unarchiveCategory(c.id)}
            onDelete={removeCategory}
          />
        )}

        {page === "bills" && (
          <RecurringPage
            rules={rules}
            categories={categories}
            accounts={accounts}
            today={todayKey}
            onAdd={() => openRuleForm()}
            onEdit={openRuleForm}
            onPay={openPay}
            onSkip={skipRule}
            onToggle={toggleRule}
            onDelete={deleteRule}
          />
        )}

        {page === "savings" && (
          <SavingsPage
            goals={goals}
            accounts={accounts}
            balances={balanceById}
            today={todayKey}
            onAdd={() => openGoalForm()}
            onEdit={openGoalForm}
            onDeposit={openDeposit}
            onWithdraw={openWithdraw}
            onDone={finishGoal}
            onReopen={reopen}
            onDelete={removeGoal}
          />
        )}

        {page === "debts" && (
          <DebtPage
            debts={debts}
            payments={debtPayments}
            today={todayKey}
            onAdd={() => openDebtForm()}
            onEdit={openDebtForm}
            onPay={openPayForm}
            onDelete={removeDebt}
            onDeletePayment={deletePaymentRow}
          />
        )}

        {page === "reports" && (
          <ReportPage
            month={reportMonth}
            isCurrentMonth={reportMonth === monthKey}
            totals={reportTotals}
            trend={reportTrend}
            comparison={reportComparison}
            pace={reportPace}
            transactions={live}
            accounts={accounts}
            hasAnyData={live.length > 0}
            onEditTransaction={openEdit}
            onExportCsv={async () => {
              try {
                if (await downloadCsv(`famfin-laporan-${reportMonth}.csv`, buildPeriodCsv(reportMonth, categories, accounts, live))) flash(`Laporan ${monthLabel(reportMonth)} diunduh sebagai CSV.`);
              } catch { flash("Gagal menyimpan CSV. Coba lagi."); }
            }}
            onShiftMonth={d => setReportMonth(m => shiftMonth(m, d))}
            onGoCurrent={() => setReportMonth(monthKey)}
          />
        )}

        {page === "accounts" && (
          <AccountsPage
            activeBalances={activeBalances}
            archivedBalances={archivedBalances}
            onAdd={() => openAccountForm(EMPTY_ACCOUNT_FORM)}
            onEdit={a => openAccountForm({ id: a.id, name: a.name, type: a.type, initialBalance: String(a.initialBalance) })}
            onArchive={archiveAccount}
            onUnarchive={unarchiveAccount}
          />
        )}

        {page === "backup" && (
          <BackupPage
            backupPass={backupPass}
            setBackupPass={setBackupPass}
            backupPass2={backupPass2}
            setBackupPass2={setBackupPass2}
            exportError={exportError}
            onExport={doExport}
            canShare={canShareBackup}
            onShare={doShare}
            onRestore={restore}
            snapshot={snapshot}
            onUndoRestore={undoRestore}
            bStatus={bStatus}
            lastBackup={lastBackup}
            persist={persist}
            onEnablePersistence={enablePersistence}
            periodStartDay={periodStartDay}
            monthKey={monthKey}
            onChangePeriodStartDay={changePeriodStartDay}
            flash={flash}
          />
        )}

      </main>

      {billDelete && (
        <BillPaymentDeleteDialog
          ruleName={billDelete.ruleName}
          dueLabel={billDelete.dueLabel}
          onRewind={() => void chooseBillDelete(true)}
          onKeepSchedule={() => void chooseBillDelete(false)}
          onCancel={() => setBillDelete(null)}
        />
      )}

      {showForm && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) closeForm(); }}>
          <form className="modal" onSubmit={submitTransaction} aria-label={savingGoal ? (withdrawing ? "Tarik dari tabungan" : "Setor ke tabungan") : payingRule ? "Bayar tagihan" : editingId ? "Edit transaksi" : "Catat transaksi"}>
            <div className="modal-header">
              <div>
                <h2>{savingGoal ? (withdrawing ? "Tarik dari tabungan" : "Setor ke tabungan") : payingRule ? "Bayar tagihan" : editingId ? "Edit transaksi" : "Catat transaksi"}</h2>
                <p>{savingGoal ? (withdrawing ? `${savingGoal.name} · transfer dari rekening target` : `${savingGoal.name} · transfer ke rekening target`) : payingRule ? `${payingRule.name} · jatuh tempo ${formatDateKey(payingRule.nextDueDate)}` : editingId ? "Ubah detail transaksi ini." : "Masukkan aktivitas keuangan baru."}</p>
              </div>
              <button type="button" className="icon-button" aria-label="Tutup" onClick={closeForm}><X /></button>
            </div>
            {txError && <div className="form-error" role="alert">{txError}</div>}
            {!payingRule && !savingGoal && <div className="type-switch">
              {(["expense", "income", "transfer"] as const).map(type => (
                <button type="button" key={type} className={form.type === type ? `selected ${type}` : ""} onClick={() => setForm(f => ({ ...f, type, categoryId: "", toAccountId: "" }))}>
                  {type === "expense" ? "Pengeluaran" : type === "income" ? "Pemasukan" : "Transfer"}
                </button>
              ))}
            </div>}
            <label className="field"><span>Nominal (Rp)</span><input required type="number" min="1" step="1" placeholder="Contoh: 50000" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} /></label>
            <label className="field"><span>Tanggal</span><input required type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></label>
            <label className="field"><span>{form.type === "transfer" ? "Rekening asal" : "Rekening"}</span>
              <select required disabled={withdrawing} value={form.accountId} onChange={e => setForm(f => ({ ...f, accountId: e.target.value }))}>
                {activeAccounts.filter(a => !savingGoal || (withdrawing ? a.id === savingGoal.accountId : a.id !== savingGoal.accountId)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            {form.type === "transfer" ? (
              <label className="field"><span>Rekening tujuan</span>
                <select required disabled={!!savingGoal && !withdrawing} value={form.toAccountId} onChange={e => setForm(f => ({ ...f, toAccountId: e.target.value }))}>
                  <option value="">Pilih rekening</option>
                  {activeAccounts.filter(a => a.id !== form.accountId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            ) : (
              <>
              <label className="field"><span>Kategori</span>
                <select required value={form.categoryId} onChange={e => setForm(f => ({ ...f, categoryId: e.target.value }))}>
                  <option value="">Pilih kategori</option>
                  {selectableCategories(categories, form.type as CategoryType, formKeepCategoryId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
                {!payingRule && <button type="button" className="text-button inline-add" onClick={() => openCategoryForm({ name: "", type: form.type as CategoryType, lockType: true, onSaved: id => setForm(f => ({ ...f, categoryId: id })) })}>+ Kategori baru</button>}
              </>
            )}
            <label className="field"><span>Keterangan</span><input value={form.description} placeholder="Contoh: Belanja mingguan" onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></label>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeForm}>Batal</button>
              <button className="primary-button" type="submit">{savingGoal ? (withdrawing ? "Tarik" : "Setor") : payingRule ? "Bayar & catat" : editingId ? "Simpan perubahan" : "Simpan transaksi"}</button>
            </div>
          </form>
        </div>
      )}

      {goalForm && (
        <ModalForm
          label={goalForm.id ? "Ubah target" : "Tambah target"}
          title={goalForm.id ? "Ubah target" : "Tambah target"}
          subtitle={<>Progres dari saldo rekening terhubung.</>}
          error={goalError}
          submitLabel={goalForm.id ? "Simpan perubahan" : "Tambah target"}
          onSubmit={submitGoal}
          onClose={() => setGoalForm(null)}
        >
          <label className="field"><span>Nama target</span><input autoFocus maxLength={40} placeholder="Contoh: Dana darurat" value={goalForm.name} onChange={e => setGoalForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <label className="field"><span>Target (Rp)</span><input type="number" min="1" step="1" placeholder="Contoh: 10000000" value={goalForm.targetAmount} onChange={e => setGoalForm(f => f && ({ ...f, targetAmount: e.target.value }))} /></label>
          <label className="field"><span>Rekening tabungan</span>
            <select value={goalForm.accountId} onChange={e => setGoalForm(f => f && ({ ...f, accountId: e.target.value }))}>
              <option value={NEW_ACCOUNT}>+ Buat rekening baru untuk target ini</option>
              {freeAccounts(accounts, goals, goalForm.id).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <p className="muted small-text">Satu rekening per target; saldonya dihitung sebagai tabungan.</p>
          <label className="field"><span>Tanggal target (opsional)</span><input type="date" value={goalForm.targetDate} onChange={e => setGoalForm(f => f && ({ ...f, targetDate: e.target.value }))} /></label>
        </ModalForm>
      )}

      {pendingRestore && (
        <ModalForm
          label="Password backup"
          title={<>Backup terenkripsi</>}
          subtitle={<>Masukkan password saat backup dibuat.</>}
          error={restoreError}
          submitLabel={<>Pulihkan</>}
          onSubmit={submitRestorePassphrase}
          onClose={() => setPendingRestore(null)}
        >
          <label className="field"><span>Password backup</span><input autoFocus type="password" autoComplete="off" value={restorePass} onChange={e => setRestorePass(e.target.value)} /></label>
        </ModalForm>
      )}

      {debtForm && (
        <ModalForm
          label={debtForm.id ? "Ubah hutang" : "Catat hutang"}
          title={debtForm.id ? "Ubah catatan" : "Catat hutang"}
          subtitle={<>Tidak mengubah saldo rekening.</>}
          error={debtError}
          submitLabel={debtForm.id ? "Simpan perubahan" : "Simpan catatan"}
          onSubmit={submitDebt}
          onClose={() => setDebtForm(null)}
        >
          <div className="field">
            <span>Jenis</span>
            <div className="type-switch" role="group" aria-label="Jenis catatan">
              {DIRECTIONS.map(dir => (
                <button type="button" key={dir} disabled={!!debtForm.id} aria-pressed={debtForm.direction === dir} className={debtForm.direction === dir ? "selected" : ""} onClick={() => setDebtForm(f => f && ({ ...f, direction: dir }))}>{DIRECTION_LABEL[dir]}</button>
              ))}
            </div>
          </div>
          <label className="field"><span>{debtForm.direction === "owe" ? "Berhutang ke siapa" : "Siapa yang berhutang"}</span><input autoFocus maxLength={MAX_PERSON} placeholder="Contoh: Budi" value={debtForm.person} onChange={e => setDebtForm(f => f && ({ ...f, person: e.target.value }))} /></label>
          <label className="field"><span>Nominal (Rp)</span><input type="number" min="1" step="1" placeholder="Contoh: 2000000" value={debtForm.amount} onChange={e => setDebtForm(f => f && ({ ...f, amount: e.target.value }))} /></label>
          <label className="field"><span>Tanggal mulai</span><input required type="date" value={debtForm.startDate} onChange={e => setDebtForm(f => f && ({ ...f, startDate: e.target.value }))} /></label>
          <label className="field"><span>Jatuh tempo (opsional)</span><input type="date" value={debtForm.dueDate} onChange={e => setDebtForm(f => f && ({ ...f, dueDate: e.target.value }))} /></label>
          <label className="field"><span>Catatan (opsional)</span><input maxLength={MAX_NOTE} placeholder="Contoh: Pinjaman modal usaha" value={debtForm.note} onChange={e => setDebtForm(f => f && ({ ...f, note: e.target.value }))} /></label>
        </ModalForm>
      )}

      {payForm && payingDebt && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setPayForm(null); }}>
          <form className="modal" onSubmit={submitPayment} aria-label="Catat pembayaran">
            <div className="modal-header">
              <div>
                <h2>{payingDebt.direction === "owe" ? "Bayar hutang" : "Terima pembayaran"}</h2>
                <p>{debtGroupLabel(payingDebt)} · sisa {money(debtProgress(payingDebt, paymentsByDebt(debtPayments).get(payingDebt.id) ?? [], todayKey).remaining)}</p>
              </div>
              <button type="button" className="icon-button" aria-label="Tutup" onClick={() => setPayForm(null)}><X /></button>
            </div>
            {payError && <div className="form-error" role="alert">{payError}</div>}
            <label className="field"><span>Nominal (Rp)</span><input autoFocus type="number" min="1" step="1" placeholder="Contoh: 500000" value={payForm.amount} onChange={e => setPayForm(f => f && ({ ...f, amount: e.target.value }))} /></label>
            <label className="field"><span>Tanggal</span><input required type="date" value={payForm.date} onChange={e => setPayForm(f => f && ({ ...f, date: e.target.value }))} /></label>
            <label className="field"><span>Catatan (opsional)</span><input maxLength={MAX_NOTE} placeholder="Contoh: Cicilan ke-1" value={payForm.note} onChange={e => setPayForm(f => f && ({ ...f, note: e.target.value }))} /></label>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setPayForm(null)}>Batal</button>
              <button className="primary-button" type="submit">Simpan pembayaran</button>
            </div>
          </form>
        </div>
      )}

      {ruleForm && (
        <ModalForm
          label={ruleForm.id ? "Ubah tagihan" : "Tambah tagihan"}
          title={ruleForm.id ? "Ubah tagihan" : "Tambah tagihan"}
          subtitle={<>Saldo baru berubah saat kamu menekan Bayar.</>}
          error={ruleError}
          submitLabel={ruleForm.id ? "Simpan perubahan" : "Tambah tagihan"}
          onSubmit={submitRule}
          onClose={() => setRuleForm(null)}
        >
          <label className="field"><span>Nama tagihan</span><input autoFocus maxLength={40} placeholder="Contoh: Listrik" value={ruleForm.name} onChange={e => setRuleForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <label className="field"><span>Nominal perkiraan (Rp)</span><input type="number" min="1" step="1" placeholder="Contoh: 450000" value={ruleForm.amount} onChange={e => setRuleForm(f => f && ({ ...f, amount: e.target.value }))} /></label>
          <label className="field"><span>Kategori</span>
            <select value={ruleForm.categoryId} onChange={e => setRuleForm(f => f && ({ ...f, categoryId: e.target.value }))}>
              {selectableCategories(categories, "expense", ruleKeepCategoryId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
            <button type="button" className="text-button inline-add" onClick={() => openCategoryForm({ name: "", type: "expense", lockType: true, onSaved: id => setRuleForm(f => f && ({ ...f, categoryId: id })) })}>+ Kategori baru</button>
          <label className="field"><span>Dibayar dari rekening</span>
            <select value={ruleForm.accountId} onChange={e => setRuleForm(f => f && ({ ...f, accountId: e.target.value }))}>
              {activeAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Frekuensi</span>
            <select value={ruleForm.frequency} onChange={e => setRuleForm(f => f && ({ ...f, frequency: e.target.value }))}>
              {FREQUENCIES.map(f => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}
            </select>
          </label>
          <label className="field"><span>Jatuh tempo berikutnya</span><input required type="date" value={ruleForm.dueDate} onChange={e => setRuleForm(f => f && ({ ...f, dueDate: e.target.value }))} /></label>
        </ModalForm>
      )}

      {budgetForm && (
        <ModalForm
          label={budgetForm.editing ? "Ubah anggaran" : "Tambah anggaran"}
          title={budgetForm.editing ? "Ubah anggaran" : "Tambah anggaran"}
          subtitle={<>Batas pengeluaran untuk {monthLabel(budgetMonth)}.</>}
          error={budgetError}
          submitLabel={budgetForm.editing ? "Simpan perubahan" : "Tambah anggaran"}
          onSubmit={saveBudget}
          onClose={() => setBudgetForm(null)}
        >
          <label className="field"><span>Kategori</span>
            <select disabled={budgetForm.editing} value={budgetForm.categoryId} onChange={e => setBudgetForm(f => f && ({ ...f, categoryId: e.target.value }))}>
              {(budgetForm.editing ? categories.filter(c => c.id === budgetForm.categoryId) : addableCategories).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
            {!budgetForm.editing && <button type="button" className="text-button inline-add" onClick={() => openCategoryForm({ name: "", type: "expense", lockType: true, onSaved: id => setBudgetForm(f => f && ({ ...f, categoryId: id })) })}>+ Kategori baru</button>}
          <label className="field"><span>Batas anggaran (Rp)</span><input autoFocus type="number" min="1" step="1" placeholder="Contoh: 1500000" value={budgetForm.limit} onChange={e => setBudgetForm(f => f && ({ ...f, limit: e.target.value }))} /></label>
        </ModalForm>
      )}

      {categoryForm && (
        <ModalForm
          label={categoryForm.id ? "Ubah kategori" : "Tambah kategori"}
          title={categoryForm.id ? "Ubah kategori" : "Tambah kategori"}
          subtitle={categoryForm.id ? "Transaksi lama ikut pakai nama baru." : "Langsung bisa dipakai di transaksi dan anggaran."}
          error={categoryError}
          submitLabel={categoryForm.id ? "Simpan perubahan" : "Tambah kategori"}
          onSubmit={submitCategory}
          onClose={() => setCategoryForm(null)}
        >
          {categoryForm.lockType
            ? <p className="muted small-text">Jenis: {CATEGORY_TYPE_LABEL[categoryForm.type]}</p>
            : <div className="type-switch">
                {CATEGORY_TYPES.map(type => (
                  <button type="button" key={type} className={categoryForm.type === type ? `selected ${type}` : ""} onClick={() => setCategoryForm(f => f && ({ ...f, type }))}>{CATEGORY_TYPE_LABEL[type]}</button>
                ))}
              </div>}
          <label className="field"><span>Nama kategori</span><input autoFocus maxLength={MAX_CATEGORY_NAME} placeholder="Contoh: Pulsa & Internet" value={categoryForm.name} onChange={e => setCategoryForm(f => f && ({ ...f, name: e.target.value }))} /></label>
        </ModalForm>
      )}

      {accountForm && (
        <ModalForm
          label={accountForm.id ? "Edit rekening" : "Tambah rekening"}
          title={accountForm.id ? "Edit rekening" : "Tambah rekening"}
          subtitle={<>Dompet, bank, atau e-wallet.</>}
          error={accountError}
          submitLabel={accountForm.id ? "Simpan perubahan" : "Tambah rekening"}
          onSubmit={saveAccount}
          onClose={() => setAccountForm(null)}
        >
          <label className="field"><span>Nama rekening</span><input autoFocus maxLength={40} placeholder="Contoh: BCA Tabungan" value={accountForm.name} onChange={e => setAccountForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <div className="field">
            <span>Jenis</span>
            <div className="type-switch" role="group" aria-label="Jenis rekening">
              {ACCOUNT_TYPES.map(t => (
                <button type="button" key={t} aria-pressed={accountForm.type === t} className={accountForm.type === t ? "selected" : ""} onClick={() => setAccountForm(f => f && ({ ...f, type: t }))}>{ACCOUNT_TYPE_LABEL[t]}</button>
              ))}
            </div>
          </div>
          <label className="field"><span>Saldo awal (Rp)</span><input type="number" min="0" step="1" placeholder="0" value={accountForm.initialBalance} onChange={e => setAccountForm(f => f && ({ ...f, initialBalance: e.target.value }))} /></label>
          {accountForm.id && <p className="muted">Ubah saldo awal = saldo dihitung ulang.</p>}
        </ModalForm>
      )}
    </div>
  );
}

export default function App() {
  // Halaman aktif disimpan DI ATAS PinGate. Saat terkunci, AppContent di-unmount (data tidak dirender sama sekali),
  // tapi state ini tetap hidup, jadi setelah PIN benar user kembali ke halaman yang tadi dibuka.
  // Cuma nama halaman yang diingat, bukan data apa pun.
  const [page, setPage] = useState<Page>("dashboard");
  return <PinGate><AppContent page={page} setPage={setPage} /></PinGate>;
}
