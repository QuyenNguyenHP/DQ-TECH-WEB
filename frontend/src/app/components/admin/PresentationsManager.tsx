import { useEffect, useState } from "react";
import { Plus, Edit, Trash2, ExternalLink, Presentation as PresentationIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { presentations as builtInPresentations, presentationUrl, type Presentation } from "../../data/presentations";
import {
  createPresentation,
  deletePresentation,
  fetchAdminPresentations,
  updatePresentation,
  uploadDeckFiles,
} from "../../lib/contentApi";
import { PresentationModal, type PresentationSaveInput } from "./PresentationModal";

const errorText = (error: unknown) => {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw);
    return parsed.detail || parsed.message || raw;
  } catch {
    return raw;
  }
};

export function PresentationsManager() {
  const [items, setItems] = useState<Presentation[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Presentation | null>(null);
  const [showModal, setShowModal] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      setItems(await fetchAdminPresentations());
    } catch (error) {
      toast.error("Không tải được danh sách bài thuyết trình.");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async ({ presentation, files }: PresentationSaveInput, onProgress: (d: number, t: number) => void) => {
    try {
      if (!editing) {
        // Created as a draft first; it is published only once all files are in place.
        await createPresentation({ ...presentation, status: "draft" });
      }
      if (files.length) {
        await uploadDeckFiles(presentation.slug, files, onProgress);
      }
      await updatePresentation(presentation);
      toast.success(editing ? "Đã cập nhật bài thuyết trình." : "Đã tạo bài thuyết trình.");
      setShowModal(false);
      setEditing(null);
    } catch (error) {
      toast.error(`Không lưu được: ${errorText(error)}`);
      console.error(error);
      throw error;
    } finally {
      void load();
    }
  };

  const handleTogglePublish = async (p: Presentation) => {
    try {
      await updatePresentation({ ...p, status: p.status === "published" ? "draft" : "published" });
      await load();
    } catch (error) {
      toast.error(`Không cập nhật được: ${errorText(error)}`);
    }
  };

  const handleDelete = async (p: Presentation) => {
    if (!confirm(`Xóa bài "${p.title}" cùng toàn bộ file HTML và assets của nó? Không thể hoàn tác.`)) return;
    try {
      await deletePresentation(p.slug);
      toast.success("Đã xóa bài thuyết trình.");
      await load();
    } catch (error) {
      toast.error(`Không xóa được: ${errorText(error)}`);
    }
  };

  const sorted = [...items].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const takenSlugs = [...items, ...builtInPresentations].map((p) => p.slug);

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-white">Bài thuyết trình</h2>
          <p className="text-gray-400 text-sm mt-1">
            {items.length} bài tải lên · {builtInPresentations.length} bài có sẵn trong mã nguồn
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          className="bg-[#3B82F6] hover:bg-blue-500 text-white border-0 rounded-xl shadow-lg shadow-blue-500/30"
        >
          <Plus className="w-4 h-4 mr-2" />
          Thêm bài thuyết trình
        </Button>
      </div>

      {loading ? (
        <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-12 text-center text-gray-400">Đang tải dữ liệu...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {sorted.map((p) => (
            <PresentationCard
              key={p.slug}
              p={p}
              actions={
                <>
                  <button
                    onClick={() => void handleTogglePublish(p)}
                    className={`rounded-lg border px-2 py-1 text-xs font-medium ${
                      p.status === "published"
                        ? "border-blue-500/20 bg-blue-500/10 text-blue-300"
                        : "border-amber-500/20 bg-amber-500/10 text-amber-300"
                    }`}
                  >
                    {p.status === "published" ? "Đang hiển thị" : "Nháp · Xuất bản"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setEditing(p);
                        setShowModal(true);
                      }}
                      className="p-2 text-blue-400 hover:bg-blue-500/10 rounded-lg transition-colors"
                      aria-label="Sửa"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void handleDelete(p)}
                      className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                      aria-label="Xóa"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </>
              }
            />
          ))}
          {builtInPresentations.map((p) => (
            <PresentationCard
              key={p.slug}
              p={p}
              actions={<span className="text-xs text-gray-500">Có sẵn trong mã nguồn (public/decks)</span>}
            />
          ))}
        </div>
      )}

      {showModal && (
        <PresentationModal
          presentation={editing}
          takenSlugs={takenSlugs}
          onClose={() => {
            setShowModal(false);
            setEditing(null);
          }}
          onSave={handleSave}
        />
      )}
    </div>
  );
}

function PresentationCard({ p, actions }: { p: Presentation; actions: React.ReactNode }) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl overflow-hidden hover:border-[#3B82F6]/40 transition-all">
      <a href={presentationUrl(p)} target="_blank" rel="noopener" className="block relative aspect-[16/9] bg-[#0A0D11] group">
        {p.cover ? (
          <img src={p.cover} alt={p.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <PresentationIcon className="w-10 h-10 text-gray-700" />
          </div>
        )}
        <span className="absolute top-3 right-3 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity">
          <ExternalLink className="w-4 h-4" />
        </span>
      </a>
      <div className="p-4">
        <h3 className="text-white font-semibold mb-1 line-clamp-2">{p.title}</h3>
        <p className="text-xs text-gray-500 mb-4">
          /{p.slug} · {new Date(p.date).toLocaleDateString("vi-VN")}
          {p.language ? ` · ${p.language}` : ""}
        </p>
        <div className="flex items-center justify-between gap-2">{actions}</div>
      </div>
    </div>
  );
}
