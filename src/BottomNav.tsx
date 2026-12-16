import { ArrowLeftRight, BarChart3, LayoutDashboard, Menu, PiggyBank } from "lucide-react";

export type BottomNavPage = "dashboard" | "transactions" | "budgets" | "reports";

interface Props {
  activePage: string;
  onSelect: (page: BottomNavPage) => void;
  onOpenMenu: () => void;
}

const ITEMS: { id: BottomNavPage; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Beranda", icon: LayoutDashboard },
  { id: "transactions", label: "Transaksi", icon: ArrowLeftRight },
  { id: "budgets", label: "Anggaran", icon: PiggyBank },
  { id: "reports", label: "Laporan", icon: BarChart3 }
];

/** Bilah navigasi bawah khusus layar HP (<= 720px) untuk akses cepat satu tangan. */
export function BottomNav({ activePage, onSelect, onOpenMenu }: Props) {
  const isMore = !ITEMS.some(i => i.id === activePage);
  return (
    <nav className="bottom-nav" aria-label="Navigasi cepat">
      {ITEMS.map(item => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-item ${activePage === item.id ? "active" : ""}`}
            onClick={() => onSelect(item.id)}
          >
            <Icon size={19} />
            <span>{item.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={`bottom-nav-item ${isMore ? "active" : ""}`}
        onClick={onOpenMenu}
      >
        <Menu size={19} />
        <span>Lainnya</span>
      </button>
    </nav>
  );
}
