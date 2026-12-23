import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type Transaction } from "./db";
import { monthKeyLocal } from "./dateUtils";
import { shiftMonth, monthLabel, monthLabelShort } from "./budgetRules";

const THIS = monthKeyLocal(new Date());
const PREV = shiftMonth(THIS, -1);
const PREV2 = shiftMonth(THIS, -2);
const dateIn = (month: string, day = 15) => { const [y, m] = month.split("-").map(Number); return new Date(y, m - 1, day, 12); };
const rp = (n: number) => new RegExp(`Rp\\s*${n.toLocaleString("id-ID")}`);
type User = ReturnType<typeof userEvent.setup>;

const t = (id: string, type: "income" | "expense", month: string, amount: number, categoryId: string): Transaction => ({
  id, date: dateIn(month), type, amount, accountId: "cash", categoryId, description: id, createdAt: new Date(), updatedAt: new Date()
});

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openReports(user: User) {
  await user.click(screen.getByRole("button", { name: "Laporan" }));
  await screen.findByRole("heading", { level: 2, name: "Laporan" });
}
const card = (title: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".summary-card")).find(c => c.querySelector(".card-top span")?.textContent === title);
  if (!found) throw new Error(`Kartu "${title}" tidak ditemukan`);
  return found;
};
const trendRow = (month: string) => screen.getByRole("group", { name: `Tren ${monthLabelShort(month)}` });

beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); await seedDatabase(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("halaman Laporan", () => {
  it("bulan berjalan: kartu, catatan 'belum final', laju pengeluaran, tren (periode kosong di awal dibuang), rincian kategori", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("gaji", "income", THIS, 5_000_000, "inc-0"),
      t("makan", "expense", THIS, 800_000, "exp-1"),
      t("ojek", "expense", THIS, 200_000, "exp-2"),
      t("gaji-lalu", "income", PREV, 4_000_000, "inc-0"),
      t("makan-lalu", "expense", PREV, 500_000, "exp-1")
    ]);
    await renderApp();
    await openReports(user);

    expect(card("Pemasukan").textContent).toMatch(rp(5_000_000));
    expect(card("Pengeluaran").textContent).toMatch(rp(1_000_000));
    expect(screen.getByRole("group", { name: "Laju pengeluaran" })).toBeTruthy(); // hanya ada untuk periode berjalan
    expect(card("Surplus").textContent).toMatch(rp(4_000_000));
    expect(card("Sisa dari pemasukan").textContent).toMatch(/80%/);
    expect(screen.getByText("Bulan berjalan: angka belum final.")).toBeTruthy();

    // Data pertama ada di bulan lalu, jadi 4 bulan kosong sebelumnya tidak ditampilkan.
    const rows = screen.getAllByRole("group", { name: /^Tren / });
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute("aria-label")).toBe(`Tren ${monthLabelShort(PREV)}`);
    expect(rows[1].getAttribute("aria-label")).toBe(`Tren ${monthLabelShort(THIS)}`);
    expect(screen.queryByRole("group", { name: `Tren ${monthLabelShort(shiftMonth(THIS, -5))}` })).toBeNull();
    expect(trendRow(THIS).textContent).toMatch(/Masuk Rp\s*5\.000\.000/);
    expect(trendRow(THIS).textContent).toMatch(/Keluar Rp\s*1\.000\.000/);
    expect(trendRow(THIS).textContent).toMatch(/Surplus Rp\s*4\.000\.000/);
    expect(trendRow(PREV).textContent).toMatch(/Keluar Rp\s*500\.000/);

    expect(screen.getByRole("group", { name: "Pengeluaran Makan" }).textContent).toMatch(/Rp\s*800\.000 · 80%/);
    expect(screen.getByRole("group", { name: "Pengeluaran Transportasi" }).textContent).toMatch(/Rp\s*200\.000 · 20%/);
    const order = screen.getAllByRole("group", { name: /^Pengeluaran / }).map(g => g.getAttribute("aria-label"));
    expect(order).toEqual(["Pengeluaran Makan", "Pengeluaran Transportasi"]);
  });

  it("bulan lalu: perbandingan pengeluaran 'Naik X%' dibanding bulan sebelumnya, tanpa catatan 'belum final'", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("g", "income", PREV, 4_000_000, "inc-0"), t("m", "expense", PREV, 500_000, "exp-1"),
      t("m2", "expense", PREV2, 400_000, "exp-1")
    ]);
    await renderApp();
    await openReports(user);
    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    await screen.findByText(monthLabel(PREV));
    expect(screen.queryByText("Bulan berjalan: angka belum final.")).toBeNull();
    expect(card("Pengeluaran").textContent).toMatch(new RegExp(`Naik 25% dibanding ${monthLabel(PREV2)}`));
    expect(card("Surplus").textContent).toMatch(rp(3_500_000));
    expect(card("Sisa dari pemasukan").textContent).toMatch(/88%/); // 87,5 dibulatkan

    await user.click(screen.getByRole("button", { name: "Kembali ke bulan ini" }));
    expect(await screen.findByText(monthLabel(THIS))).toBeTruthy();
  });

  it("pengeluaran turun / sama / tanpa pembanding", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("a", "expense", PREV, 300_000, "exp-1"), t("b", "expense", PREV2, 400_000, "exp-1"),   // turun 25%
      t("c", "expense", shiftMonth(THIS, -3), 300_000, "exp-1")                              // PREV2 vs -3: lihat di bawah
    ]);
    await renderApp();
    await openReports(user);
    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    expect(card("Pengeluaran").textContent).toMatch(/Turun 25% dibanding/);

    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" })); // PREV2 (400) vs -3 (300) -> naik 33%
    expect(card("Pengeluaran").textContent).toMatch(/Naik 33% dibanding/);

    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" })); // -3 (300) vs -4 (0) -> tidak ada pembanding
    expect(card("Pengeluaran").textContent).not.toMatch(/dibanding/);
    expect(card("Pengeluaran").textContent).toMatch(/Uang keluar/);
  });

  it("defisit: kartu berubah jadi 'Defisit' dan rasio sisa negatif; tanpa pemasukan -> '—'", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([t("g", "income", PREV, 100_000, "inc-0"), t("m", "expense", PREV, 300_000, "exp-1"), t("m2", "expense", PREV2, 50_000, "exp-1")]);
    await renderApp();
    await openReports(user);
    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    expect(card("Defisit").textContent).toMatch(rp(200_000));
    expect(card("Sisa dari pemasukan").textContent).toMatch(/-200%/);
    expect(trendRow(PREV).textContent).toMatch(/Defisit Rp\s*200\.000/);

    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" })); // PREV2: hanya pengeluaran
    expect(card("Sisa dari pemasukan").textContent).toMatch(/—/);
    expect(card("Sisa dari pemasukan").textContent).toMatch(/Belum ada pemasukan/);
  });

  it("transfer dan transaksi di sampah tidak masuk laporan", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("ok", "expense", THIS, 10_000, "exp-1"),
      { ...t("sampah", "expense", THIS, 777_000, "exp-1"), deletedAt: new Date() },
      { ...t("tf", "expense", THIS, 888_000, "exp-1"), type: "transfer", categoryId: undefined, toAccountId: "bank" }
    ]);
    await renderApp();
    await openReports(user);
    expect(card("Pengeluaran").textContent).toMatch(rp(10_000));
    expect(card("Pengeluaran").textContent).not.toMatch(/777|888/);
    expect(card("Pemasukan").textContent).toMatch(/Rp\s*0/);
  });

  it("belum ada transaksi: pesan kosong, tanpa kartu", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openReports(user);
    expect(await screen.findByText(/Laporan akan terisi setelah kamu mencatat/)).toBeTruthy();
    expect(document.querySelectorAll(".summary-card")).toHaveLength(0);
  });

  it("bulan terpilih tanpa pengeluaran: rincian kategori menampilkan pesan kosong, tren tetap tampil", async () => {
    // Bulan berjalan dibandingkan dengan N hari pertama bulan lalu (N = hari berjalan). Kalau tes jalan tanggal >= 15,
    // transaksi bertanggal 15 bulan lalu ikut dihitung dan kategorinya tampil dengan jumlah 0 (bukan pesan kosong).
    // Kunci tanggal ke-10 supaya hasilnya sama di semua hari. Hanya Date yang dipalsukan, timer lain tetap jalan.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dateIn(THIS, 10));
    const user = userEvent.setup();
    await db.transactions.add(t("lalu", "expense", PREV, 1000, "exp-1"));
    await renderApp();
    await openReports(user);
    expect(await screen.findByText("Belum ada pengeluaran di bulan ini.")).toBeTruthy();
    expect(screen.getAllByRole("group", { name: /^Tren / })).toHaveLength(2); // bulan lalu (ada data) + bulan terpilih
    expect(trendRow(PREV).textContent).toMatch(/Keluar Rp\s*1\.000/);
  });

  it("klik kategori membuka daftar transaksinya, klik lagi menutup; kategori tanpa pengeluaran tidak bisa dibuka", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("makan-a", "expense", THIS, 800_000, "exp-1"),
      t("makan-b", "expense", THIS, 50_000, "exp-1"),
      t("ojek", "expense", THIS, 200_000, "exp-2"),
      t("makan-lalu", "expense", PREV, 10_000, "exp-1"),
      t("ojek-lalu", "expense", PREV, 20_000, "exp-3")
    ]);
    await renderApp();
    await openReports(user);
    const makan = screen.getByRole("group", { name: "Pengeluaran Makan" });
    expect(within(makan).queryByRole("list")).toBeNull();
    await user.click(within(makan).getByRole("button", { expanded: false }));
    const list = within(makan).getByRole("list", { name: "Transaksi Makan" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(list.textContent).toMatch(/makan-a/);
    expect(list.textContent).toMatch(rp(800_000));
    expect(list.textContent).not.toMatch(/ojek/);
    await user.click(within(makan).getByRole("button", { expanded: true }));
    expect(within(makan).queryByRole("list")).toBeNull();
  });

  it("klik transaksi di rincian kategori membuka form edit; ganti kategori langsung memindahkan angkanya di laporan", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([t("salah-kategori", "expense", THIS, 300_000, "exp-1"), t("aman", "expense", THIS, 100_000, "exp-1")]);
    await renderApp();
    await openReports(user);
    await user.click(within(screen.getByRole("group", { name: "Pengeluaran Makan" })).getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Edit transaksi: salah-kategori" }));
    const form = await screen.findByRole("form", { name: "Edit transaksi" });
    expect((within(form).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("salah-kategori");
    await user.selectOptions(within(form).getByLabelText("Kategori"), "Transportasi");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit transaksi" })).toBeNull());
    await waitFor(() => expect(screen.getByRole("group", { name: "Pengeluaran Transportasi" }).textContent).toMatch(rp(300_000)));
    expect(screen.getByRole("group", { name: "Pengeluaran Makan" }).textContent).toMatch(rp(100_000));
    expect(screen.getByRole("heading", { name: "Laporan", level: 2 })).toBeTruthy(); // tetap di halaman Laporan
  });

  it("bulan lalu: tanpa panel laju; unduh CSV mengunduh file bernama sesuai periode", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([t("g", "income", PREV, 4_000_000, "inc-0"), t("m", "expense", PREV, 500_000, "exp-1")]);
    const created: Blob[] = [];
    const urlApi = URL as unknown as { createObjectURL: (b: Blob) => string; revokeObjectURL: (u: string) => void };
    const origCreate = urlApi.createObjectURL, origRevoke = urlApi.revokeObjectURL;
    urlApi.createObjectURL = (b: Blob) => { created.push(b); return "blob:test"; };
    urlApi.revokeObjectURL = () => {};
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
    try {
      await renderApp();
      await openReports(user);
      expect(screen.getByRole("group", { name: "Laju pengeluaran" })).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
      await screen.findByText(monthLabel(PREV));
      expect(screen.queryByRole("group", { name: "Laju pengeluaran" })).toBeNull();

      await user.click(screen.getByRole("button", { name: /Unduh CSV/ }));
      expect(filename).toBe(`famfin-laporan-${PREV}.csv`);
      expect(created).toHaveLength(1);
      expect(created[0].type).toMatch(/text\/csv/);
    } finally {
      urlApi.createObjectURL = origCreate; urlApi.revokeObjectURL = origRevoke;
    }
  });

  it("bulan lalu: tiap kategori menampilkan naik/turun/baru dibanding periode sebelumnya", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      t("m", "expense", PREV, 500_000, "exp-1"), t("o", "expense", PREV, 30_000, "exp-2"),   // PREV: Makan 500, Transportasi 30
      t("m2", "expense", PREV2, 400_000, "exp-1"), t("h", "expense", PREV2, 80_000, "exp-7")  // PREV2: Makan 400, Hiburan 80
    ]);
    await renderApp();
    await openReports(user);
    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    await screen.findByText(monthLabel(PREV));
    expect(screen.getByRole("group", { name: "Pengeluaran Makan" }).textContent).toMatch(/Naik Rp\s*100\.000 \(\+25%\)/);
    expect(screen.getByRole("group", { name: "Pengeluaran Transportasi" }).textContent).toMatch(/Baru/);
    const hilang = screen.getByRole("group", { name: "Pengeluaran Hiburan" }); // dipakai bulan lalu, nol sekarang
    expect(hilang.textContent).toMatch(/Turun Rp\s*80\.000 \(−100%\)/);
    expect(within(hilang).queryByRole("button")).toBeNull(); // tidak ada transaksi untuk dibuka
  });

  it("tombol Unduh CSV nonaktif kalau periode terpilih tidak punya transaksi", async () => {
    const user = userEvent.setup();
    await db.transactions.add(t("lalu", "expense", PREV, 1000, "exp-1"));
    await renderApp();
    await openReports(user);
    expect((screen.getByRole("button", { name: /Unduh CSV/ }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    expect((screen.getByRole("button", { name: /Unduh CSV/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Tentang FamFin", () => {
  it("sidebar bermerek FamFin; halaman Backup memuat tagline, catatan offline, versi, dan tautan lisensi", async () => {
    const user = userEvent.setup();
    await renderApp();
    const brand = document.querySelector(".brand")!;
    expect(brand.textContent).toMatch(/FamFin/);
    expect(brand.textContent).not.toMatch(/Family Finance/);

    await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
    const about = (await screen.findByText("Tentang FamFin")).closest(".about") as HTMLElement;
    expect(about.textContent).toContain("catatan keuangan keluarga yang simpel, privat, dan gratis");
    expect(about.textContent).toContain("Tanpa daftar akun, bisa dipakai offline setelah pemuatan pertama.");
    expect(about.textContent).toMatch(/Pertama kali dibuka butuh internet/); // klarifikasi jujur soal "tanpa internet"
    expect(about.textContent).toMatch(/Versi \d+\.\d+\.\d+/);
    const link = within(about).getByRole("link", { name: "Lisensi pihak ketiga" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toMatch(/THIRD_PARTY_NOTICES\.txt$/);
    expect(link.rel).toMatch(/noopener/);
    const privacy = within(about).getByRole("link", { name: "Kebijakan privasi" }) as HTMLAnchorElement;
    expect(privacy.getAttribute("href")).toMatch(/privacy\.html$/);
    expect(privacy.rel).toMatch(/noopener/);
  });
});
