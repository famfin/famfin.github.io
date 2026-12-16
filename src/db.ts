import Dexie, { type EntityTable } from "dexie";

export type AccountType = "cash" | "bank" | "ewallet";
export type TransactionType = "income" | "expense" | "transfer";

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  isActive: boolean;
  createdAt: Date;
}
export interface Category {
  id: string;
  name: string;
  type: "income" | "expense";
  isActive: boolean;
}
export interface Transaction {
  id: string;
  date: Date;
  type: TransactionType;
  amount: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  /** Diisi saat dipindah ke sampah. Transaksi ber-deletedAt tidak dihitung ke saldo/laporan. */
  deletedAt?: Date;
  /** Hanya untuk transaksi hasil tombol Bayar pada tagihan rutin: id tagihannya. Tanpa ini, transaksi tidak tahu ia pembayaran tagihan. */
  recurringId?: string;
  /** Jatuh tempo (yyyy-MM-dd) yang dilunasi pembayaran ini. Dipakai untuk memundurkan jadwal kalau pembayarannya dihapus. */
  recurringDue?: string;
  /** `lastPaidAt` tagihan SEBELUM pembayaran ini (yyyy-MM-dd), supaya "Terakhir dibayar" bisa dipulihkan. */
  recurringPrevPaidAt?: string;
}

/** Anggaran per (bulan, kategori pengeluaran). Total anggaran = jumlah item, tidak disimpan terpisah. */
export interface BudgetItem {
  id: string;
  /** yyyy-MM (zona waktu lokal) */
  month: string;
  categoryId: string;
  /** batas dalam rupiah, bilangan bulat > 0 */
  limit: number;
}

/**
 * Tagihan rutin = JADWAL, bukan transaksi. Saldo baru berubah ketika pengguna menekan "Bayar",
 * yang membuat transaksi biasa dan memajukan nextDueDate dalam satu transaksi database.
 */
export interface RecurringRule {
  id: string;
  name: string;
  /** nominal perkiraan; nominal sebenarnya diisi saat membayar */
  amount: number;
  categoryId: string;
  accountId: string;
  frequency: "weekly" | "monthly" | "yearly";
  /** tanggal awal (yyyy-MM-dd). Semua jatuh tempo dihitung dari sini agar tanggal 31 tidak bergeser. */
  anchorDate: string;
  /** jatuh tempo yang sedang menunggu (yyyy-MM-dd) */
  nextDueDate: string;
  /** tanggal pembayaran terakhir (yyyy-MM-dd) */
  lastPaidAt?: string;
  isActive: boolean;
}

/**
 * Target tabungan terhubung ke SATU rekening dan progresnya = saldo rekening itu, sehingga uang tidak
 * pernah terhitung dua kali. Satu rekening hanya boleh dipakai satu target aktif.
 */
export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  accountId: string;
  /** opsional, yyyy-MM-dd */
  targetDate?: string;
  /** done = sudah selesai/ditutup oleh pengguna (misalnya uangnya sudah dipakai) */
  status: "active" | "done";
  createdAt: Date;
}

/**
 * Catatan hutang/piutang = BUKU TERPISAH. Tidak membuat transaksi dan tidak mengubah saldo rekening,
 * jadi tidak mungkin menghitung uang dua kali. Sisa dan status lunas SELALU dihitung dari jumlah pembayaran
 * (tidak disimpan), sehingga tidak bisa selisih.
 */
export interface Debt {
  id: string;
  /** owe = saya berhutang ke orang lain; lent = orang lain berhutang ke saya (piutang) */
  direction: "owe" | "lent";
  /** nama pihak lawan */
  person: string;
  /** pokok awal dalam rupiah, bilangan bulat > 0 */
  principal: number;
  /** tanggal hutang dimulai (yyyy-MM-dd) */
  startDate: string;
  /** opsional, yyyy-MM-dd, tidak boleh sebelum startDate */
  dueDate?: string;
  note: string;
  createdAt: Date;
}

export interface DebtPayment {
  id: string;
  debtId: string;
  /** yyyy-MM-dd */
  date: string;
  amount: number;
  note: string;
  createdAt: Date;
}

/** Salinan otomatis data sebelum restore. Satu baris saja (id "last"); sengaja TIDAK ikut backup. */
export interface RestoreSnapshot {
  id: "last";
  createdAt: Date;
  /** Isi backup (JSON polos, format sama dengan file backup) */
  json: string;
  transactionCount: number;
}

class FinanceDB extends Dexie {
  accounts!: EntityTable<Account, "id">;
  categories!: EntityTable<Category, "id">;
  transactions!: EntityTable<Transaction, "id">;
  budgetItems!: EntityTable<BudgetItem, "id">;
  recurringRules!: EntityTable<RecurringRule, "id">;
  savingsGoals!: EntityTable<SavingsGoal, "id">;
  debts!: EntityTable<Debt, "id">;
  debtPayments!: EntityTable<DebtPayment, "id">;
  snapshots!: EntityTable<RestoreSnapshot, "id">;

  constructor() {
    // Nama database sengaja TIDAK diganti ke FamFin: mengubahnya akan membuat data pengguna yang sudah ada "hilang"
    // (database baru yang kosong). Nama ini tidak terlihat oleh pengguna.
    super("family_finance_db");
    this.version(1).stores({
      accounts: "id, name, type, isActive",
      categories: "id, name, type, isActive",
      transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]"
    });
    // v2: anggaran. Tabel lama tidak berubah, jadi data yang sudah ada aman. Satu anggaran per bulan+kategori.
    this.version(2).stores({
      budgetItems: "id, month, &[month+categoryId]"
    });
    // v3: tagihan rutin. Tabel lama tidak berubah.
    this.version(3).stores({
      recurringRules: "id, nextDueDate, isActive"
    });
    // v4: target tabungan. Tabel lama tidak berubah.
    this.version(4).stores({
      savingsGoals: "id, accountId, status"
    });
    // v5: catatan hutang/piutang + riwayat pembayarannya. Tabel lama tidak berubah.
    this.version(5).stores({
      debts: "id, direction, dueDate",
      debtPayments: "id, debtId, date"
    });
    // v6: salinan otomatis sebelum restore. Tabel lama tidak berubah.
    this.version(6).stores({
      snapshots: "id"
    });
  }
}

export const db = new FinanceDB();

export async function seedDatabase() {
  const accountCount = await db.accounts.count();
  if (accountCount === 0) {
    await db.accounts.bulkAdd([
      { id: "cash", name: "Tunai", type: "cash", initialBalance: 0, isActive: true, createdAt: new Date() },
      { id: "bank", name: "Rekening Bank", type: "bank", initialBalance: 0, isActive: true, createdAt: new Date() }
    ]);
  }
  const categoryCount = await db.categories.count();
  if (categoryCount === 0) {
    const income = ["Gaji", "Bonus", "Usaha", "Pendapatan Lain"];
    const expense = ["Belanja Dapur", "Makan", "Transportasi", "Kebutuhan Anak", "Tagihan Rumah", "Pendidikan", "Kesehatan", "Hiburan", "Lain-lain"];
    await db.categories.bulkAdd([
      ...income.map((name, i) => ({ id: `inc-${i}`, name, type: "income" as const, isActive: true })),
      ...expense.map((name, i) => ({ id: `exp-${i}`, name, type: "expense" as const, isActive: true }))
    ]);
  }
}

export function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", maximumFractionDigits: 0
  }).format(value);
}

export function calculateBalances(accounts: Account[], transactions: Transaction[]) {
  return accounts.map(account => {
    let balance = account.initialBalance;
    for (const tx of transactions) {
      if (tx.deletedAt) continue;
      if (tx.type === "income" && tx.accountId === account.id) balance += tx.amount;
      if (tx.type === "expense" && tx.accountId === account.id) balance -= tx.amount;
      if (tx.type === "transfer") {
        if (tx.accountId === account.id) balance -= tx.amount;
        if (tx.toAccountId === account.id) balance += tx.amount;
      }
    }
    return { ...account, balance };
  });
}

// ---------- Kueri terindeks & cache agregasi jangka panjang ----------

/** Kueri transaksi langsung lewat indeks tanggal Dexie (menghindari pemindaian penuh di memori). */
export async function queryTransactionsByDateRange(from: Date, to: Date, includeDeleted = false): Promise<Transaction[]> {
  const rows = await db.transactions.where("date").between(from, to, true, true).reverse().sortBy("date");
  return includeDeleted ? rows : rows.filter(t => !t.deletedAt);
}

/** Ambil satu halaman transaksi aktif langsung dari indeks tanggal Dexie. */
export async function queryTransactionsPage(limit: number, offset = 0): Promise<Transaction[]> {
  return db.transactions
    .orderBy("date")
    .reverse()
    .filter(t => !t.deletedAt)
    .offset(offset)
    .limit(limit)
    .toArray();
}

const monthlyCache = new Map<string, { income: number; expense: number }>();
let monthlyCacheSignature = "";

export function clearMonthlyCache(): void {
  monthlyCache.clear();
  monthlyCacheSignature = "";
}

/** Hitung ringkasan pemasukan/pengeluaran bulanan dengan cache berbasis revisi data agar bulan lama tidak dihitung ulang. */
export function getCachedMonthlyTotals(
  signature: string,
  monthKey: string,
  compute: () => { income: number; expense: number }
): { income: number; expense: number } {
  if (monthlyCacheSignature !== signature) {
    monthlyCache.clear();
    monthlyCacheSignature = signature;
  }
  const hit = monthlyCache.get(monthKey);
  if (hit) return hit;
  const val = compute();
  monthlyCache.set(monthKey, val);
  return val;
}