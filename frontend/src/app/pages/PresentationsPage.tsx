import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Calendar, ExternalLink, Presentation as PresentationIcon, Search } from "lucide-react";
import { presentations, presentationUrl, type Presentation } from "../data/presentations";
import { fetchPresentations } from "../lib/contentApi";

const formatDate = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
};

export function PresentationsPage() {
  const [query, setQuery] = useState("");
  const [uploaded, setUploaded] = useState<Presentation[]>([]);
  const q = query.trim().toLowerCase();

  useEffect(() => {
    // Decks uploaded from the admin; the built-in list still shows if the API is down.
    fetchPresentations()
      .then(setUploaded)
      .catch((error) => console.error(error));
  }, []);

  const items = [...uploaded, ...presentations.filter((p) => !uploaded.some((u) => u.slug === p.slug))]
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .filter(
      (p) =>
        q === "" ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
    );

  return (
    <div className="bg-[#0F1115] min-h-screen">
      {/* Hero */}
      <section className="relative pt-32 pb-16 lg:pt-36 bg-[#0A0D11] overflow-hidden">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:64px_64px]" />
        <div className="absolute top-1/3 right-1/4 w-96 h-96 bg-[#3B82F6]/10 rounded-full blur-3xl" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center"
          >
            <p className="text-[#3B82F6] font-semibold text-sm uppercase tracking-widest mb-3">Presentation</p>
            <h1 className="text-4xl lg:text-5xl font-bold text-white mb-4">Kho Bài Thuyết Trình</h1>
            <p className="text-gray-400 max-w-2xl mx-auto">
              Các bài trình bày về robotics, AI và tự động hóa. Mỗi bài là một trang web riêng, mở toàn màn hình
              để trình chiếu trực tiếp.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Search */}
      <section className="py-6 border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row gap-4 items-center justify-between">
          <p className="text-sm text-gray-400">{items.length} bài thuyết trình</p>
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <input
              type="text"
              placeholder="Tìm bài thuyết trình..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full sm:w-64 pl-10 pr-4 py-2 bg-white/5 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-[#3B82F6] focus:bg-white/10 transition-all"
            />
          </div>
        </div>
      </section>

      {/* Grid */}
      <section className="py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {items.length === 0 ? (
            <div className="text-center py-20 text-gray-400">
              <PresentationIcon className="w-10 h-10 mx-auto mb-4 text-gray-600" />
              Không tìm thấy bài thuyết trình nào.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {items.map((p, i) => (
                <motion.a
                  key={p.slug}
                  href={presentationUrl(p)}
                  target="_blank"
                  rel="noopener"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: i * 0.05 }}
                  className="group flex flex-col rounded-2xl overflow-hidden border border-white/10 bg-white/[0.03] hover:border-[#3B82F6]/50 hover:bg-white/[0.06] transition-all"
                >
                  <div className="relative aspect-[16/10] overflow-hidden bg-[#0A0D11]">
                    {p.cover ? (
                    <img
                      src={p.cover}
                      alt={p.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <PresentationIcon className="w-12 h-12 text-gray-700" />
                      </div>
                    )}
                    {p.language && (
                      <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md text-xs font-semibold bg-black/60 text-white border border-white/15">
                        {p.language}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col flex-1 p-5">
                    <div className="flex items-center gap-2 text-xs text-gray-500 mb-2">
                      <Calendar className="w-3.5 h-3.5" />
                      {formatDate(p.date)}
                    </div>
                    <h2 className="text-lg font-semibold text-white group-hover:text-[#3B82F6] transition-colors">
                      {p.title}
                    </h2>
                    <p className="text-sm text-gray-400 mt-2 line-clamp-3">{p.description}</p>
                    <div className="flex flex-wrap gap-1.5 mt-4">
                      {p.tags.map((t) => (
                        <span key={t} className="px-2 py-0.5 rounded-md text-xs bg-white/5 text-gray-400 border border-white/10">
                          {t}
                        </span>
                      ))}
                    </div>
                    <span className="mt-auto pt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#3B82F6]">
                      Mở bài thuyết trình
                      <ExternalLink className="w-4 h-4" />
                    </span>
                  </div>
                </motion.a>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
