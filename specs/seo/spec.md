# SEO Optimization

## Status

Not implemented beyond the basics. `app/layout.jsx` declares `lang="ms"`, the title "Garlic Crunch yang Sedap" and a theme color. There is no meta description, canonical URL, Open Graph or Twitter metadata, `robots.txt`, sitemap, or structured data. Items marked **Needs input** wait on details from the business owner.

## Goal

Make the Hani Bite storefront discoverable and shareable in Malay search results, with accurate metadata, crawlable product content, good page performance, and URLs that work on the Vercel production origin.

## Current state (from the code)

- One public page (`/`) with a single `h1` ("Garlic Crunch Sedap"), an about section and three flavor articles. Flavor images have descriptive `alt` text; the cart thumbnails use empty `alt`, which is correct for decorative duplicates.
- The page is server-rendered (`force-dynamic`, with prices read from the database on each request), so content is crawlable, but it is never cached.
- Product images are plain `<img>` elements without declared dimensions or lazy loading.
- `/payment/result` and `/api/*` are not meant to appear in search results.
- The Content Security Policy in `next.config.mjs` allows inline scripts, so JSON-LD works without further header changes.

## Scope and constraints

- The primary language is Malay. Do not add other languages unless decided below.
- Metadata and structured data may only describe information visible on the storefront. Do not invent reviews, ratings, stock status, discounts, certifications, health claims or business details.
- Business identity details come from the [compliance spec](../compliance/spec.md) and must not be duplicated or guessed here.

## Acceptance criteria

### 1. Metadata
1. One descriptive Malay title including the Hani Bite brand and the product category (for example "Hani Bite | Garlic Crunch Rangup"), under about 60 characters.
2. A Malay meta description of about 150-160 characters that accurately describes the visible products.
3. `metadataBase` and a canonical URL use the production HTTPS origin and root path, never localhost or a preview URL. The origin comes from one configuration value (reuse `BILLPLZ_PUBLIC_BASE_URL` or add a dedicated `NEXT_PUBLIC_SITE_URL`) and is documented in `.env.example` and the README.
4. Open Graph (`og:title`, `og:description`, `og:url`, `og:type`, `og:locale` = `ms_MY`, `og:image`) and Twitter card metadata are present. The preview image is an absolute URL at about 1200x630, shows the actual product or brand, and resolves in production.

### 2. Crawl control
5. `app/robots.js` allows the storefront and disallows `/api/` and `/payment/`, and points to the sitemap.
6. `app/sitemap.js` lists only the canonical storefront URL (add pages such as the policies from the compliance spec once they exist).
7. `/payment/result` sends `noindex` (metadata `robots: { index: false }`) so payment pages never appear in search.

### 3. Content and structure
8. Headings stay semantically ordered with a single `h1`. The `h1` and flavor names are in the server-rendered HTML (verify with `curl` on the built output).
9. Flavor descriptions are specific (taste, texture, pack size once known) and unique per flavor, instead of repeating generic wording. **Needs input:** net weight, ingredients and approved wording, which also satisfy the food-labelling item in the compliance spec.
10. Links have descriptive accessible names, and anchor text such as "Pilih perisa sekarang" is kept specific.

### 4. Structured data (JSON-LD)
11. Add `Organization`/`Store` markup only with real, visible details (name Hydroponik Kuantan, URL, logo, telephone +6011-1164 8102) and `sameAs` links to the Facebook, Threads and TikTok profiles listed in the [compliance spec](../compliance/spec.md). **Needs input:** business address and email.
12. Add `Product` markup per flavor with name, description, image and an `Offer` whose price and `MYR` currency match the visible database price. Do not include ratings, reviews, or availability that the site cannot support. Omit the markup if pricing is unavailable.
13. The markup validates in Google's Rich Results Test and the Schema.org validator.

### 5. Performance (Core Web Vitals)
14. Replace plain `<img>` with `next/image` (or set explicit `width`/`height`, `loading="lazy"` below the fold and `priority` for the hero/logo) to prevent layout shift and cut payload. Serve modern formats (WebP/AVIF) and size hero images for mobile.
15. Evaluate caching the home page (for example `revalidate` of a few minutes, refreshed when prices change) instead of `force-dynamic`, so Vercel can serve it from the edge. Checkout must still validate prices on the server, as today.
16. Target on mobile: LCP under 2.5 s, CLS under 0.1, INP under 200 ms in Lighthouse or PageSpeed Insights, and a Lighthouse SEO score of 100.

### 6. Verification and monitoring
17. After `npm run build` and on the production origin: the title, description, canonical, Open Graph tags, `robots.txt` and `sitemap.xml` resolve correctly, and the social preview renders in a link-preview debugger.
18. Register the production origin in Google Search Console and submit the sitemap. **Needs input:** owner account for verification.

## Decisions needed before implementation

- Preferred Malay title and description wording.
- Social-preview image and its final public URL.
- Production domain (the `*.vercel.app` URL or a custom domain). Moving domains later changes the canonical, sitemap and Open Graph URLs.
- Target search terms (for example "garlic crunch", "keropok bawang putih") and whether English is wanted.
- Whether `Product` structured data is appropriate and which catalog details are authoritative.
- Pack size, ingredients and unique flavor copy.

## Out of scope

- Paid search campaigns, directory listings, backlink acquisition, and Google Business Profile management.
- Claims about certifications, health benefits, customer reviews or stock unless independently verified and shown on the site.
