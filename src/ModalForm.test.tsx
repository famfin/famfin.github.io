import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModalForm } from "./ModalForm";

function setup(extra: Partial<Parameters<typeof ModalForm>[0]> = {}) {
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
  const onClose = vi.fn();
  render(
    <ModalForm label="Form uji" title="Judul" subtitle="Sub judul" submitLabel="Simpan" onSubmit={onSubmit} onClose={onClose} {...extra}>
      <label>Isi<input /></label>
    </ModalForm>
  );
  return { onSubmit, onClose };
}

describe("ModalForm", () => {
  it("merender form beraksesibilitas, judul, subjudul, isi, dan tombol", () => {
    setup();
    expect(screen.getByRole("form", { name: "Form uji" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Judul" })).toBeTruthy();
    expect(screen.getByText("Sub judul")).toBeTruthy();
    expect(screen.getByLabelText("Isi")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Batal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Simpan" }).getAttribute("type")).toBe("submit");
  });

  it("tanpa subtitle tidak ada paragraf kosong; error tampil sebagai alert", () => {
    setup({ subtitle: undefined, error: "Nominal harus > 0" });
    expect(document.querySelector(".modal-header p")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Nominal harus > 0");
  });

  it("tidak ada alert kalau error kosong", () => {
    setup({ error: "" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("submit memanggil onSubmit; Batal dan Tutup memanggil onClose", async () => {
    const user = userEvent.setup();
    const { onSubmit, onClose } = setup();
    await user.click(screen.getByRole("button", { name: "Simpan" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Batal" }));
    await user.click(screen.getByRole("button", { name: "Tutup" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("mouse-down di latar menutup; di dalam form tidak", () => {
    const { onClose } = setup();
    fireEvent.mouseDown(screen.getByLabelText("Isi"));
    fireEvent.mouseDown(screen.getByRole("form", { name: "Form uji" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
