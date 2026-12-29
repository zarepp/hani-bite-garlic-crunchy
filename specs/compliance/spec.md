# Malaysian E-commerce Compliance

## Status

Not implemented. A review of the storefront found that required seller, policy, privacy and product disclosures are missing. This is a to-do list, not legal advice; confirm the requirements with a qualified adviser. Items marked **Needs input** wait on details from the business owner; do not invent them and do not ship placeholders to production.

## Goal

Meet the minimum disclosure and consent requirements for selling food online in Malaysia: the Consumer Protection (Electronic Trade Transactions) Regulations 2012, the Personal Data Protection Act 2010 (PDPA), and the Food Act 1983 and Food Regulations 1985.

## Scope and constraints

- Pages and notices are written in Malay, with English alongside the PDPA notice.
- Disclosures must match what the business actually does. Do not claim halal status without JAKIM or JAIN certification.
- Legal text needs review by the owner before publication.

## To do

1. **Seller details (Needs input):** show the registered business name, SSM registration number, business address, phone number and email in the footer and on the checkout.
2. **Terms and conditions (Needs input):** publish Terma & Syarat covering ordering, pricing, payment methods and delivery.
3. **Refund, return and cancellation policy (Needs input):** publish a policy that checkout links to.
4. **Privacy notice (Needs input):** publish a PDPA notice, in Malay and English, covering the data collected (name, email, phone, address, sign-in identity), its purpose, disclosure to third parties (Billplz, Firebase, the email provider), retention, access and correction rights, and a contact for requests.
5. **Consent at checkout:** add a required checkbox linking to the terms, refund policy and privacy notice. The server rejects an order submitted without it.
6. **Delivery information (Needs input):** state the delivery area, estimated delivery time and delivery fee before payment.
7. **Food labelling (Needs input):** for each flavor, show ingredients, allergens, net weight, best-before or expiry information, and the producer's name and address.
8. **Social links:** replace the placeholder `#` Facebook, Instagram and Twitter links with real profiles, or remove them.
9. **Business licences (outside the code, Needs input):** confirm SSM registration, food premises registration or approval, food-handler training, and SST registration if turnover requires it. Record the confirmation here.

## Acceptance criteria

- Every item above is either implemented and visible on the production site, or marked not applicable with a reason.
- Footer and policy links work and open pages in Malay.
- No placeholder text such as "TBD" or "#" links remain in production.
