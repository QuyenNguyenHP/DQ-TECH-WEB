import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { motion } from "motion/react";
import { Calendar, Clock, Tag, ArrowRight, Search, X } from "lucide-react";
import { fetchBlogs } from "../lib/contentApi";
import { BLOG_CATEGORIES, getBlogCategory } from "../lib/blogCategories";

export function BlogPage() {
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [blogPosts, setBlogPosts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Selected tag lives in the URL (?tag=...) so tag links from posts work and can be shared.
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTag = searchParams.get("tag") ?? "";

  const selectTag = (tag: string) => {
    const next = new URLSearchParams(searchParams);
    if (tag && tag.toLowerCase() !== selectedTag.toLowerCase()) next.set("tag", tag);
    else next.delete("tag");
    setSearchParams(next);
  };

  useEffect(() => {
    fetchBlogs()
      // Newest posts first; posts without a valid date go last.
      .then((items) =>
        setBlogPosts([...items].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)))
      )
      .catch((error) => console.error("Failed to load blogs", error))
      .finally(() => setIsLoading(false));
  }, []);

  const blogCategories = [
    { id: "all", label: "Tất cả", count: blogPosts.length },
    ...BLOG_CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      count: blogPosts.filter((post) => post.category === c.id).length,
    })),
  ];

  // All tags with post counts, most used first (case-insensitive).
  const tagCounts = new Map<string, { tag: string; count: number }>();
  blogPosts.forEach((post) =>
    (post.tags ?? []).forEach((tag: string) => {
      const key = tag.trim().toLowerCase();
      if (!key) return;
      const entry = tagCounts.get(key) ?? { tag: tag.trim(), count: 0 };
      entry.count += 1;
      tagCounts.set(key, entry);
    })
  );
  const allTags = [...tagCounts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "vi"));

  const filteredPosts = blogPosts.filter((post) => {
    const matchesCategory = selectedCategory === "all" || post.category === selectedCategory;
    const matchesTag =
      selectedTag === "" ||
      (post.tags ?? []).some((tag: string) => tag.trim().toLowerCase() === selectedTag.trim().toLowerCase());
    const matchesSearch =
      searchQuery === "" ||
      post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.excerpt.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (post.tags ?? []).some((tag: string) => tag.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesTag && matchesSearch;
  });

  return (
    <div className="bg-[#0F1115] min-h-screen">
      {/* Hero */}
      <section className="relative py-20 bg-[#0A0D11] overflow-hidden">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:64px_64px]" />
        <div className="absolute top-1/3 right-1/4 w-96 h-96 bg-[#3B82F6]/10 rounded-full blur-3xl" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center"
          >
            <p className="text-[#3B82F6] font-semibold text-sm uppercase tracking-widest mb-3">
              DQ TECH Blog
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold text-white mb-4">
              Công Nghệ, AI & Tự Động Hóa Cho Kinh Doanh
            </h1>
            <p className="text-gray-400 max-w-2xl mx-auto">
              Mẹo công nghệ, robotics, ứng dụng AI và kinh nghiệm chọn laptop — giúp làm việc và kinh doanh
              hiệu quả hơn, tiết kiệm chi phí hơn.
            </p>
            <div className="flex flex-wrap gap-3 justify-center mt-6">
              <Link
                to="/giai-phap-ai"
                className="px-5 py-2.5 rounded-xl bg-[#3B82F6] hover:bg-blue-500 text-white text-sm font-medium shadow-lg shadow-blue-500/25 transition-all"
              >
                Tư Vấn Giải Pháp AI
              </Link>
              <Link
                to="/laptops"
                className="px-5 py-2.5 rounded-xl border border-white/20 text-white text-sm hover:bg-white/10 transition-all"
              >
                Xem Laptop
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Filters & Search */}
      <section className="py-8 border-b border-white/10 bg-[#0F1115]/50 sticky top-16 lg:top-20 z-40 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
            {/* Categories */}
            <div className="flex flex-wrap gap-2 justify-center md:justify-start">
              {blogCategories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                    selectedCategory === cat.id
                      ? "bg-[#3B82F6] text-white shadow-lg shadow-blue-500/30"
                      : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white border border-white/10"
                  }`}
                >
                  {cat.label} ({cat.count})
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="relative w-full md:w-auto">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input
                type="text"
                placeholder="Tìm kiếm bài viết..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full md:w-64 pl-10 pr-4 py-2 bg-white/5 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-[#3B82F6] focus:bg-white/10 transition-all"
              />
            </div>
          </div>

        </div>
      </section>

      {/* Blog Posts Grid */}
      <section className="py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Tags */}
          {allTags.length > 0 && (
            <div className="mb-8 flex flex-wrap items-center gap-2 justify-center md:justify-start">
              <span className="flex items-center gap-1 text-xs text-gray-500 mr-1">
                <Tag className="w-3.5 h-3.5" /> Tag:
              </span>
              {allTags.slice(0, 20).map(({ tag, count }) => {
                const active = tag.toLowerCase() === selectedTag.trim().toLowerCase();
                return (
                  <button
                    key={tag}
                    onClick={() => selectTag(tag)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-all border ${
                      active
                        ? "bg-[#3B82F6]/20 text-[#3B82F6] border-[#3B82F6]/40"
                        : "bg-white/5 text-gray-400 border-white/10 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    #{tag} <span className="text-gray-500">({count})</span>
                  </button>
                );
              })}
              {selectedTag && (
                <button
                  onClick={() => selectTag("")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-gray-300 border border-white/20 hover:bg-white/10"
                >
                  <X className="w-3 h-3" /> Bỏ lọc tag
                </button>
              )}
            </div>
          )}
          {selectedTag && (
            <p className="text-sm text-gray-400 mb-6">
              Bài viết có tag <span className="text-[#3B82F6] font-medium">#{selectedTag}</span>
              {" "}({filteredPosts.length})
            </p>
          )}
          {isLoading ? (
            <div className="text-center py-20">
              <p className="text-gray-400">Đang tải bài viết...</p>
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-gray-400">Không tìm thấy bài viết nào phù hợp.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredPosts.map((post, index) => (
                <motion.article
                  key={post.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="group bg-white/5 rounded-2xl border border-white/10 overflow-hidden hover:border-[#3B82F6]/40 hover:shadow-xl hover:shadow-blue-500/10 transition-all"
                >
                  {/* Image */}
                  <Link to={`/blog/${post.slug}`} className="block relative aspect-[16/9] overflow-hidden">
                    <img
                      src={post.image}
                      alt={post.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                    <div
                      className={`absolute top-3 left-3 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        getBlogCategory(post.category).color
                      }`}
                    >
                      {getBlogCategory(post.category).label}
                    </div>
                  </Link>

                  {/* Content */}
                  <div className="p-6">
                    {/* Meta */}
                    <div className="flex items-center gap-4 text-xs text-gray-500 mb-3">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(post.date).toLocaleDateString("vi-VN")}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {post.readTime}
                      </span>
                    </div>

                    {/* Title */}
                    <Link to={`/blog/${post.slug}`}>
                      <h3 className="text-lg font-bold text-white mb-2 group-hover:text-[#3B82F6] transition-colors line-clamp-2">
                        {post.title}
                      </h3>
                    </Link>

                    {/* Excerpt */}
                    <p className="text-sm text-gray-400 mb-4 line-clamp-3">{post.excerpt}</p>

                    {/* Tags */}
                    <div className="flex flex-wrap gap-2 mb-4">
                      {(post.tags ?? []).slice(0, 3).map((tag: string) => (
                        <button
                          key={tag}
                          onClick={() => selectTag(tag)}
                          className="inline-flex items-center gap-1 text-xs text-gray-500 bg-white/5 px-2 py-1 rounded-lg hover:text-[#3B82F6] hover:bg-white/10 transition-colors"
                        >
                          <Tag className="w-3 h-3" />
                          {tag}
                        </button>
                      ))}
                    </div>

                    {/* Read More */}
                    <Link
                      to={`/blog/${post.slug}`}
                      className="inline-flex items-center gap-1.5 text-sm text-[#3B82F6] group-hover:gap-2.5 transition-all"
                    >
                      Đọc thêm <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </motion.article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
