import { Plus, Pencil, Archive, ArchiveRestore, Trash2, Tags } from "lucide-react";
import type { Category } from "./db";
import { CATEGORY_TYPES, CATEGORY_TYPE_LABEL, describeUsage, usageOf, type CategoryType, type CategoryUsage } from "./categoryRules";
import { Empty } from "./components";

interface Props {
  categories: Category[];
  usage: Map<string, CategoryUsage>;
  onAdd: (type: CategoryType) => void;
  onRename: (c: Category) => void;
  onArchive: (c: Category) => void;
  onUnarchive: (c: Category) => void;
  onDelete: (c: Category) => void;
}

export function CategoryPage(p: Props) {
  return (
    <section className="content">
      <div className="section-heading">
        <div><h2>Kategori</h2><p>Atur sendiri kategori untuk transaksi, anggaran, dan tagihan.</p></div>
      </div>

      {CATEGORY_TYPES.map(type => {
        const all = p.categories.filter(c => c.type === type);
        const active = all.filter(c => c.isActive);
        const archived = all.filter(c => !c.isActive);
        const label = CATEGORY_TYPE_LABEL[type];
        return (
          <div className="panel unbudgeted" key={type} role="group" aria-label={`Kategori ${label}`}>
            <div className="panel-heading">
              <div><h3>{label}</h3><p>{active.length} aktif{archived.length ? ` · ${archived.length} diarsipkan` : ""}</p></div>
              <button className="primary-button small" aria-label={`Tambah kategori ${label.toLowerCase()}`} onClick={() => p.onAdd(type)}><Plus size={15} /> Tambah</button>
            </div>
            {active.length === 0 && <Empty text={`Belum ada kategori ${label.toLowerCase()}.`} />}
            {active.map(c => (
              <div className="account-row" key={c.id}>
                <div className="account-avatar"><Tags size={17} /></div>
                <div className="account-info"><strong>{c.name}</strong><small>{describeUsage(usageOf(p.usage, c.id))}</small></div>
                <button className="icon-button" title="Ubah nama" aria-label={`Ubah nama kategori ${c.name}`} onClick={() => p.onRename(c)}><Pencil size={16} /></button>
                <button className="icon-button" title="Arsipkan" aria-label={`Arsipkan kategori ${c.name}`} onClick={() => p.onArchive(c)}><Archive size={16} /></button>
                <button className="icon-button danger" title="Hapus" aria-label={`Hapus kategori ${c.name}`} onClick={() => p.onDelete(c)}><Trash2 size={16} /></button>
              </div>
            ))}
            {archived.length > 0 && (
              <>
                <h3 className="section-sub">Diarsipkan</h3>
                {archived.map(c => (
                  <div className="account-row" key={c.id}>
                    <div className="account-info"><strong>{c.name}</strong><small>{describeUsage(usageOf(p.usage, c.id))} · tidak muncul di pilihan baru</small></div>
                    <button className="icon-button" title="Ubah nama" aria-label={`Ubah nama kategori ${c.name}`} onClick={() => p.onRename(c)}><Pencil size={16} /></button>
                    <button className="secondary-button small" aria-label={`Aktifkan kategori ${c.name}`} onClick={() => p.onUnarchive(c)}><ArchiveRestore size={13} /> Aktifkan</button>
                    <button className="icon-button danger" title="Hapus" aria-label={`Hapus kategori ${c.name}`} onClick={() => p.onDelete(c)}><Trash2 size={16} /></button>
                  </div>
                ))}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
