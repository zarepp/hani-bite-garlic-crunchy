# Malaysian E-commerce Compliance

## Status

Partly implemented: the footer shows the business name, SSM number, phone and the Facebook, Threads and TikTok links. The rest is outstanding. A review of the storefront found that required seller, policy, privacy and product disclosures are missing. This is a to-do list, not legal advice; confirm the requirements with a qualified adviser. Items marked **Needs input** wait on details from the business owner; do not invent them and do not ship placeholders to production.

## Goal

Meet the minimum disclosure and consent requirements for selling food online in Malaysia: the Consumer Protection (Electronic Trade Transactions) Regulations 2012, the Personal Data Protection Act 2010 (PDPA), and the Food Act 1983 and Food Regulations 1985.

## Scope and constraints

- Pages and notices are written in Malay, with English alongside the PDPA notice.
- Disclosures must match what the business actually does. Do not claim halal status without JAKIM or JAIN certification.
- Legal text needs review by the owner before publication.

## Business details provided

- Business name: Hydroponik Kuantan
- SSM registration number: 201803359993 (CA0282688-T)
- Phone: +6011-1164 8102
- Facebook: https://www.facebook.com/profile.php?id=61596780983855
- Threads: https://www.threads.com/@hanibitecrunchyseries
- TikTok: https://www.tiktok.com/@hanibitecrunchyseries
- Still needed: business address, contact email, delivery details, policy wording and food-labelling details.

## To do

1. **Seller details (name, SSM and phone done in the footer; Needs input: address and email, and showing them at checkout):** show the registered business name, SSM registration number, business address, phone number and email in the footer and on the checkout.
2. **Terms and conditions (Needs input):** publish Terma & Syarat covering ordering, pricing, payment methods and delivery.
3. **Refund, return and cancellation policy (draft done; owner review needed):** `public/polisi-bayaran-balik.pdf` (Malay and English) is linked from the footer. The terms (24-hour claim window, 7-14 working day refunds, no change-of-mind returns for food) are drafted defaults to confirm. Still to do: link it from checkout and add the contact email and address once known.
4. **Privacy notice (Needs input):** publish a PDPA notice, in Malay and English, covering the data collected (name, email, phone, address, sign-in identity), its purpose, disclosure to third parties (Billplz, Firebase, the email provider), retention, access and correction rights, and a contact for requests.
5. **Consent at checkout:** add a required checkbox linking to the terms, refund policy and privacy notice. The server rejects an order submitted without it.
6. **Delivery information (Needs input):** state the delivery area, estimated delivery time and delivery fee before payment.
7. **Food labelling (Needs input):** for each flavor, show ingredients, allergens, net weight, best-before or expiry information, and the producer's name and address.
8. **Social links (done):** replace the placeholder `#` footer links with the Facebook, Threads and TikTok profiles above, and remove the Instagram and Twitter links. Open them with `rel="noopener noreferrer"` and strip tracking parameters from the URLs.
9. **Business licences (outside the code, Needs input):** confirm SSM registration, food premises registration or approval, food-handler training, and SST registration if turnover requires it. Record the confirmation here.

## Acceptance criteria

- Every item above is either implemented and visible on the production site, or marked not applicable with a reason.
- Footer and policy links work and open pages in Malay.
- No placeholder text such as "TBD" or "#" links remain in production.
