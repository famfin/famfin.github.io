import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DonateCard } from "./DonateCard";

describe("DonateCard (QRIS)", () => {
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
