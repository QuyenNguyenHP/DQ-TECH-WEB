import { useEffect, useRef, useState } from "react";
import { useParams, Link, Navigate } from "react-router";
import { motion } from "motion/react";
import { Calendar, Clock, Tag, ArrowLeft } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "../components/ui/button";
import { ShareButtons } from "../components/ShareButtons";
import { fetchBlogs } from "../lib/contentApi";
import { getBlogCategory } from "../lib/blogCategories";

// Same-origin frame that grows to the embedded page's full height.
function HtmlEmbed({ src }: { src: string }) {
  const [height, setHeight] = useState(800);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;
    const attach = () => {
      const doc = frame.contentDocument;
      const body = doc?.body;
      if (!doc || !body) return;
      // The frame grows to fit, so the embedded page never needs its own scrollbar.
      doc.documentElement.style.overflow = "hidden";
      observer?.disconnect();
      // Add the frame's top and bottom border so the content is not cut short.
      const update = () => setHeight(body.offsetHeight + frame.offsetHeight - frame.clientHeight);
      update();
      observer = new ResizeObserver(update);
      observer.observe(body);
    };
    // The frame may finish loading before this effect runs.
    if (frame.contentDocument?.readyState === "complete" && frame.contentDocument.body?.childElementCount) attach();
    frame.addEventListener("load", attach);
    return () => {
      frame.removeEventListener("load", attach);
      observer?.disconnect();
    };
  }, [src]);

  return (
    <iframe
      ref={frameRef}
      src={src}
      title="Nội dung bài viết"
      // No allow-scripts: embedded pages are static and must not run code on this origin.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      style={{ height }}
      className="not-prose block w-full rounded-xl border border-white/10 bg-[#0f1720]"
    />
  );
}

export function BlogPostPage() {
  const { slug } = useParams<{ slug: string }>();
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchBlogs()
      .then((items) => setPosts(items))
      .catch((error) => console.error("Failed to load blog post", error))
      .finally(() => setLoading(false));
  }, []);

  const post = posts.find((p) => p.slug === slug);

  if (!loading && !post) {
    return <Navigate to="/blog" replace />;
  }

  if (loading) {
    return <div className="min-h-screen bg-[#0F1115] pt-20 text-white flex items-center justify-center">Đang tải bài viết...</div>;
  }

  const relatedPosts = posts
    .filter((p) => p.category === post.category && p.id !== post.id)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, 3);

  return (
    <div className="bg-[#0F1115] min-h-screen">
      {/* Hero */}
      <section className="relative py-20 bg-[#0A0D11] overflow-hidden">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:64px_64px]" />
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#3B82F6]/10 rounded-full blur-3xl" />

        <div className="relative max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <Link
            to="/blog"
            className="inline-flex items-center gap-2 text-gray-400 hover:text-white transition-colors mb-6"
          >
            <ArrowLeft className="w-4 h-4" />
            Quay lại Blog
          </Link>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-semibold mb-4 border ${
                getBlogCategory(post.category).color
              }`}
            >
              {getBlogCategory(post.category).label}
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4 leading-tight">
              {post.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-400 mb-6">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4" />
                {new Date(post.date).toLocaleDateString("vi-VN", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                {post.readTime}
              </span>
              <span>Bởi {post.author}</span>
            </div>

            <div className="flex flex-wrap gap-2 mb-6">
              {(post.tags ?? []).map((tag: string) => (
                <Link
                  key={tag}
                  to={`/blog?tag=${encodeURIComponent(tag)}`}
                  className="inline-flex items-center gap-1 text-xs text-gray-500 bg-white/5 px-3 py-1.5 rounded-lg border border-white/10 hover:text-[#3B82F6] hover:border-[#3B82F6]/40 transition-colors"
                >
                  <Tag className="w-3 h-3" />
                  {tag}
                </Link>
              ))}
            </div>

            <ShareButtons title={post.title} text={post.excerpt} />
          </motion.div>
        </div>
      </section>

      {/* Featured Image */}
      <section className="py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="rounded-2xl overflow-hidden border border-white/10 shadow-2xl"
          >
            <img src={post.image} alt={post.title} className="w-full aspect-[16/9] object-cover" />
          </motion.div>
        </div>
      </section>

      {/* Content */}
      <section className="py-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.article
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.3 }}
            className="prose prose-invert prose-base sm:prose-lg max-w-none
              prose-headings:text-white prose-headings:font-bold prose-headings:scroll-mt-24
              prose-h2:text-2xl prose-h2:mt-12 prose-h2:mb-5 prose-h2:pb-3 prose-h2:border-b prose-h2:border-white/10
              prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
              prose-p:text-gray-300 prose-p:leading-relaxed
              prose-a:text-[#3B82F6] prose-a:font-medium prose-a:no-underline hover:prose-a:underline
              prose-strong:text-white prose-strong:font-semibold
              prose-ul:text-gray-300 prose-ol:text-gray-300 prose-li:my-1.5 prose-li:marker:text-[#3B82F6]
              prose-blockquote:border-l-[#3B82F6] prose-blockquote:bg-white/5 prose-blockquote:rounded-r-xl
              prose-blockquote:py-1 prose-blockquote:not-italic prose-blockquote:text-gray-300
              prose-hr:border-white/10 prose-img:rounded-xl
              prose-pre:bg-[#0A0D11] prose-pre:border prose-pre:border-white/10 prose-pre:rounded-xl prose-pre:text-sm
              prose-code:before:content-none prose-code:after:content-none
              [&_:not(pre)>code]:text-[#60A5FA] [&_:not(pre)>code]:bg-white/5 [&_:not(pre)>code]:px-1.5
              [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:font-normal
              prose-th:bg-white/5 prose-th:text-white prose-th:px-4 prose-th:py-3
              prose-td:px-4 prose-td:py-3 prose-td:text-gray-300 prose-tr:border-white/10"
          >
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                // Wide tables scroll sideways on phones instead of breaking the layout.
                table: ({ node, ...props }) => (
                  <div className="my-8 overflow-x-auto rounded-xl border border-white/10">
                    <table {...props} className="!my-0 w-full" />
                  </div>
                ),
                // A ```html-embed block holding a /blog-html/*.html path shows that standalone page in a frame.
                pre: ({ node, ...props }) => {
                  const code = node?.children?.[0] as any;
                  const classes: string[] = code?.properties?.className ?? [];
                  const src = String(code?.children?.[0]?.value ?? "").trim();
                  if (classes.includes("language-html-embed") && /^\/blog-html\/[\w.-]+\.html$/.test(src)) {
                    return <HtmlEmbed src={src} />;
                  }
                  return <pre {...props} />;
                },
                a: ({ node, href, ...props }) => {
                  const external = href?.startsWith("http");
                  return (
                    <a
                      href={href}
                      {...props}
                      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    />
                  );
                },
              }}
            >
              {post.content}
            </ReactMarkdown>
          </motion.article>

          <div className="mt-10 pt-6 border-t border-white/10">
            <ShareButtons title={post.title} text={post.excerpt} />
          </div>

          {/* CTA */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="mt-12 p-8 bg-[#3B82F6]/10 border border-[#3B82F6]/20 rounded-2xl text-center"
          >
            <h3 className="text-xl font-bold text-white mb-2">Cần Tư Vấn Thêm?</h3>
            <p className="text-gray-400 mb-4">
              Liên hệ DQ TECH để được hỗ trợ chi tiết hơn về laptop, website hoặc giải pháp AI & tự động hóa quy trình
            </p>
            <Link to="/contact">
              <Button className="bg-[#3B82F6] hover:bg-blue-500 text-white border-0 rounded-xl shadow-lg shadow-blue-500/30">
                Liên Hệ Ngay
              </Button>
            </Link>
          </motion.div>
        </div>
      </section>

      {/* Related Posts */}
      {relatedPosts.length > 0 && (
        <section className="py-16 border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-bold text-white mb-8">Bài Viết Liên Quan</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {relatedPosts.map((relatedPost) => (
                <Link
                  key={relatedPost.id}
                  to={`/blog/${relatedPost.slug}`}
                  className="group bg-white/5 rounded-2xl border border-white/10 overflow-hidden hover:border-[#3B82F6]/40 hover:shadow-xl hover:shadow-blue-500/10 transition-all"
                >
                  <div className="relative aspect-[16/9] overflow-hidden">
                    <img
                      src={relatedPost.image}
                      alt={relatedPost.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="p-6">
                    <h3 className="text-lg font-bold text-white mb-2 group-hover:text-[#3B82F6] transition-colors line-clamp-2">
                      {relatedPost.title}
                    </h3>
                    <p className="text-sm text-gray-400 line-clamp-2">{relatedPost.excerpt}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
