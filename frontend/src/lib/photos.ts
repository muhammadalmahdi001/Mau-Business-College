// Public-website photography. Every slot maps to one file in /public/images (see public/images/README.md and
// scripts/fetch_site_photos.py, which downloads real, open-licence photographs and writes credits.json).
// Each slot loads its Unsplash photograph first (`remote`) and falls back to the local file in /public/images, then to a plain
// brand-colour panel, so the site never shows a broken image. Photographers are credited in /public/images/credits.json.

export type PhotoSlot =
  | "hero"
  | "about"
  | "study-phone"
  | "trainer"
  | "group-study"
  | "cta"
  | "login"
  | "prog-business"
  | "prog-marketing"
  | "prog-accounting"
  | "prog-office"
  | "banner-admissions"
  | "banner-support";

export const PHOTO_SLOTS: Record<
  PhotoSlot,
  { src: string; remote?: string; alt: string; position?: string }
> = {
  "hero": {
    src: "/images/hero.jpg",
    remote: "https://images.unsplash.com/photo-1739301674182-452a0f2b14dd?auto=format&fit=crop&w=2000&q=75",
    alt: "Three students gathered around a laptop, looking at the screen together", position: "center 30%",
  },
  "about": {
    src: "/images/about.jpg",
    remote: "https://images.unsplash.com/photo-1739302750691-59c12d251139?auto=format&fit=crop&w=2000&q=75",
    alt: "Three students studying together from a book",
  },
  "study-phone": {
    src: "/images/study-phone.jpg",
    remote: "https://images.unsplash.com/photo-1739303987861-1b0c1104b747?auto=format&fit=crop&w=1200&q=75",
    alt: "Two students smiling at a table with a laptop",
  },
  "trainer": {
    src: "/images/trainer.jpg",
    remote: "https://images.unsplash.com/photo-1739292774739-ee38cd9a5735?auto=format&fit=crop&w=1200&q=75",
    alt: "A trainer looking over a student's shoulder as she works on her laptop",
  },
  "group-study": {
    src: "/images/group-study.jpg",
    remote: "https://images.unsplash.com/photo-1739303987830-ca19742b19bc?auto=format&fit=crop&w=1200&q=75",
    alt: "Two students working together on their laptops",
  },
  "cta": {
    src: "/images/cta.jpg",
    remote: "https://images.unsplash.com/photo-1633734973050-d6499a977c17?auto=format&fit=crop&w=2000&q=75",
    alt: "Graduates in gowns celebrating together", position: "center 25%",
  },
  "login": {
    src: "/images/login.jpg",
    remote: "https://images.unsplash.com/photo-1739287088633-deeec279347e?auto=format&fit=crop&w=2000&q=75",
    alt: "Two students reading and studying together", position: "center 20%",
  },
  "prog-business": {
    src: "/images/prog-business.jpg",
    remote: "https://images.unsplash.com/photo-1739303987853-20ec8b1d60c2?auto=format&fit=crop&w=1200&q=75",
    alt: "Two women working on a project together at a table",
  },
  "prog-marketing": {
    src: "/images/prog-marketing.jpg",
    remote: "https://images.unsplash.com/photo-1793697601837-aa25fd1c0d1b?auto=format&fit=crop&w=1200&q=75",
    alt: "Two women looking at a laptop screen together",
  },
  "prog-accounting": {
    src: "/images/prog-accounting.jpg",
    remote: "https://images.unsplash.com/photo-1573495804658-7885a640fc1c?auto=format&fit=crop&w=1200&q=75",
    alt: "Two women working at a laptop",
  },
  "prog-office": {
    src: "/images/prog-office.jpg",
    remote: "https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=1200&q=75",
    alt: "A woman and a man working together in front of a monitor",
  },
  "banner-admissions": {
    src: "/images/banner-admissions.jpg",
    remote: "https://images.unsplash.com/photo-1739289696462-38757a5dd81f?auto=format&fit=crop&w=2000&q=75",
    alt: "A man and a woman looking at a laptop together",
  },
  "banner-support": {
    src: "/images/banner-support.jpg",
    remote: "https://images.unsplash.com/photo-1620829813573-7c9e1877706f?auto=format&fit=crop&w=2000&q=75",
    alt: "A young man working on his laptop",
  },
};

export const PROGRAMME_PHOTO: Record<string, PhotoSlot> = {
  "diploma-business-management": "prog-business",
  "certificate-digital-marketing": "prog-marketing",
  "diploma-accounting-finance": "prog-accounting",
  "certificate-office-digital-skills": "prog-office",
};

export type PhotoCredit = {
  slot: string;
  title?: string;
  author: string;
  licence: string;
  source: string;
  url: string;
};
let creditsPromise: Promise<PhotoCredit[]> | null = null;
/** credits.json is written by the download script; absent (404) means no photos installed yet. */
export function loadPhotoCredits(): Promise<PhotoCredit[]> {
  creditsPromise ??= fetch("/images/credits.json")
    .then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("json") ? r.json() : []))
    .catch(() => []);
  return creditsPromise;
}
