# Authentication and Guest Checkout

## Status

The Next.js app uses Firebase Authentication for Google and email/password accounts. Firestore and the former Firebase order backend are not used. Google sign-in requires the provider and deployed domain to be enabled in Firebase.

The "Log masuk" buttons are hidden while account features are unfinished (`isLoginEnabled` in `src/Storefront.jsx`). Visitors shop and check out as guests; the login requirements below apply once it is re-enabled.



## Goal

Let visitors open the sign-in flow from the landing page or cart, authenticate with Firebase, or continue browsing as a guest.

## Scope and constraints

- Google and email/password authentication use Firebase Authentication; the app does not store passwords or write user profiles to Firestore.
- Sign-in and guest flows preserve the visitor's originating context and cart contents.

## Acceptance criteria

1. A visitor can open the login flow from the landing page and from the shopping cart.
2. The login flow offers Google sign-in through Firebase Authentication.
3. The login flow offers email and password sign-in, and an account-creation path. Firebase Authentication manages credentials; the app does not write passwords to Firestore.
4. Authentication failures display a clear message without exposing provider internals or credentials.
5. After sign-in, the visitor can return to where they opened login. If they started from the cart, its contents and quantities are preserved.
6. The login flow offers a clear option to continue as a guest without creating an account or signing in.
7. Choosing guest continuation returns the visitor to the shopping flow. Guests and signed-in visitors can use checkout when the payment backend is configured.
8. If guest continuation starts from the cart, the cart contents and quantities are preserved.
9. A signed-in visitor can sign out. Missing or invalid Firebase configuration and authentication errors are clearly displayed.
10. Firebase web app settings are supplied through the `NEXT_PUBLIC_FIREBASE_*` environment variables. Local authentication can use the Firebase Authentication emulator; emulator accounts are separate from live accounts.

## Out of scope

- Password recovery or account deletion.
- Account-specific features such as order history or profile management.
- Linking PostgreSQL orders to Firebase accounts.