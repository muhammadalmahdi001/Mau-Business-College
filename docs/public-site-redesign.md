# Public website redesign (batch A54)

Scope: only the pages a visitor sees before signing in. The student, trainer, admin, employer and alumni portals,
the API client code, form logic, routes and the backend are unchanged.

## What changed
- Pages: Home, About, Programmes, Programme detail, Admissions (header only), Accreditation, FAQs, RPL, Complaints,
  Privacy (header only), Sign in (photo panel), 404, plus the shared Nav and Footer and the page meta description.
- New: `components/Photo.tsx` (photo with text over it, falls back to a brand-colour panel if a file is missing),
  `lib/photos.ts` (the 13 photo slots), `scripts/fetch_site_photos.py` (download, review and credits).
- Copy rewritten in plain language (no slogans such as "one platform, all services"). Facts are unchanged; contact details
  are still the placeholders that were already in the footer.

## Design research that shaped it
- Hero photo with the headline over it, and a way to start straight away (programme finder in the hero, as on Oxford and ETH Zurich).
- Task-based navigation: Programmes, How to apply, About, Accreditation, FAQs; sign-in and certificate checks in a small top strip.
- Little text per screen, a photo card for each programme, one clear "Apply" action repeated down the page.
- Fast images: JPEG at 2000px or less, lazy-loaded below the fold.

## Photos
Real photographs only, Black people, open licence, credited in the footer. See `frontend/public/images/README.md`.
Python options reviewed: `stock-fetcher` (Pexels/Pixabay/Unsplash/Flickr), `pixabay-python`, `unsplash-lib`, `pySplash.py`.
The script uses plain `requests` against Wikimedia Commons, Unsplash and Pexels directly so that licence and photographer
data stay with every file. Pixabay is opt-in because it hosts many AI images.
