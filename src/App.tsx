import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, ArrowLeftRight, Wallet, Settings, Download, Plus, Menu, X, RefreshCw, AlertTriangle,
  PiggyBank, BarChart3, CalendarClock, Target, HandCoins, Tags, Eye, EyeOff
} from "lucide-react";
import { calculateBalances, getCachedMonthlyTotals } from "./db";
import { runSilentAndroidAutoBackup, saveAutoBackupToDevice } from "./backup";
import { PinGate } from "./PinGate";
import { todayLocal, monthKeyLocal, getPeriodStartDay, setPeriodStartDay } from "./dateUtils";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL } from "./accountRules";
import {
  backupStatus, backupBannerText, checkPersisted, requestPersistence, hasAskedPersistence, markPersistenceAsked, type PersistStatus
} from "./storage";
import {
  applyThemeMode, getAutoBackupEnabled, getBudgetRollover, getHideBalances, getReminderEnabled, getThemeMode,
  setAutoBackupEnabled as saveAutoBackupEnabled, setBudgetRollover as saveBudgetRollover,
  setHideBalances as saveHideBalances, setReminderEnabled as saveReminderEnabled, setThemeMode as saveThemeMode,
  useMediaQuery, type ThemeMode
} from "./preferences";
import {
  buildReminderDigest, getNotificationPermission, notifyDigestOnce, refreshNotificationPermission, requestReminderPermission,
  syncNativeReminders, type NotificationPermissionState
} from "./reminders";
import { EMPTY_FILTER, type TxFilter } from "./transactionFilter";
import { initNativeAndroid, isNativeAndroid } from "./nativeBridge";
import { initWebBack } from "./webBack";
import { ModalForm } from "./ModalForm";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { BillPaymentDeleteDialog } from "./BillPaymentDeleteDialog";
import { AmountField } from "./AmountField";
import { TransactionModal } from "./TransactionModal";
import { DebtPayModal } from "./DebtPayModal";
import { BottomNav } from "./BottomNav";
import { BackupPage } from "./BackupPage";
import { RecurringPage } from "./RecurringPage";
import { DebtPage } from "./DebtPage";
import { CATEGORY_TYPES, CATEGORY_TYPE_LABEL, MAX_CATEGORY_NAME, selectableCategories, categoryUsage } from "./categoryRules";
import { DIRECTIONS, DIRECTION_LABEL, MAX_NOTE, MAX_PERSON, debtProgress, debtTotals, paymentsByDebt, sortOpenDebts } from "./debtRules";
import { NEW_ACCOUNT, freeAccounts } from "./savingsRules";
import { upcomingBills, FREQUENCIES, FREQUENCY_LABEL } from "./recurringRules";
import { monthTotals, buildTrend, compareCategories, incomeBreakdown, periodPace } from "./reportRules";
import { buildPeriodCsv, downloadCsv } from "./reportCsv";
import { APP_NAME, SHORT_TAGLINE } from "./brand";
import { summarizeBudget, budgetAlerts, shiftMonth, monthLabel } from "./budgetRules";
import { PWA_OFFLINE_READY, PWA_NEED_REFRESH, type PwaRefreshDetail } from "./pwa-events";

const TransactionsPage = lazy(() => import("./TransactionsPage").then(m => ({ default: m.TransactionsPage })));
const DashboardPage = lazy(() => import("./DashboardPage").then(m => ({ default: m.DashboardPage })));
const AccountsPage = lazy(() => import("./AccountsPage").then(m => ({ default: m.AccountsPage })));
const BudgetPage = lazy(() => import("./BudgetPage").then(m => ({ default: m.BudgetPage })));
const CategoryPage = lazy(() => import("./CategoryPage").then(m => ({ default: m.CategoryPage })));
const ReportPage = lazy(() => import("./ReportPage").then(m => ({ default: m.ReportPage })));
const SavingsPage = lazy(() => import("./SavingsPage").then(m => ({ default: m.SavingsPage })));
import { useFinanceData } from "./hooks/useFinanceData";
import { useTransactionActions } from "./hooks/useTransactionActions";
import { usePlanActions, EMPTY_ACCOUNT_FORM } from "./hooks/usePlanActions";
import { useDebtActions } from "./hooks/useDebtActions";
import { useBackupActions } from "./hooks/useBackupActions";

type Page = "dashboard" | "transactions" | "budgets" | "categories" | "bills" | "savings" | "debts" | "reports" | "accounts" | "backup";
type Notice = { text: string; action?: { label: string; run: () => void } };

function AppContent({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const {
    accounts, categories, transactions, budgetItems, rules, goals, debts, debtPayments, snapshot, loaded, revision, refresh
  } = useFinanceData();

  const [periodStartDay, setPeriodStartDayState] = useState(() => getPeriodStartDay());
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    const mode = getThemeMode();
    applyThemeMode(mode);
    return mode;
  });
  const [hideBalances, setHideBalancesState] = useState(() => getHideBalances());
  const [budgetRollover, setBudgetRolloverState] = useState(() => getBudgetRollover());
  const [reminderEnabled, setReminderEnabledState] = useState(() => getReminderEnabled());
  const [autoBackupEnabled, setAutoBackupEnabledState] = useState(() => getAutoBackupEnabled());
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() => getNotificationPermission());

  const [budgetMonth, setBudgetMonth] = useState(() => monthKeyLocal(new Date()));
  const [reportMonth, setReportMonth] = useState(() => monthKeyLocal(new Date()));
  const [txFilter, setTxFilter] = useState<TxFilter>(EMPTY_FILTER);
  const [showTrash, setShowTrash] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [persist, setPersist] = useState<PersistStatus>("not-granted");
  const [pwaUpdate, setPwaUpdate] = useState<(() => void) | null>(null);
  const isMobile = useMediaQuery("(max-width: 720px)");

  const flash = (text: string, action?: Notice["action"]) => setNotice({ text, action });

  async function askPersistenceOnce() {
    if (hasAskedPersistence()) return;
    markPersistenceAsked();
    setPersist(await requestPersistence());
  }

  const live = useMemo(() => transactions.filter(t => !t.deletedAt), [transactions]);
  const trash = useMemo(
    () => transactions.filter(t => t.deletedAt).sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime()),
    [transactions]
  );
  const activeAccounts = useMemo(() => accounts.filter(a => a.isActive), [accounts]);
  const balances = useMemo(() => calculateBalances(accounts, live), [accounts, live]);
  const activeBalances = useMemo(() => balances.filter(a => a.isActive), [balances]);
  const archivedBalances = useMemo(() => balances.filter(a => !a.isActive), [balances]);
  const totalBalance = useMemo(() => activeBalances.reduce((s, a) => s + a.balance, 0), [activeBalances]);
  const balanceById = useMemo(() => new Map(balances.map(a => [a.id, a.balance])), [balances]);

  const monthKey = monthKeyLocal(new Date());
  const todayKey = todayLocal();
  const expenseCategories = useMemo(() => categories.filter(c => c.type === "expense" && c.isActive), [categories]);
  const incomeCategories = useMemo(() => categories.filter(c => c.type === "income" && c.isActive), [categories]);
  const catUsage = useMemo(() => categoryUsage(transactions, budgetItems, rules), [transactions, budgetItems, rules]);

  const budgetSummary = useMemo(
    () => summarizeBudget(budgetMonth, budgetItems, categories, live, budgetRollover),
    [budgetMonth, budgetItems, categories, live, budgetRollover]
  );
  const dashboardBudgetAlerts = useMemo(
    () => budgetAlerts(summarizeBudget(monthKey, budgetItems, categories, live, budgetRollover)),
    [monthKey, budgetItems, categories, live, budgetRollover]
  );
  const budgetedNow = useMemo(() => new Set(budgetItems.filter(i => i.month === budgetMonth).map(i => i.categoryId)), [budgetItems, budgetMonth]);
  const addableCategories = useMemo(() => expenseCategories.filter(c => !budgetedNow.has(c.id)), [expenseCategories, budgetedNow]);
  const copyableCount = useMemo(
    () => budgetItems.filter(i => i.month === shiftMonth(budgetMonth, -1) && !budgetedNow.has(i.categoryId)).length,
    [budgetItems, budgetMonth, budgetedNow]
  );

  const upcoming = useMemo(() => upcomingBills(rules, todayKey), [rules, todayKey]);
  const debtSummary = useMemo(() => debtTotals(debts, debtPayments, todayKey), [debts, debtPayments, todayKey]);
  const debtAttention = useMemo(() => {
    const by = paymentsByDebt(debtPayments);
    return sortOpenDebts(debts)
      .map(debt => ({ debt, progress: debtProgress(debt, by.get(debt.id) ?? [], todayKey) }))
      .filter(item => !item.progress.settled && item.progress.due && item.progress.due.state !== "later");
  }, [debts, debtPayments, todayKey]);

  const reportTotals = useMemo(() => monthTotals(reportMonth, live), [reportMonth, live]);
  const reportTrend = useMemo(() => buildTrend(reportMonth, 6, live), [reportMonth, live]);
  const reportComparison = useMemo(() => compareCategories(reportMonth, categories, live), [reportMonth, categories, live]);
  const reportIncomeBreakdown = useMemo(() => incomeBreakdown(reportMonth, categories, live), [reportMonth, categories, live]);
  const reportPace = useMemo(() => periodPace(reportMonth, reportTotals.income, reportTotals.expense), [reportMonth, reportTotals]);

  const { income, expense } = useMemo(
    () => getCachedMonthlyTotals(`${revision}:${periodStartDay}`, monthKey, () => {
      let inc = 0;
      let exp = 0;
      for (const t of live) {
        if (monthKeyLocal(t.date) !== monthKey) continue;
        if (t.type === "income") inc += t.amount;
        else if (t.type === "expense") exp += t.amount;
      }
      return { income: inc, expense: exp };
    }),
    [live, monthKey, periodStartDay, revision]
  );

  const txActionsRef = useRef<((active: typeof accounts) => void) | null>(null);
  const refreshAndSyncAccount = async () => {
    const a = await refresh();
    txActionsRef.current?.(a.filter(x => x.isActive));
  };

  const txAct = useTransactionActions({
    accounts, activeAccounts, categories, live, trash, rules, goals, balanceById, todayKey,
    refreshAndSyncAccount, flash, setConfirmState, askPersistenceOnce
  });

  useEffect(() => {
    txActionsRef.current = txAct.syncDefaultAccount;
  });

  useEffect(() => {
    if (accounts.length > 0) txActionsRef.current?.(activeAccounts);
  }, [accounts.length, activeAccounts]);

  const planAct = usePlanActions({
    accounts, activeAccounts, categories, expenseCategories, budgetItems, budgetMonth,
    rules, goals, catUsage, transactions, todayKey, refreshAndSyncAccount, flash
  });

  const debtAct = useDebtActions({
    accounts, activeAccounts, categories, incomeCategories, expenseCategories,
    debts, debtPayments, todayKey, refreshAndSyncAccount, flash, askPersistenceOnce
  });

  const backupAct = useBackupActions({
    page, setPageToBackup: () => setPage("backup"), setPeriodStartDayState, setBudgetMonth, setReportMonth,
    setPersist, refreshAndSyncAccount, flash, clearNotice: () => setNotice(null), setConfirmState
  });

  const bStatus = useMemo(
    () => backupStatus(backupAct.lastBackup, transactions.length > 0),
    [backupAct.lastBackup, transactions.length]
  );
  const showBanner = !bannerDismissed && bStatus.level !== "ok";

  useEffect(() => {
    if (!mobileMenu) return;
    document.body.classList.add("menu-open");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.classList.remove("menu-open"); window.removeEventListener("keydown", onKey); };
  }, [mobileMenu]);

  useEffect(() => { checkPersisted().then(setPersist); }, []);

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

  useEffect(() => {
    const el = document.scrollingElement;
    if (el) el.scrollTop = 0;
  }, [page]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.action ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    let alive = true;
    void refreshNotificationPermission().then(p => { if (alive) setNotifPermission(p); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (isNativeAndroid()) {
      // Android: jadwalkan notifikasi per tagihan/hutang (atau batalkan semua jika dimatikan); diperbarui tiap data berubah.
      void syncNativeReminders(reminderEnabled, rules, debts, debtPayments, bStatus, todayKey);
      return;
    }
    if (!reminderEnabled) return;
    const digest = buildReminderDigest(rules, debts, debtPayments, bStatus, todayKey);
    notifyDigestOnce(digest, todayKey, reminderEnabled);
  }, [loaded, reminderEnabled, rules, debts, debtPayments, bStatus, todayKey]);

  useEffect(() => {
    if (!autoBackupEnabled) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void runSilentAndroidAutoBackup();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [autoBackupEnabled]);

  // Tombol Back Android: tutup lapisan teratas (dialog/form/menu), lalu kembali ke Dashboard, baru keluar.
  const backHandlerRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    backHandlerRef.current = () => {
      if (confirmState) { setConfirmState(null); return true; }
      if (txAct.billDelete) { txAct.setBillDelete(null); return true; }
      if (backupAct.pendingRestore) { backupAct.setPendingRestore(null); return true; }
      if (txAct.showForm) { txAct.closeForm(); return true; }
      if (debtAct.payForm) { debtAct.setPayForm(null); return true; }
      if (planAct.goalForm) { planAct.setGoalForm(null); return true; }
      if (debtAct.debtForm) { debtAct.setDebtForm(null); return true; }
      if (planAct.ruleForm) { planAct.setRuleForm(null); return true; }
      if (planAct.budgetForm) { planAct.setBudgetForm(null); return true; }
      if (planAct.categoryForm) { planAct.setCategoryForm(null); return true; }
      if (planAct.accountForm) { planAct.setAccountForm(null); return true; }
      if (mobileMenu) { setMobileMenu(false); return true; }
      if (showTrash) { setShowTrash(false); return true; }
      if (page !== "dashboard") { setPage("dashboard"); return true; }
      return false;
    };
  });
  useEffect(() => initNativeAndroid(() => backHandlerRef.current()), []);
  useEffect(() => initWebBack(() => backHandlerRef.current()), []);

  function changeThemeMode(mode: ThemeMode) {
    saveThemeMode(mode);
    setThemeModeState(mode);
    flash(mode === "system" ? "Tema mengikuti pengaturan perangkat." : mode === "dark" ? "Mode gelap diaktifkan." : "Mode terang diaktifkan.");
  }

  function toggleHideBalances(on: boolean) {
    saveHideBalances(on);
    setHideBalancesState(on);
  }

  function toggleBudgetRollover(on: boolean) {
    saveBudgetRollover(on);
    setBudgetRolloverState(on);
    flash(on ? "Rollover sisa anggaran bulan lalu diaktifkan." : "Rollover anggaran dimatikan.");
  }

  async function toggleReminder(on: boolean) {
    if (!on) {
      saveReminderEnabled(false);
      setReminderEnabledState(false);
      flash("Pengingat notifikasi dimatikan.");
      return;
    }
    const perm = await requestReminderPermission();
    setNotifPermission(perm);
    if (perm === "granted") {
      saveReminderEnabled(true);
      setReminderEnabledState(true);
      flash("Pengingat lokal diaktifkan.");
    } else {
      saveReminderEnabled(false);
      setReminderEnabledState(false);
      flash(
        perm === "denied"
          ? (isNativeAndroid() ? "Izin notifikasi ditolak. Aktifkan di Pengaturan Android > Aplikasi > FamFin > Notifikasi." : "Izin notifikasi ditolak browser. Aktifkan di pengaturan situs.")
          : "Izin notifikasi belum diberikan."
      );
    }
  }

  function toggleAutoBackup(on: boolean) {
    saveAutoBackupEnabled(on);
    setAutoBackupEnabledState(on);
    flash(on ? "Auto-backup lokal ke Documents/FamFin diaktifkan." : "Auto-backup lokal dimatikan.");
  }

  async function handleSaveLocalAutoBackup() {
    try {
      const at = await saveAutoBackupToDevice();
      if (at) flash("Backup berhasil disimpan ke perangkat.");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal menyimpan backup ke file.");
    }
  }

  function changePeriodStartDay(day: number) {
    if (!setPeriodStartDay(day)) return;
    setPeriodStartDayState(day);
    const now = monthKeyLocal(new Date());
    setBudgetMonth(now);
    setReportMonth(now);
    flash(day === 1 ? "Periode kembali ke bulan kalender (tanggal 1)." : `Periode keuangan sekarang mulai tanggal ${day} tiap bulan.`);
  }
  const periodWord = periodStartDay > 1 ? "periode ini" : "bulan ini";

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

  const { ruleForm, setRuleForm, budgetForm, setBudgetForm, categoryForm, setCategoryForm, accountForm, setAccountForm, goalForm, setGoalForm } = planAct;
  const { debtForm, setDebtForm, payForm, setPayForm, payingDebt } = debtAct;
  const ruleKeepCategoryId = ruleForm?.id ? rules.find(r => r.id === ruleForm.id)?.categoryId : undefined;

  return (
    <div className={`app-shell ${isMobile ? "has-bottom-nav" : ""}`}>
      <div className={`sidebar-scrim ${mobileMenu ? "open" : ""}`} onClick={() => setMobileMenu(false)} aria-hidden="true" />
      <aside className={`sidebar print-hide ${mobileMenu ? "open" : ""}`}>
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
        <header className="topbar print-hide">
          <button className="menu-button" aria-label="Buka menu" onClick={() => setMobileMenu(true)}><Menu /></button>
          <div><div className="eyebrow">PERSONAL FINANCE</div><h1 key={page} className="page-title">{nav.find(n => n.id === page)?.label}</h1></div>
          <button type="button" className="icon-button" aria-label="Mode privasi saldo" aria-pressed={hideBalances} title={hideBalances ? "Tampilkan saldo" : "Sembunyikan saldo"} onClick={() => toggleHideBalances(!hideBalances)}>
            {hideBalances ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
          <button className="primary-button top-add" onClick={() => txAct.setShowForm(true)}><Plus size={17} /> Catat transaksi</button>
        </header>

        {showBanner && (
          <div className="backup-banner print-hide" role="alert">
            <AlertTriangle size={17} />
            <span>{backupBannerText(bStatus)}</span>
            <button className="primary-button small" onClick={backupAct.quickExport}><Download size={14} /> Backup sekarang</button>
            <button className="icon-button" aria-label="Tutup pengingat" onClick={() => setBannerDismissed(true)}><X size={15} /></button>
          </div>
        )}

        {notice && (
          <div className="notice print-hide" role="status">
            <span>{notice.text}</span>
            {notice.action && <button className="notice-action" onClick={() => { const run = notice.action!.run; setNotice(null); run(); }}>{notice.action.label}</button>}
            <button aria-label="Tutup notifikasi" onClick={() => setNotice(null)}><X size={15} /></button>
          </div>
        )}

        <Suspense fallback={<div className="panel"><p className="muted">Memuat halaman...</p></div>}>
        {page === "dashboard" && (
          <DashboardPage
            totalBalance={totalBalance} income={income} expense={expense} hideBalances={hideBalances} periodWord={periodWord}
            activeBalances={activeBalances} upcoming={upcoming} alerts={dashboardBudgetAlerts} debtAttention={debtAttention} debtTotals={debtSummary}
            live={live} accounts={accounts} categories={categories}
            onNavigate={t => { if (t === "budgets") setBudgetMonth(monthKey); setPage(t); }}
            onPay={txAct.openPayRule} onPayDebt={debtAct.openPayForm} onEditTransaction={txAct.openEdit}
            onSelectAccount={accountId => { setTxFilter({ ...EMPTY_FILTER, accountId }); setShowTrash(false); setPage("transactions"); }}
          />
        )}

        {page === "transactions" && (
          <TransactionsPage
            filter={txFilter} onFilterChange={setTxFilter} live={live} trash={trash} accounts={accounts} categories={categories}
            showTrash={showTrash} periodKey={monthKey} periodLabel={periodStartDay > 1 ? "Periode ini" : "Bulan ini"}
            onShowTrash={setShowTrash} onAdd={() => txAct.setShowForm(true)} onEdit={txAct.openEdit}
            onDuplicate={txAct.duplicateTransaction} onDelete={txAct.deleteTransaction}
            onRestore={txAct.restoreTransaction} onPurge={txAct.purgeTransaction} onEmptyTrash={txAct.emptyTrash}
          />
        )}

        {page === "budgets" && (
          <BudgetPage
            month={budgetMonth} isCurrentMonth={budgetMonth === monthKey} summary={budgetSummary}
            rollover={budgetRollover} onToggleRollover={toggleBudgetRollover} copyableCount={copyableCount}
            canAdd={addableCategories.length > 0} onShiftMonth={d => setBudgetMonth(m => shiftMonth(m, d))}
            onGoCurrent={() => setBudgetMonth(monthKey)}
            onAdd={() => planAct.openBudgetForm({ categoryId: addableCategories[0]?.id ?? "", limit: "", editing: false })}
            onEdit={r => planAct.openBudgetForm({ categoryId: r.categoryId, limit: String(r.baseLimit), editing: true })}
            onRemove={planAct.removeBudget} onSetUnbudgeted={id => planAct.openBudgetForm({ categoryId: id, limit: "", editing: false })}
            onCopyPrevious={planAct.copyPreviousBudget}
          />
        )}

        {page === "categories" && (
          <CategoryPage
            categories={categories} usage={catUsage}
            onAdd={type => planAct.openCategoryForm({ name: "", type, lockType: false })}
            onRename={c => planAct.openCategoryForm({ id: c.id, name: c.name, type: c.type, lockType: true })}
            onArchive={planAct.archiveCategory} onUnarchive={c => planAct.unarchiveCategory(c.id)} onDelete={planAct.removeCategory}
          />
        )}

        {page === "bills" && (
          <RecurringPage
            rules={rules} categories={categories} accounts={accounts} today={todayKey}
            onAdd={() => planAct.openRuleForm()} onEdit={planAct.openRuleForm} onPay={txAct.openPayRule}
            onSkip={planAct.skipRule} onToggle={planAct.toggleRule} onDelete={planAct.deleteRule}
          />
        )}

        {page === "savings" && (
          <SavingsPage
            goals={goals} accounts={accounts} balances={balanceById} today={todayKey}
            onAdd={() => planAct.openGoalForm()} onEdit={planAct.openGoalForm}
            onDeposit={txAct.openDeposit} onWithdraw={txAct.openWithdraw}
            onDone={planAct.finishGoal} onReopen={planAct.reopen} onDelete={planAct.removeGoal}
          />
        )}

        {page === "debts" && (
          <DebtPage
            debts={debts} payments={debtPayments} today={todayKey}
            onAdd={() => debtAct.openDebtForm()} onEdit={debtAct.openDebtForm} onPay={debtAct.openPayForm}
            onDelete={debtAct.removeDebt} onDeletePayment={debtAct.deletePaymentRow}
          />
        )}

        {page === "reports" && (
          <ReportPage
            month={reportMonth} isCurrentMonth={reportMonth === monthKey} totals={reportTotals} trend={reportTrend}
            comparison={reportComparison} incomeSummary={reportIncomeBreakdown} pace={reportPace}
            transactions={live} accounts={accounts} categories={categories} hasAnyData={live.length > 0}
            onEditTransaction={txAct.openEdit}
            onExportCsv={async () => {
              try {
                if (await downloadCsv(`famfin-laporan-${reportMonth}.csv`, buildPeriodCsv(reportMonth, categories, accounts, live))) flash(`Laporan ${monthLabel(reportMonth)} diunduh sebagai CSV.`);
              } catch { flash("Gagal menyimpan CSV. Coba lagi."); }
            }}
            onShiftMonth={d => setReportMonth(m => shiftMonth(m, d))} onGoCurrent={() => setReportMonth(monthKey)}
          />
        )}

        {page === "accounts" && (
          <AccountsPage
            activeBalances={activeBalances} archivedBalances={archivedBalances} hideBalances={hideBalances}
            onAdd={() => planAct.openAccountForm(EMPTY_ACCOUNT_FORM)}
            onEdit={a => planAct.openAccountForm({ id: a.id, name: a.name, type: a.type, initialBalance: String(a.initialBalance) })}
            onArchive={planAct.archiveAccount} onUnarchive={planAct.unarchiveAccount}
          />
        )}

        {page === "backup" && (
          <BackupPage
            backupPass={backupAct.backupPass} setBackupPass={backupAct.setBackupPass}
            backupPass2={backupAct.backupPass2} setBackupPass2={backupAct.setBackupPass2}
            exportError={backupAct.exportError} onExport={backupAct.doExport} canShare={backupAct.canShareBackup} onShare={backupAct.doShare}
            onRestore={backupAct.restore} onMerge={backupAct.merge} snapshot={snapshot} onUndoRestore={backupAct.requestUndoRestore}
            bStatus={bStatus} lastBackup={backupAct.lastBackup} persist={persist} onEnablePersistence={backupAct.enablePersistence}
            periodStartDay={periodStartDay} monthKey={monthKey} onChangePeriodStartDay={changePeriodStartDay}
            themeMode={themeMode} onChangeThemeMode={changeThemeMode} hideBalances={hideBalances} onToggleHideBalances={toggleHideBalances}
            reminderEnabled={reminderEnabled} notificationPermission={notifPermission} onToggleReminder={toggleReminder}
            autoBackupEnabled={autoBackupEnabled} onToggleAutoBackup={toggleAutoBackup} onSaveLocalAutoBackup={handleSaveLocalAutoBackup}
            flash={flash}
          />
        )}
        </Suspense>
      </main>

      {isMobile && <BottomNav activePage={page} onSelect={p => { setPage(p); setMobileMenu(false); }} onOpenMenu={() => setMobileMenu(true)} />}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />

      {txAct.billDelete && (
        <BillPaymentDeleteDialog
          ruleName={txAct.billDelete.ruleName} dueLabel={txAct.billDelete.dueLabel}
          onRewind={() => void txAct.chooseBillDelete(true)} onKeepSchedule={() => void txAct.chooseBillDelete(false)}
          onCancel={() => txAct.setBillDelete(null)}
        />
      )}

      {txAct.showForm && (
        <TransactionModal
          form={txAct.form} setForm={txAct.setForm} error={txAct.txError} editingId={txAct.editingId}
          payingRule={txAct.payingRule} savingGoal={txAct.savingGoal} withdrawing={txAct.withdrawing}
          activeAccounts={activeAccounts} categories={categories} keepCategoryId={txAct.formKeepCategoryId}
          onAddCategory={type => planAct.openCategoryForm({ name: "", type, lockType: true, onSaved: id => txAct.setForm(f => ({ ...f, categoryId: id })) })}
          onSubmit={txAct.submitTransaction} onClose={txAct.closeForm}
        />
      )}

      {goalForm && (
        <ModalForm
          label={goalForm.id ? "Ubah target" : "Tambah target"} title={goalForm.id ? "Ubah target" : "Tambah target"}
          subtitle={<>Progres dari saldo rekening terhubung.</>} error={planAct.goalError}
          submitLabel={goalForm.id ? "Simpan perubahan" : "Tambah target"} onSubmit={planAct.submitGoal} onClose={() => setGoalForm(null)}
        >
          <label className="field"><span>Nama target</span><input autoFocus maxLength={40} placeholder="Contoh: Dana darurat" value={goalForm.name} onChange={e => setGoalForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <AmountField label="Target (Rp)" placeholder="Contoh: 10000000" value={goalForm.targetAmount} onChange={targetAmount => setGoalForm(f => f && ({ ...f, targetAmount }))} />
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

      {backupAct.pendingRestore && (
        <ModalForm
          label="Password backup" title={<>Backup terenkripsi</>} subtitle={<>Masukkan password saat backup dibuat.</>}
          error={backupAct.restoreError} submitLabel={<>Pulihkan</>} onSubmit={backupAct.submitRestorePassphrase} onClose={() => backupAct.setPendingRestore(null)}
        >
          <label className="field"><span>Password backup</span><input autoFocus type="password" autoComplete="off" value={backupAct.restorePass} onChange={e => backupAct.setRestorePass(e.target.value)} /></label>
        </ModalForm>
      )}

      {debtForm && (
        <ModalForm
          label={debtForm.id ? "Ubah hutang" : "Catat hutang"} title={debtForm.id ? "Ubah catatan" : "Catat hutang"}
          subtitle={<>Secara bawaan terpisah dari saldo rekening.</>} error={debtAct.debtError}
          submitLabel={debtForm.id ? "Simpan perubahan" : "Simpan catatan"} onSubmit={debtAct.submitDebt} onClose={() => setDebtForm(null)}
        >
          <div className="field"><span>Jenis</span>
            <div className="type-switch" role="group" aria-label="Jenis catatan">
              {DIRECTIONS.map(dir => (
                <button type="button" key={dir} disabled={!!debtForm.id} aria-pressed={debtForm.direction === dir} className={debtForm.direction === dir ? "selected" : ""}
                  onClick={() => setDebtForm(f => f && ({ ...f, direction: dir, categoryId: debtAct.defaultDebtCat(dir, true) }))}>{DIRECTION_LABEL[dir]}</button>
              ))}
            </div>
          </div>
          <label className="field"><span>{debtForm.direction === "owe" ? "Berhutang ke siapa" : "Siapa yang berhutang"}</span><input autoFocus maxLength={MAX_PERSON} placeholder="Contoh: Budi" value={debtForm.person} onChange={e => setDebtForm(f => f && ({ ...f, person: e.target.value }))} /></label>
          <AmountField label="Nominal (Rp)" placeholder="Contoh: 2000000" value={debtForm.amount} onChange={amount => setDebtForm(f => f && ({ ...f, amount }))} />
          <label className="field"><span>Tanggal mulai</span><input required type="date" value={debtForm.startDate} onChange={e => setDebtForm(f => f && ({ ...f, startDate: e.target.value }))} /></label>
          <label className="field"><span>Jatuh tempo (opsional)</span><input type="date" value={debtForm.dueDate} onChange={e => setDebtForm(f => f && ({ ...f, dueDate: e.target.value }))} /></label>
          <label className="field"><span>Catatan (opsional)</span><input maxLength={MAX_NOTE} placeholder="Contoh: Pinjaman modal usaha" value={debtForm.note} onChange={e => setDebtForm(f => f && ({ ...f, note: e.target.value }))} /></label>
          {!debtForm.id && activeAccounts.length > 0 && (
            <div className="linked-tx-box">
              <label className="checkbox-field"><input type="checkbox" checked={debtForm.recordTx} onChange={e => setDebtForm(f => f && ({ ...f, recordTx: e.target.checked }))} /><span>Catat juga ke transaksi rekening</span></label>
              {debtForm.recordTx && (
                <div className="linked-tx-fields">
                  <label className="field"><span>Rekening</span><select value={debtForm.accountId} onChange={e => setDebtForm(f => f && ({ ...f, accountId: e.target.value }))}>{activeAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                  <label className="field"><span>Kategori ({debtForm.direction === "owe" ? "Pemasukan" : "Pengeluaran"})</span>
                    <select value={debtForm.categoryId} onChange={e => setDebtForm(f => f && ({ ...f, categoryId: e.target.value }))}>{selectableCategories(categories, debtForm.direction === "owe" ? "income" : "expense").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  </label>
                </div>
              )}
            </div>
          )}
        </ModalForm>
      )}

      {payForm && payingDebt && (
        <DebtPayModal form={payForm} setForm={setPayForm} debt={payingDebt} debtPayments={debtPayments} todayKey={todayKey} activeAccounts={activeAccounts} categories={categories} error={debtAct.payError} onSubmit={debtAct.submitPayment} onClose={() => setPayForm(null)} />
      )}

      {ruleForm && (
        <ModalForm label={ruleForm.id ? "Ubah tagihan" : "Tambah tagihan"} title={ruleForm.id ? "Ubah tagihan" : "Tambah tagihan"} subtitle={<>Saldo baru berubah saat kamu menekan Bayar.</>} error={planAct.ruleError} submitLabel={ruleForm.id ? "Simpan perubahan" : "Tambah tagihan"} onSubmit={planAct.submitRule} onClose={() => setRuleForm(null)}>
          <label className="field"><span>Nama tagihan</span><input autoFocus maxLength={40} placeholder="Contoh: Listrik" value={ruleForm.name} onChange={e => setRuleForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <AmountField label="Nominal perkiraan (Rp)" placeholder="Contoh: 450000" value={ruleForm.amount} onChange={amount => setRuleForm(f => f && ({ ...f, amount }))} />
          <label className="field"><span>Kategori</span><select value={ruleForm.categoryId} onChange={e => setRuleForm(f => f && ({ ...f, categoryId: e.target.value }))}>{selectableCategories(categories, "expense", ruleKeepCategoryId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <button type="button" className="text-button inline-add" onClick={() => planAct.openCategoryForm({ name: "", type: "expense", lockType: true, onSaved: id => setRuleForm(f => f && ({ ...f, categoryId: id })) })}>+ Kategori baru</button>
          <label className="field"><span>Dibayar dari rekening</span><select value={ruleForm.accountId} onChange={e => setRuleForm(f => f && ({ ...f, accountId: e.target.value }))}>{activeAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="field"><span>Frekuensi</span><select value={ruleForm.frequency} onChange={e => setRuleForm(f => f && ({ ...f, frequency: e.target.value }))}>{FREQUENCIES.map(f => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}</select></label>
          <label className="field"><span>Jatuh tempo berikutnya</span><input required type="date" value={ruleForm.dueDate} onChange={e => setRuleForm(f => f && ({ ...f, dueDate: e.target.value }))} /></label>
        </ModalForm>
      )}

      {budgetForm && (
        <ModalForm label={budgetForm.editing ? "Ubah anggaran" : "Tambah anggaran"} title={budgetForm.editing ? "Ubah anggaran" : "Tambah anggaran"} subtitle={<>Batas pengeluaran untuk {monthLabel(budgetMonth)}.</>} error={planAct.budgetError} submitLabel={budgetForm.editing ? "Simpan perubahan" : "Tambah anggaran"} onSubmit={planAct.saveBudget} onClose={() => setBudgetForm(null)}>
          <label className="field"><span>Kategori</span><select disabled={budgetForm.editing} value={budgetForm.categoryId} onChange={e => setBudgetForm(f => f && ({ ...f, categoryId: e.target.value }))}>{(budgetForm.editing ? categories.filter(c => c.id === budgetForm.categoryId) : addableCategories).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {!budgetForm.editing && <button type="button" className="text-button inline-add" onClick={() => planAct.openCategoryForm({ name: "", type: "expense", lockType: true, onSaved: id => setBudgetForm(f => f && ({ ...f, categoryId: id })) })}>+ Kategori baru</button>}
          <AmountField label="Batas anggaran (Rp)" autoFocus placeholder="Contoh: 1500000" value={budgetForm.limit} onChange={limit => setBudgetForm(f => f && ({ ...f, limit }))} />
        </ModalForm>
      )}

      {categoryForm && (
        <ModalForm label={categoryForm.id ? "Ubah kategori" : "Tambah kategori"} title={categoryForm.id ? "Ubah kategori" : "Tambah kategori"} subtitle={categoryForm.id ? "Transaksi lama ikut pakai nama baru." : "Langsung bisa dipakai di transaksi dan anggaran."} error={planAct.categoryError} submitLabel={categoryForm.id ? "Simpan perubahan" : "Tambah kategori"} onSubmit={planAct.submitCategory} onClose={() => setCategoryForm(null)}>
          {categoryForm.lockType ? <p className="muted small-text">Jenis: {CATEGORY_TYPE_LABEL[categoryForm.type]}</p> : <div className="type-switch">{CATEGORY_TYPES.map(type => <button type="button" key={type} className={categoryForm.type === type ? `selected ${type}` : ""} onClick={() => setCategoryForm(f => f && ({ ...f, type }))}>{CATEGORY_TYPE_LABEL[type]}</button>)}</div>}
          <label className="field"><span>Nama kategori</span><input autoFocus maxLength={MAX_CATEGORY_NAME} placeholder="Contoh: Pulsa & Internet" value={categoryForm.name} onChange={e => setCategoryForm(f => f && ({ ...f, name: e.target.value }))} /></label>
        </ModalForm>
      )}

      {accountForm && (
        <ModalForm label={accountForm.id ? "Edit rekening" : "Tambah rekening"} title={accountForm.id ? "Edit rekening" : "Tambah rekening"} subtitle={<>Dompet, bank, atau e-wallet.</>} error={planAct.accountError} submitLabel={accountForm.id ? "Simpan perubahan" : "Tambah rekening"} onSubmit={planAct.saveAccount} onClose={() => setAccountForm(null)}>
          <label className="field"><span>Nama rekening</span><input autoFocus maxLength={40} placeholder="Contoh: BCA Tabungan" value={accountForm.name} onChange={e => setAccountForm(f => f && ({ ...f, name: e.target.value }))} /></label>
          <div className="field"><span>Jenis</span><div className="type-switch" role="group" aria-label="Jenis rekening">{ACCOUNT_TYPES.map(t => <button type="button" key={t} aria-pressed={accountForm.type === t} className={accountForm.type === t ? "selected" : ""} onClick={() => setAccountForm(f => f && ({ ...f, type: t }))}>{ACCOUNT_TYPE_LABEL[t]}</button>)}</div></div>
          <AmountField label="Saldo awal (Rp)" min={0} placeholder="0" showQuick={false} value={accountForm.initialBalance} onChange={initialBalance => setAccountForm(f => f && ({ ...f, initialBalance }))} />
          {accountForm.id && <p className="muted">Ubah saldo awal = saldo dihitung ulang.</p>}
        </ModalForm>
      )}
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>("dashboard");
  return <PinGate><AppContent page={page} setPage={setPage} /></PinGate>;
}
