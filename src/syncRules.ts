// Aturan keputusan sinkron (murni, tanpa jaringan/database) supaya mudah diuji.
//
// Model: Drive menyimpan SATU snapshot terenkripsi. Setiap perangkat mengingat dua hal dari sync terakhirnya:
//   remoteMarker = penanda versi file di Drive saat itu, localHash = sidik jari data lokal saat itu.
// Dari situ: remote berubah? lokal berubah? Kalau dua-duanya berubah, TIDAK ada penggabungan otomatis: pengguna memilih satu sisi.

export interface SyncState {
  remoteMarker: string;
  localHash: string;
  /** ISO, waktu sync berhasil terakhir di perangkat ini */
  at: string;
}

export type SyncPlan =
  | { action: "noop" }
  | { action: "upload" }
  | { action: "download" }
  | { action: "choose"; reason: "first" | "both-changed" };

export interface PlanInput {
  /** penanda file di Drive, null = belum ada file */
  remote: string | null;
  state: SyncState | null;
  localHash: string;
  /** true = perangkat ini belum berisi data buatan pengguna (baru dipasang) */
  localEmpty: boolean;
}

export function planSync({ remote, state, localHash, localEmpty }: PlanInput): SyncPlan {
  if (remote === null) return { action: "upload" };
  if (state === null) return localEmpty ? { action: "download" } : { action: "choose", reason: "first" };
  const remoteChanged = remote !== state.remoteMarker;
  const localChanged = localHash !== state.localHash;
  if (remoteChanged && localChanged) return { action: "choose", reason: "both-changed" };
  if (remoteChanged) return { action: "download" };
  if (localChanged) return { action: "upload" };
  return { action: "noop" };
}
