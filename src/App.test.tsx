import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type Transaction } from "./db";

const NOW = new Date();
const rp = (n: number) => new RegExp(`Rp\\s*${n.toLocaleString("id-ID")}`);

async function seedWithTx(over: Partial<Transaction> = {}) {
  await seedDatabase();
  await db.transactions.add({
    id: crypto.randomUUID(), date: NOW, type: "expense", amount: 20_000, accountId: "cash",
    categoryId: "exp-1", description: "Kopi", createdAt: NOW, updatedAt: NOW, ...over
  });
}

// Render lalu tunggu seed + refresh awal selesai, supaya tes tidak berakhir saat query IndexedDB masih berjalan.
async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}

async function openPage(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name }));
}

async function addExpense(user: ReturnType<typeof userEvent.setup>, amount: string, description: string) {
  await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
  const form = await screen.findByRole("form", { name: "Catat transaksi" });
  await user.type(within(form).getByLabelText("Nominal (Rp)"), amount);
  await user.selectOptions(within(form).getByLabelText("Kategori"), "Makan");
  await user.type(within(form).getByLabelText("Keterangan"), description);
  await user.click(within(form).getByRole("button", { name: "Simpan transaksi" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Catat transaksi" })).toBeNull());
}

const accountCard = (name: string) => screen.getByRole("heading", { name }).closest(".account-card") as HTMLElement;
const totalBalance = (c: HTMLElement) => c.querySelector(".balance-card strong")!.textContent!;

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  vi.stubGlobal("confirm", vi.fn(() => true));
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "storage");
});

describe("form rekening (pengganti prompt)", () => {
  it("tambah rekening baru, tolak duplikat, lalu edit saldo awal", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openPage(user, "Rekening");

    await user.click(await screen.findByRole("button", { name: "Tambah rekening" }));
    let form = await screen.findByRole("form", { name: "Tambah rekening" });
    await user.type(within(form).getByLabelText("Nama rekening"), "GoPay");
    await user.click(within(form).getByRole("button", { name: "E-wallet" }));
    await user.type(within(form).getByLabelText("Saldo awal (Rp)"), "250000");
    await user.click(within(form).getByRole("button", { name: "Tambah rekening" }));

    await waitFor(() => expect(within(accountCard("GoPay")).getByText(rp(250_000), { selector: "strong" })).toBeTruthy());
    expect(within(accountCard("GoPay")).getByText("E-wallet")).toBeTruthy();

    // duplikat (beda huruf besar/kecil) ditolak, modal tetap terbuka, tidak ada rekening baru
    await user.click(screen.getByRole("button", { name: "Tambah rekening" }));
    form = await screen.findByRole("form", { name: "Tambah rekening" });
    await user.type(within(form).getByLabelText("Nama rekening"), "gopay");
    await user.click(within(form).getByRole("button", { name: "Tambah rekening" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Sudah ada rekening/);
    await user.click(within(form).getByRole("button", { name: "Batal" }));
    expect(await db.accounts.count()).toBe(3);

    // edit
    await user.click(within(accountCard("GoPay")).getByRole("button", { name: /Edit/ }));
    form = await screen.findByRole("form", { name: "Edit rekening" });
    const saldo = within(form).getByLabelText("Saldo awal (Rp)");
    await user.clear(saldo);
    await user.type(saldo, "300000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(within(accountCard("GoPay")).getByText(rp(300_000), { selector: "strong" })).toBeTruthy());
  });

  it("saldo desimal diblokir validasi native input (step=1) dan tidak ada yang tersimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openPage(user, "Rekening");
    await user.click(await screen.findByRole("button", { name: "Tambah rekening" }));
    const form = await screen.findByRole("form", { name: "Tambah rekening" });
    await user.type(within(form).getByLabelText("Nama rekening"), "Baru");
    const saldo = within(form).getByLabelText("Saldo awal (Rp)") as HTMLInputElement;
    await user.type(saldo, "1.5");
    expect(saldo.validity.valid).toBe(false);
    await user.click(within(form).getByRole("button", { name: "Tambah rekening" }));
    expect(await db.accounts.count()).toBe(2);
    expect(screen.getByRole("form", { name: "Tambah rekening" })).toBeTruthy(); // modal tetap terbuka
  });
});

describe("arsip rekening", () => {
  it("ditolak kalau saldo belum nol; boleh kalau nol; bisa diurungkan; rekening aktif terakhir dilindungi", async () => {
    const user = userEvent.setup();
    await seedWithTx({ type: "income", amount: 100_000, accountId: "bank", categoryId: "inc-0", description: "Gaji" });
    await renderApp();
    await openPage(user, "Rekening");

    // Bank saldo 100.000 -> ditolak
    await user.click(within(await waitFor(() => accountCard("Rekening Bank"))).getByRole("button", { name: /Arsipkan/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Transfer dulu/));
    expect((await db.accounts.get("bank"))!.isActive).toBe(true);

    // Tunai saldo 0 -> berhasil, muncul di bagian arsip
    await user.click(within(accountCard("Tunai")).getByRole("button", { name: /Arsipkan/ }));
    expect(await screen.findByText(/Rekening diarsipkan \(1\)/)).toBeTruthy();
    expect((await db.accounts.get("cash"))!.isActive).toBe(false);

    // Urungkan lewat tombol di notifikasi
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(async () => expect((await db.accounts.get("cash"))!.isActive).toBe(true));
    expect(screen.queryByText(/Rekening diarsipkan/)).toBeNull();

    // Arsipkan Tunai lagi -> Bank jadi satu-satunya aktif; (saldo bank tidak nol, tapi guard "terakhir" yang kena duluan)
    await user.click(within(accountCard("Tunai")).getByRole("button", { name: /Arsipkan/ }));
    await screen.findByText(/Rekening diarsipkan \(1\)/);
    await user.click(within(accountCard("Rekening Bank")).getByRole("button", { name: /Arsipkan/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Minimal harus ada satu rekening aktif/));
  });

  it("rekening diarsipkan tidak muncul di pilihan form transaksi, tapi riwayatnya tetap tampil", async () => {
    const user = userEvent.setup();
    await seedWithTx(); // transaksi di Tunai (saldo -20.000) ...
    await db.transactions.add({ id: "fix", date: NOW, type: "income", amount: 20_000, accountId: "cash", categoryId: "inc-0", description: "Koreksi", createdAt: NOW, updatedAt: NOW });
    await renderApp(); // ... digenapkan jadi 0 supaya boleh diarsipkan
    await openPage(user, "Rekening");
    await user.click(within(await waitFor(() => accountCard("Tunai"))).getByRole("button", { name: /Arsipkan/ }));
    await screen.findByText(/Rekening diarsipkan \(1\)/);

    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    const options = within(within(form).getByLabelText("Rekening")).getAllByRole("option").map(o => o.textContent);
    expect(options).toEqual(["Rekening Bank"]);
    await user.click(within(form).getByRole("button", { name: "Batal" }));

    await openPage(user, "Transaksi");
    expect(await screen.findAllByText("Tunai")).not.toHaveLength(0); // nama rekening arsip tetap di tabel
  });
});

describe("hapus lunak + urungkan + sampah", () => {
  it("hapus -> saldo berubah; urungkan dari halaman lain -> pulih; sampah -> pulihkan; hapus permanen", async () => {
    const user = userEvent.setup();
    const { container } = await renderApp();
    await screen.findByText("Belum ada transaksi. Mulai catat pemasukan atau pengeluaran.");

    await addExpense(user, "50000", "Makan siang");
    await waitFor(() => expect(totalBalance(container)).toMatch(/50\.000/)); // -Rp 50.000

    // hapus
    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: "Hapus transaksi: Makan siang" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/dipindahkan ke sampah/));
    expect(screen.queryByText("Makan siang")).toBeNull();
    expect(screen.getByRole("button", { name: /Sampah \(1\)/ })).toBeTruthy();
    expect((await db.transactions.toArray())[0].deletedAt).toBeInstanceOf(Date); // baris masih ada di DB

    // saldo tidak lagi menghitungnya
    await openPage(user, "Dashboard");
    await waitFor(() => expect(totalBalance(container)).toMatch(/Rp\s*0$/));

    // urungkan (toast ikut ke halaman mana pun)
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(totalBalance(container)).toMatch(/50\.000/));
    expect((await db.transactions.toArray())[0].deletedAt).toBeUndefined();

    // hapus lagi, pulihkan dari sampah
    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: "Hapus transaksi: Makan siang" }));
    await user.click(await screen.findByRole("button", { name: /Sampah \(1\)/ }));
    expect(await screen.findByText("Sampah transaksi")).toBeTruthy();
    expect(screen.getByText("Makan siang")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pulihkan transaksi: Makan siang" }));
    expect(await screen.findByText("Sampah kosong.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    expect(await screen.findByText("Makan siang")).toBeTruthy();

    // hapus lagi, lalu hapus permanen
    await user.click(screen.getByRole("button", { name: "Hapus transaksi: Makan siang" }));
    await user.click(await screen.findByRole("button", { name: /Sampah \(1\)/ }));
    await user.click(await screen.findByRole("button", { name: "Hapus permanen: Makan siang" }));
    const purgeDlg = await screen.findByRole("alertdialog");
    await user.click(within(purgeDlg).getByRole("button", { name: "Hapus permanen" }));
    expect(await screen.findByText("Sampah kosong.")).toBeTruthy();
    expect(await db.transactions.count()).toBe(0);
  });

  it("hapus permanen dibatalkan kalau konfirmasi ditolak", async () => {
    const user = userEvent.setup();
    await seedWithTx({ deletedAt: NOW });
    await renderApp();
    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: /Sampah \(1\)/ }));
    await user.click(await screen.findByRole("button", { name: "Hapus permanen: Kopi" }));
    const purgeDlg = await screen.findByRole("alertdialog");
    await user.click(within(purgeDlg).getByRole("button", { name: "Batal" }));
    expect(await db.transactions.count()).toBe(1);
  });

  it("kosongkan sampah menghapus semua yang ada di sampah, transaksi aktif aman", async () => {
    const user = userEvent.setup();
    await seedWithTx({ id: "aktif", description: "Aktif" });
    await db.transactions.bulkAdd([
      { id: "d1", date: NOW, type: "expense", amount: 1, accountId: "cash", categoryId: "exp-1", description: "D1", createdAt: NOW, updatedAt: NOW, deletedAt: NOW },
      { id: "d2", date: NOW, type: "expense", amount: 2, accountId: "cash", categoryId: "exp-1", description: "D2", createdAt: NOW, updatedAt: NOW, deletedAt: NOW }
    ]);
    await renderApp();
    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: /Sampah \(2\)/ }));
    await user.click(await screen.findByRole("button", { name: /Kosongkan sampah/ }));
    const emptyDlg = await screen.findByRole("alertdialog");
    await user.click(within(emptyDlg).getByRole("button", { name: "Kosongkan sampah" }));
    expect(await screen.findByText("Sampah kosong.")).toBeTruthy();
    expect((await db.transactions.toArray()).map(t => t.id)).toEqual(["aktif"]);
  });

  it("transaksi di sampah tidak bisa dipulihkan ke rekening yang diarsipkan", async () => {
    const user = userEvent.setup();
    await seedDatabase();
    await db.transactions.add({ id: "x", date: NOW, type: "expense", amount: 20_000, accountId: "cash", categoryId: "exp-1", description: "Parkir", createdAt: NOW, updatedAt: NOW, deletedAt: NOW });
    await renderApp();
    await openPage(user, "Rekening");
    await user.click(within(await waitFor(() => accountCard("Tunai"))).getByRole("button", { name: /Arsipkan/ })); // saldo 0 (transaksi di sampah tidak dihitung)
    await screen.findByText(/Rekening diarsipkan \(1\)/);

    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: /Sampah \(1\)/ }));
    await user.click(await screen.findByRole("button", { name: "Pulihkan transaksi: Parkir" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Aktifkan kembali rekening "Tunai"/));
    expect((await db.transactions.get("x"))!.deletedAt).toBeInstanceOf(Date);
  });
});

describe("pengingat backup", () => {
  it("tidak muncul kalau belum ada transaksi", async () => {
    await renderApp();
    await screen.findByText("Ringkasan keuangan");
    expect(screen.queryByText(/Backup terakhir|belum pernah di-backup/)).toBeNull();
  });

  it("belum pernah backup -> banner; klik 'Backup sekarang' -> banner hilang & waktu tercatat", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toMatch(/belum pernah di-backup/);
    await user.click(within(banner).getByRole("button", { name: /Backup sekarang/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("family_finance_last_backup_at")).toBeTruthy();
  });

  it("backup > 7 hari -> banner menyebut jumlah hari; bisa ditutup untuk sesi ini", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    localStorage.setItem("family_finance_last_backup_at", new Date(Date.now() - 10 * 86_400_000).toISOString());
    await renderApp();
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toMatch(/10 hari lalu/);
    await user.click(within(banner).getByRole("button", { name: "Tutup pengingat" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("backup 3 hari lalu -> tidak ada banner", async () => {
    await seedWithTx();
    localStorage.setItem("family_finance_last_backup_at", new Date(Date.now() - 3 * 86_400_000).toISOString());
    await renderApp();
    await screen.findByText("Ringkasan keuangan");
    await waitFor(() => expect(screen.getByText("Kopi")).toBeTruthy()); // data sudah termuat
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("penyimpanan permanen (navigator.storage.persist)", () => {
  const mockStorage = (persisted: boolean, persistResult: boolean) => {
    const storage = { persisted: vi.fn().mockResolvedValue(persisted), persist: vi.fn().mockResolvedValue(persistResult) };
    Object.defineProperty(navigator, "storage", { value: storage, configurable: true });
    return storage;
  };

  it("diminta sekali saja setelah transaksi pertama disimpan, lalu status 'Aktif' di halaman backup", async () => {
    const user = userEvent.setup();
    const storage = mockStorage(false, true);
    await renderApp();
    await screen.findByText("Ringkasan keuangan");
    expect(storage.persist).not.toHaveBeenCalled(); // tidak minta izin saat app dibuka

    await addExpense(user, "10000", "Satu");
    await waitFor(() => expect(storage.persist).toHaveBeenCalledTimes(1));
    await addExpense(user, "20000", "Dua");
    expect(storage.persist).toHaveBeenCalledTimes(1);

    await openPage(user, "Backup & Restore");
    expect(await screen.findByText(/^Aktif\. Browser tidak akan menghapus/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Aktifkan" })).toBeNull();
  });

  it("ditolak browser -> status belum aktif + tombol manual; klik lagi tetap jujur soal hasilnya", async () => {
    const user = userEvent.setup();
    const storage = mockStorage(false, false);
    await renderApp();
    await openPage(user, "Backup & Restore");
    expect(await screen.findByText(/^Belum aktif\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Aktifkan" }));
    await waitFor(() => expect(storage.persist).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Browser belum memberi izin/));
  });

  it("browser tanpa dukungan -> pesan 'tidak didukung', tidak ada tombol, tidak crash", async () => {
    const user = userEvent.setup();
    await renderApp(); // jsdom: navigator.storage tidak ada
    await openPage(user, "Backup & Restore");
    expect(await screen.findByText(/^Tidak didukung browser ini/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Aktifkan" })).toBeNull();
    await addExpense(user, "5000", "Tetap jalan");
  });
});


describe("edit transaksi", () => {
  async function openEditKopi(user: ReturnType<typeof userEvent.setup>) {
    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: "Edit transaksi: Kopi" }));
    return screen.findByRole("form", { name: "Edit transaksi" });
  }
  const amountField = (form: HTMLElement) => within(form).getByLabelText("Nominal (Rp)") as HTMLInputElement;

  it("form terisi data lama; ubah nominal -> baris & saldo ikut berubah; createdAt tetap, updatedAt maju", async () => {
    const user = userEvent.setup();
    await seedWithTx(); // Kopi 20.000, Tunai, kategori Makan
    const before = (await db.transactions.toArray())[0];
    const { container } = await renderApp();
    await waitFor(() => expect(totalBalance(container)).toMatch(/20\.000/));

    const form = await openEditKopi(user);
    expect(amountField(form).value).toBe("20000");
    expect((within(form).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("Kopi");
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).value).toBe("exp-1");
    expect(within(form).getByRole("button", { name: "Simpan perubahan" })).toBeTruthy();

    await user.clear(amountField(form));
    await user.type(amountField(form), "35000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit transaksi" })).toBeNull());
    expect(await screen.findByText(/-Rp\s*35\.000/)).toBeTruthy();
    const after = (await db.transactions.toArray())[0];
    expect(after.id).toBe(before.id);
    expect(after.amount).toBe(35_000);
    expect(after.createdAt.getTime()).toBe(before.createdAt.getTime());
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await db.transactions.count()).toBe(1); // edit, bukan tambah baru

    await openPage(user, "Dashboard");
    await waitFor(() => expect(totalBalance(container)).toMatch(/35\.000/));
  });

  it("expense -> transfer: categoryId benar-benar hilang dari DB, saldo total tidak berubah", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    const { container } = await renderApp();
    const form = await openEditKopi(user);

    await user.click(within(form).getByRole("button", { name: "Transfer" }));
    await user.selectOptions(within(form).getByLabelText("Rekening tujuan"), "Rekening Bank");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit transaksi" })).toBeNull());

    const rec = (await db.transactions.toArray())[0];
    expect(rec).toMatchObject({ type: "transfer", accountId: "cash", toAccountId: "bank", amount: 20_000 });
    expect("categoryId" in rec).toBe(false);

    await openPage(user, "Dashboard");
    await waitFor(() => expect(totalBalance(container)).toMatch(/Rp\s*0$/)); // transfer antar rekening: total tetap 0
  });

  it("income -> expense: tujuan transfer tidak bocor, kategori harus dipilih ulang", async () => {
    const user = userEvent.setup();
    await seedWithTx({ type: "income", categoryId: "inc-0", description: "Kopi" });
    await renderApp();
    const form = await openEditKopi(user);
    await user.click(within(form).getByRole("button", { name: "Pengeluaran" }));
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).value).toBe(""); // kategori income direset
    await user.selectOptions(within(form).getByLabelText("Kategori"), "Makan");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(async () => expect((await db.transactions.toArray())[0]).toMatchObject({ type: "expense", categoryId: "exp-1" }));
  });

  it("validasi tampil di dalam modal (tidak menyimpan, modal tetap terbuka)", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const form = await openEditKopi(user);
    fireEvent.change(amountField(form), { target: { value: "0" } });
    fireEvent.submit(form); // melewati validasi native browser untuk menguji validasi aplikasi
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Nominal harus bilangan bulat/);
    expect((await db.transactions.toArray())[0].amount).toBe(20_000);
  });

  it("batal edit tidak membocorkan nilai lama ke form 'Catat transaksi'", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const form = await openEditKopi(user);
    await user.click(within(form).getByRole("button", { name: "Batal" }));
    await user.click(screen.getAllByRole("button", { name: /Tambah|Catat transaksi/ })[0]);
    const addForm = await screen.findByRole("form", { name: "Catat transaksi" });
    expect(amountField(addForm).value).toBe("");
    expect((within(addForm).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("");
    expect(within(addForm).getByRole("button", { name: "Simpan transaksi" })).toBeTruthy();
  });

  it("Urungkan mengembalikan isi sebelum edit", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const form = await openEditKopi(user);
    await user.clear(amountField(form));
    await user.type(amountField(form), "99000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(async () => expect((await db.transactions.toArray())[0].amount).toBe(20_000));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Perubahan dibatalkan/));
  });

  it("Urungkan ditolak kalau transaksi sudah dihapus/diubah sejak edit (tidak menghidupkan kembali yang terhapus)", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const form = await openEditKopi(user);
    await user.clear(amountField(form));
    await user.type(amountField(form), "99000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    const undo = await screen.findByRole("button", { name: "Urungkan" });

    const id = (await db.transactions.toArray())[0].id;
    await db.transactions.update(id, { deletedAt: new Date(), updatedAt: new Date() }); // dihapus dari "perangkat/tab lain"
    await user.click(undo);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/tidak bisa dibatalkan/));
    const rec = (await db.transactions.toArray())[0];
    expect(rec.deletedAt).toBeInstanceOf(Date);
    expect(rec.amount).toBe(99_000);
  });

  it("submit edit untuk transaksi yang sudah terhapus -> pesan jelas, tidak menghidupkan kembali", async () => {
    const user = userEvent.setup();
    await seedWithTx();
    await renderApp();
    const form = await openEditKopi(user);
    const id = (await db.transactions.toArray())[0].id;
    await db.transactions.update(id, { deletedAt: new Date() });
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/sudah tidak ada/));
    expect((await db.transactions.toArray())[0].deletedAt).toBeInstanceOf(Date);
  });

  it("transaksi di rekening yang diarsipkan tidak bisa diedit", async () => {
    const user = userEvent.setup();
    await seedWithTx(); // Kopi -20.000 di Tunai
    await db.transactions.add({ id: "fix", date: NOW, type: "income", amount: 20_000, accountId: "cash", categoryId: "inc-0", description: "Koreksi", createdAt: NOW, updatedAt: NOW });
    await renderApp(); // Tunai saldo 0 -> boleh diarsipkan
    await openPage(user, "Rekening");
    await user.click(within(await waitFor(() => accountCard("Tunai"))).getByRole("button", { name: /Arsipkan/ }));
    await screen.findByText(/Rekening diarsipkan \(1\)/);

    await openPage(user, "Transaksi");
    await user.click(await screen.findByRole("button", { name: "Edit transaksi: Kopi" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Aktifkan kembali rekening "Tunai" dulu sebelum mengedit/));
    expect(screen.queryByRole("form", { name: "Edit transaksi" })).toBeNull();
  });
});

describe("PWA (event dari service worker)", () => {
  it("'offline ready' -> notifikasi singkat", async () => {
    await renderApp();
    window.dispatchEvent(new CustomEvent("pwa:offline-ready"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/siap dipakai offline/));
  });

  it("versi baru -> tombol 'Muat ulang' persisten di sidebar + di notifikasi; update hanya jalan saat diklik", async () => {
    const user = userEvent.setup();
    await renderApp();
    expect(screen.queryByRole("button", { name: /Versi baru tersedia/ })).toBeNull();

    const update = vi.fn();
    window.dispatchEvent(new CustomEvent("pwa:need-refresh", { detail: { update } }));
    const sidebarBtn = await screen.findByRole("button", { name: /Versi baru tersedia/ });
    expect(update).not.toHaveBeenCalled(); // tidak reload otomatis: form yang sedang diisi aman

    await user.click(sidebarBtn);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("tombol 'Muat ulang' di notifikasi juga memanggil update", async () => {
    const user = userEvent.setup();
    await renderApp();
    const update = vi.fn();
    window.dispatchEvent(new CustomEvent("pwa:need-refresh", { detail: { update } }));
    await user.click(await screen.findByRole("button", { name: "Muat ulang" }));
    expect(update).toHaveBeenCalledTimes(1);
  });
});


describe("sinkronisasi saat tab kembali terlihat", () => {
  it("perubahan dari tab/jendela lain muncul setelah tab ini kembali aktif; tab tersembunyi tidak memuat ulang", async () => {
    const user = userEvent.setup();
    await renderApp();
    expect(screen.queryByText("Dari tab lain")).toBeNull();
    await db.transactions.add({ id: "x", date: new Date(), type: "expense", amount: 12_345, accountId: "bank", categoryId: "exp-1", description: "Dari tab lain", createdAt: new Date(), updatedAt: new Date() });

    const vis = vi.spyOn(document, "visibilityState", "get");
    vis.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(r => setTimeout(r, 50));
    expect(screen.queryByText("Dari tab lain")).toBeNull(); // masih tersembunyi: tidak dimuat ulang

    vis.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("Dari tab lain")).toBeTruthy();
    expect(user).toBeTruthy();
  });
});
