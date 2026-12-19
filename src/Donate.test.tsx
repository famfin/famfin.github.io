import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DonateCard } from "./DonateCard";

describe("DonateCard (QRIS)", () => {
  it("gambar QRIS tidak dipaksa persegi (poster portrait harus tampil utuh dan cukup besar untuk discan)", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    const rule = css.match(/\.donate-qr\{[^}]*\}/)?.[0] ?? "";
    expect(rule).not.toBe("");
    expect(rule).not.toMatch(/aspect-ratio:\s*1\s*[;}]/);
    expect(rule).toMatch(/object-fit:contain/);
    expect(rule).toMatch(/width:min\(100%,\s*(3[4-9]\d|[4-9]\d\d)px\)/);
  });
  afterEach(() => { delete (window as unknown as { Capacitor?: unknown }).Capacitor; });
  it("tidak tampil di aplikasi Android (Play Store), walau QRIS tersedia", () => {
    (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" };
    const { container } = render(<DonateCard enabled />);
    expect(container.childElementCount).toBe(0);
  });
  it("tidak menampilkan apa pun kalau QRIS belum disiapkan", () => {
    const { container } = render(<DonateCard enabled={false} />);
    expect(container.childElementCount).toBe(0);
  });
  it("membuka dialog berisi gambar QRIS lokal, bisa disimpan, bisa ditutup", () => {
    render(<DonateCard enabled />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /traktir kopi/i }));
    const dlg = screen.getByRole("dialog", { name: /donasi lewat qris/i });
    const img = screen.getByAltText(/qris untuk donasi famfin/i) as HTMLImageElement;
    expect(img.getAttribute("src")).toMatch(/qris\.png$/);
    expect(img.getAttribute("src")).not.toMatch(/^https?:/); // lokal, bukan request pihak ketiga
    const save = screen.getByRole("link", { name: /simpan gambar/i });
    expect(save.getAttribute("download")).toBe("qris-famfin.png");
    expect(dlg.textContent).toMatch(/tidak mencatat siapa yang berdonasi/);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("klik latar menutup dialog", () => {
    const { container } = render(<DonateCard enabled />);
    fireEvent.click(screen.getByRole("button", { name: /traktir kopi/i }));
    fireEvent.mouseDown(container.querySelector(".modal-backdrop")!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
