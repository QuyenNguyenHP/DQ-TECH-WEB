// Presentation archive shown at /presentations.
//
// Each presentation is a standalone website copied as-is into
// frontend/public/decks/<slug>/ (index.html + its assets). It opens full screen,
// outside the React app, so its own scripts, videos and styles all work.
//
// To add one: copy the folder to public/decks/<slug>/, then add an entry below
// (newest first is not required; the page sorts by date).
//
// Decks can also be uploaded from the admin dashboard (tab Presentation). Those
// are stored by the content API in backend/uploads/decks/<slug>/ and listed by
// GET /api/content/presentations; the page shows both lists together.

export interface Presentation {
  slug: string;
  title: string;
  description: string;
  /** ISO date of the talk. */
  date: string;
  /** Cover image path, usually inside the deck's own assets folder. */
  cover: string;
  tags: string[];
  /** Language of the slides, shown as a badge. */
  language?: string;
  /** Set for decks uploaded through the admin: full URL of the deck's index.html. */
  url?: string;
  /** Uploaded decks only: "draft" decks are hidden from the public page. */
  status?: "draft" | "published";
}

export const presentations: Presentation[] = [
  {
    slug: "corexy-3d-printer",
    title: "CoreXY 3D Printer: Mô phỏng máy in 3D tương tác",
    description:
      "Mô phỏng 3D tương tác máy in FDM CoreXY: xem đầu in chạy từng lớp, động học CoreXY hai động cơ, đùn nhựa, quạt làm mát, cắt lớp và các góc camera để tự tháo rời và tìm hiểu.",
    date: "2026-11-28T12:00:00",
    cover: "/decks/corexy-3d-printer/assets/cover.webp",
    tags: ["3D Printing", "CoreXY", "FDM", "Interactive 3D"],
    language: "EN",
  },
  {
    slug: "so101-camera-pick",
    title: "SO101 camera_pick: Click vào một vật, tay robot gắp nó",
    description:
      "Nhật ký làm việc 21/11/2026: gắp vật bằng camera với tay robot SO101, từ nhận diện vật, đổi toạ độ camera sang robot, mô phỏng đến chạy trên robot thật.",
    date: "2026-11-21T12:00:00",
    cover: "/decks/so101-camera-pick/assets/so101-reach.webp",
    tags: ["SO101", "Robot Arm", "Computer Vision", "Pick and Place"],
    language: "VI",
  },
  {
    slug: "r1-stairs-one-leg",
    title: "Teaching Robot R1 to Climb Stairs and Stand on One Leg",
    description:
      "Robot R1 học leo cầu thang và đứng một chân trong mô phỏng: cách điều khiển 24 động cơ, bộ não (policy) mạng nơ-ron, huấn luyện PPO trong phòng tập ảo và lộ trình lên robot thật.",
    date: "2026-11-15T12:00:00",
    cover: "/decks/r1-stairs-one-leg/assets/result-stairs.webp",
    tags: ["Unitree R1", "Reinforcement Learning", "MuJoCo", "Sim2Real"],
    language: "EN",
  },
  {
    slug: "r1-journey",
    title: "Unitree R1 Journey",
    description:
      "Hành trình làm việc với robot hình người Unitree R1: bảng điều khiển, Vision AI, điều khiển từ xa bằng Meta Quest 3, các động tác tự huấn luyện và lộ trình tiếp theo.",
    date: "2026-11-15",
    cover: "/decks/r1-journey/assets/hero.webp",
    tags: ["Unitree R1", "Robotics", "Teleoperation", "Vision AI"],
    language: "EN",
  },
];

/** Public URL of a deck. Points at index.html so it never depends on Apache's DirectoryIndex. */
export const presentationUrl = (p: Presentation) => p.url || `/decks/${p.slug}/index.html`;
