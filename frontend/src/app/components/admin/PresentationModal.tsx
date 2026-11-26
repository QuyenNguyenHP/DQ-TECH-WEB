import { useEffect, useMemo, useRef, useState } from "react";
import { X, FileCode, FolderOpen, Upload } from "lucide-react";
import { Button } from "../ui/button";
import { toast } from "sonner";
import type { Presentation } from "../../data/presentations";
import type { DeckFile } from "../../lib/contentApi";

export interface PresentationSaveInput {
  presentation: Presentation;
  /** New deck files to upload; empty when editing metadata only. */
  files: DeckFile[];
}

interface PresentationModalProps {
  presentation?: Presentation | null;
  /** Slugs already in use (built-in and uploaded decks). */
  takenSlugs: string[];
  onClose: () => void;
  onSave: (input: PresentationSaveInput, onProgress: (done: number, total: number) => void) => Promise<void>;
}

const IMAGE_RE = /\.(webp|png|jpe?g|gif|svg|avif)$/i;

export const slugify = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/** Turns the picked HTML file + folder into deck-relative paths. */
function buildDeckFiles(html: File | null, folder: File[]): { files: DeckFile[]; error?: string } {
  const visible = folder
    .map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }))
    .filter(({ path }) => !path.split("/").some((part) => part.startsWith(".") || part === "Thumbs.db"));

  if (html) {
    // The folder keeps its own name (e.g. "assets/..."), matching links in the HTML.
    return {
      files: [{ path: "index.html", file: html }, ...visible.filter((f) => f.path !== "index.html")],
    };
  }

  // No HTML picked: accept a whole deck folder that has index.html at its root.
  const top = visible[0]?.path.split("/")[0];
  if (top && visible.some((f) => f.path === `${top}/index.html`)) {
    return { files: visible.map((f) => ({ ...f, path: f.path.slice(top.length + 1) })) };
  }
  return { files: [], error: "Cần chọn file HTML (hoặc chọn cả thư mục bài có sẵn index.html)." };
}

export function PresentationModal({ presentation, takenSlugs, onClose, onSave }: PresentationModalProps) {
  const isEdit = Boolean(presentation);
  const [form, setForm] = useState({
    title: presentation?.title || "",
    slug: presentation?.slug || "",
    description: presentation?.description || "",
    date: (presentation?.date || new Date().toISOString()).slice(0, 10),
    language: presentation?.language || "VI",
    tags: presentation?.tags || ([] as string[]),
    cover: presentation?.cover || "",
    publish: presentation ? presentation.status === "published" : true,
  });
  const [slugTouched, setSlugTouched] = useState(isEdit);
  const [tagInput, setTagInput] = useState("");
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const htmlInputRef = useRef<HTMLInputElement>(null);

  const deck = useMemo(
    () => (htmlFile || folderFiles.length ? buildDeckFiles(htmlFile, folderFiles) : { files: [] as DeckFile[] }),
    [htmlFile, folderFiles]
  );
  const imageFiles = deck.files.filter((f) => IMAGE_RE.test(f.path));
  const totalBytes = deck.files.reduce((sum, f) => sum + f.file.size, 0);

  // Pick a cover automatically from the uploaded images.
  useEffect(() => {
    if (!imageFiles.length) return;
    setForm((prev) =>
      imageFiles.some((f) => f.path === prev.cover) ? prev : { ...prev, cover: imageFiles[0].path }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck]);

  const coverPreview = useMemo(() => {
    const local = deck.files.find((f) => f.path === form.cover);
    return local ? URL.createObjectURL(local.file) : form.cover;
  }, [deck, form.cover]);
  useEffect(() => () => {
    if (coverPreview.startsWith("blob:")) URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  const setTitle = (title: string) =>
    setForm((prev) => ({ ...prev, title, slug: slugTouched ? prev.slug : slugify(title) }));

  const addTag = () => {
    const tag = tagInput.trim();
    if (tag && !form.tags.includes(tag)) setForm((prev) => ({ ...prev, tags: [...prev.tags, tag] }));
    setTagInput("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error("Vui lòng nhập tiêu đề.");
    if (!isEdit) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug)) return toast.error("Slug chỉ gồm chữ thường, số và dấu gạch ngang.");
      if (takenSlugs.includes(form.slug)) return toast.error("Slug này đã được dùng.");
      if (!deck.files.length) return toast.error("Vui lòng chọn file HTML và thư mục assets.");
    }
    if (deck.error) return toast.error(deck.error);

    try {
      setSaving(true);
      await onSave(
        {
          presentation: {
            slug: form.slug,
            title: form.title.trim(),
            description: form.description.trim(),
            date: form.date,
            language: form.language,
            tags: form.tags,
            cover: form.cover,
            status: form.publish ? "published" : "draft",
          },
          files: deck.files,
        },
        (done, total) => setProgress({ done, total })
      );
    } catch {
      // The parent shows the error toast; keep the form open so the admin can retry.
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const inputClass =
    "w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-[#0F1115] border border-white/10 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-[#0F1115] border-b border-white/10 px-6 py-4 flex items-center justify-between z-10">
          <h2 className="text-xl font-bold text-white">{isEdit ? "Sửa bài thuyết trình" : "Thêm bài thuyết trình"}</h2>
          <button onClick={onClose} disabled={saving} className="text-gray-400 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Files */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              File bài thuyết trình {isEdit && <span className="text-gray-500 font-normal">(chỉ chọn khi muốn thay bản mới)</span>}
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => htmlInputRef.current?.click()}
                className="flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-white/20 hover:border-[#3B82F6] text-left transition-colors"
              >
                <FileCode className="w-6 h-6 text-[#3B82F6] shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm text-white">File HTML</span>
                  <span className="block text-xs text-gray-400 truncate">{htmlFile ? htmlFile.name : "Chọn index.html"}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-white/20 hover:border-[#3B82F6] text-left transition-colors"
              >
                <FolderOpen className="w-6 h-6 text-[#3B82F6] shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm text-white">Thư mục assets</span>
                  <span className="block text-xs text-gray-400 truncate">
                    {folderFiles.length
                      ? `${folderFiles[0].webkitRelativePath.split("/")[0]}/ · ${folderFiles.length} file`
                      : "Chọn thư mục ảnh, video..."}
                  </span>
                </span>
              </button>
            </div>
            <input
              ref={htmlInputRef}
              type="file"
              accept=".html,.htm,text/html"
              className="hidden"
              onChange={(e) => setHtmlFile(e.target.files?.[0] ?? null)}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              className="hidden"
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(e) => setFolderFiles(Array.from(e.target.files ?? []))}
            />
            {deck.files.length > 0 && !deck.error && (
              <p className="text-xs text-gray-400 mt-2">
                Sẽ tải lên {deck.files.length} file ({(totalBytes / 1024 / 1024).toFixed(1)} MB). Đường dẫn trong HTML như{" "}
                <code className="text-gray-300">{deck.files.find((f) => f.path.includes("/"))?.path ?? "assets/..."}</code> được giữ nguyên.
              </p>
            )}
            {deck.error && <p className="text-xs text-amber-300 mt-2">{deck.error}</p>}
            <p className="text-xs text-gray-500 mt-2">
              Lưu ý: bài công khai dưới tên DQ TECH, hãy thay tên/logo công ty khác (kể cả trong ảnh chụp màn hình) trước khi tải lên.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Tiêu đề *</label>
            <input value={form.title} onChange={(e) => setTitle(e.target.value)} className={inputClass} required />
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-sm font-medium text-gray-300 mb-2">Slug (đường dẫn) *</label>
              <input
                value={form.slug}
                disabled={isEdit}
                onChange={(e) => {
                  setSlugTouched(true);
                  setForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }));
                }}
                className={`${inputClass} disabled:opacity-60`}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Ngày trình bày</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Ngôn ngữ slide</label>
              <select
                value={form.language}
                onChange={(e) => setForm((prev) => ({ ...prev, language: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#171A20] px-4 py-3 text-white focus:border-[#3B82F6] focus:outline-none"
              >
                <option value="VI">VI</option>
                <option value="EN">EN</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Mô tả</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Tags</label>
            <div className="flex gap-2">
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Nhập tag rồi Enter"
                className={inputClass}
              />
              <Button type="button" onClick={addTag} variant="outline" className="border-white/10 text-white hover:bg-white/5 rounded-xl h-auto">
                Thêm
              </Button>
            </div>
            {form.tags.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {form.tags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs bg-white/5 text-gray-300 border border-white/10">
                    {tag}
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== tag) }))}
                      className="text-gray-500 hover:text-red-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Ảnh bìa</label>
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="w-48 aspect-[16/10] rounded-xl border border-white/10 bg-[#0A0D11] overflow-hidden shrink-0 flex items-center justify-center">
                {coverPreview ? (
                  <img src={coverPreview} alt="Ảnh bìa" className="w-full h-full object-cover" />
                ) : (
                  <Upload className="w-6 h-6 text-gray-600" />
                )}
              </div>
              {imageFiles.length > 0 ? (
                <select
                  value={form.cover}
                  onChange={(e) => setForm((prev) => ({ ...prev, cover: e.target.value }))}
                  className="flex-1 h-fit rounded-xl border border-white/10 bg-[#171A20] px-4 py-3 text-white focus:border-[#3B82F6] focus:outline-none"
                >
                  {imageFiles.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.path}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-gray-500">
                  {isEdit ? "Chọn thư mục assets mới để đổi ảnh bìa." : "Ảnh bìa được chọn từ các ảnh trong thư mục assets."}
                </p>
              )}
            </div>
          </div>

          <label className="flex items-center gap-3 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={form.publish}
              onChange={(e) => setForm((prev) => ({ ...prev, publish: e.target.checked }))}
              className="w-4 h-4 accent-[#3B82F6]"
            />
            Hiển thị công khai trên trang Presentation
          </label>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
            {progress && (
              <span className="mr-auto text-sm text-gray-400">
                Đang tải lên {progress.done}/{progress.total} file...
              </span>
            )}
            <Button type="button" onClick={onClose} disabled={saving} variant="outline" className="border-white/10 text-white hover:bg-white/5 rounded-xl">
              Hủy
            </Button>
            <Button type="submit" disabled={saving} className="bg-[#3B82F6] hover:bg-blue-500 text-white border-0 rounded-xl">
              {saving ? "Đang lưu..." : isEdit ? "Lưu thay đổi" : "Tạo bài thuyết trình"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
