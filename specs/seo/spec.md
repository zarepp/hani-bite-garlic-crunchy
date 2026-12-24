# SEO Optimization

## Status

Partially implemented. The Next.js layout declares Malay, a title, and a theme color. The additional metadata, canonical URL, social preview metadata, robots file, and sitemap below remain proposed.

## Goal

Make the Hani Bite storefront discoverable and shareable with accurate search metadata, crawlable product content, and URLs that work on its Vercel deployment.

## Scope and constraints

- The site is a Next.js storefront whose primary content is in Malay.
- The application targets the domain root; the production HTTPS origin is not yet specified here.
- Metadata and structured data must describe only information visible and supported by the storefront. Do not invent reviews, availability, discounts, or business details.

## Acceptance criteria

1. The document language remains correctly declared as Malay, and the page has one descriptive title that includes the Hani Bite brand and product category.
2. The page has a concise Malay meta description that accurately describes the visible garlic crunch products and storefront.
3. The production page has a canonical URL using the chosen deployed HTTPS origin and root path. It must not point to localhost, a preview URL, or the repository source URL.
4. Open Graph and Twitter metadata provide an accurate title, description, canonical page URL, and an absolute social-preview image URL. The preview image resolves in the production deployment and depicts the actual product or brand.
5. Search crawlers can access the public storefront. A production `robots.txt` does not block the page, and a sitemap lists the canonical storefront URL without development or preview URLs.
6. The page's meaningful storefront content, including its main heading and flavor names/descriptions, is present in the production-rendered page for crawlers. If client-side rendering alone does not meet the crawlability check, add prerendering or another suitable rendering approach.
7. Headings are semantically ordered, the page has a single primary `h1`, product images have useful alternative text, and links have descriptive accessible names.
8. If structured data is added, its product names, descriptions, and MYR prices match visible content. It does not claim unsupported stock status, ratings, reviews, or checkout capabilities.
9. SEO metadata and crawl files resolve correctly after `npm run build` and when deployed to the Vercel production origin.

## Decisions needed before implementation

- Confirm the preferred Malay page title and search description.
- Select the approved social-preview image and confirm its public production URL.
- Decide whether product structured data is appropriate for the demo storefront and which catalog details are authoritative.
- Identify any target search terms or additional languages beyond the current Malay page.

## Out of scope

- Paid search campaigns, external directory listings, or backlink acquisition.
- Claims about product certifications, health benefits, customer reviews, or stock unless independently verified and shown on the site.