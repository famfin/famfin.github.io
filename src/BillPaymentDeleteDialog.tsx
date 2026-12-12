interface Props {
  ruleName: string;
  /** Jatuh tempo yang dulu dilunasi pembayaran ini, sudah diformat untuk dibaca */
  dueLabel: string;
  onRewind: () => void;
  onKeepSchedule: () => void;
  onCancel: () => void;
}

/**
 * Pilihan saat menghapus transaksi yang merupakan pembayaran tagihan rutin. Tiga jalan, jadi bukan confirm() bawaan browser:
 * hapus + mundurkan jadwal, hapus saja, atau batal.
 */
export function BillPaymentDeleteDialog({ ruleName, dueLabel, onRewind, onKeepSchedule, onCancel }: Props) {
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bill-delete-title" aria-describedby="bill-delete-desc">
        <div className="modal-header">
          <div>
            <h2 id="bill-delete-title">Hapus pembayaran tagihan?</h2>
            <p id="bill-delete-desc">
              Transaksi ini adalah pembayaran tagihan “{ruleName}” untuk jatuh tempo {dueLabel}. Kalau dihapus tapi jadwal tidak dimundurkan,
              tagihan tetap tampak sudah lunas padahal catatannya hilang.
            </p>
          </div>
        </div>
        <div className="modal-actions stacked">
          <button type="button" className="primary-button" onClick={onRewind}>Hapus &amp; mundurkan jadwal ke {dueLabel}</button>
          <button type="button" className="secondary-button" onClick={onKeepSchedule}>Hapus saja (jadwal tetap)</button>
          <button type="button" className="text-button" onClick={onCancel}>Batal</button>
        </div>
      </div>
    </div>
  );
}
