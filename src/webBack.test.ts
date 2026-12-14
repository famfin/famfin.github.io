import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initWebBack } from "./webBack";

const pop = () => window.dispatchEvent(new PopStateEvent("popstate"));

describe("initWebBack", () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { vi.useFakeTimers(); history.replaceState(null, ""); });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("memasang satu entri penjaga di riwayat, tidak dobel kalau dipanggil lagi", () => {
    const push = vi.spyOn(history, "pushState");
    cleanup = initWebBack(() => false);
    expect(push).toHaveBeenCalledTimes(1);
    expect((history.state as { famfinBackGuard?: boolean }).famfinBackGuard).toBe(true);
    const c2 = initWebBack(() => false);
    expect(push).toHaveBeenCalledTimes(1);
    c2();
  });

  it("Back yang ditangani (true): penjaga dipasang lagi dan tidak keluar", () => {
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    const onBack = vi.fn(() => true);
    cleanup = initWebBack(onBack);
    history.replaceState(null, ""); // simulasi penjaga terlepas oleh Back
    const push = vi.spyOn(history, "pushState");
    pop();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
  });

  it("Back tidak ditangani (false): keluar lewat history.back(), lalu penjaga dipasang lagi kalau halaman masih ada", () => {
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    cleanup = initWebBack(() => false);
    history.replaceState(null, "");
    pop();
    expect(back).toHaveBeenCalledTimes(1);
    const push = vi.spyOn(history, "pushState");
    vi.advanceTimersByTime(300);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("setelah cleanup, popstate tidak memanggil handler lagi", () => {
    const onBack = vi.fn(() => true);
    const c = initWebBack(onBack);
    c();
    pop();
    expect(onBack).not.toHaveBeenCalled();
  });
});
