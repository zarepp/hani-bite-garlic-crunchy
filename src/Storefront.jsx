'use client';

import { useEffect, useRef, useState } from 'react';
import { GoogleAuthProvider, createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, Check, LogIn, Minus, PackageCheck, Plus, ShoppingBag, Sparkles, X } from 'lucide-react';
import { getFirebaseAuth, isFirebaseConfigured } from './firebase-auth';
import { deliveryFeeCents, products } from '../lib/catalog';
import oriImage from './assets/images/cheese.png';
import cheeseImage from './assets/images/tomato.png';
import saltedEggImage from './assets/images/basil.png';
import logoImage from './assets/images/logo_hires.png';

const productDetails = {
  ori: { image: oriImage, description: 'Rasa klasik bawang putih yang ringkas dan memuaskan.' },
  cheese: { image: cheeseImage, description: 'Rasa keju yang lemak bertemu rangup bawang putih.' },
  'salted-egg': { image: saltedEggImage, description: 'Masin berlemak dengan rasa telur masin yang menyerlah.' },
};
const flavors = products.map((product) => ({
  ...product,
  ...productDetails[product.id],
  price: product.priceCents / 100,
}));

const deliveryFee = deliveryFeeCents / 100;
const checkoutStorageKey = 'hani-bite-pending-checkout';
const formatPrice = new Intl.NumberFormat('ms-MY', {
  style: 'currency',
  currency: 'MYR',
}).format;

function getAuthErrorMessage(error) {
  const messages = {
    'auth/email-already-in-use': 'E-mel ini sudah mempunyai akaun.',
    'auth/invalid-credential': 'E-mel atau kata laluan tidak betul.',
    'auth/invalid-email': 'Masukkan alamat e-mel yang sah.',
    'auth/network-request-failed': 'Tidak dapat menyambung. Semak sambungan internet dan cuba lagi.',
    'auth/operation-not-allowed': 'Kaedah log masuk ini belum diaktifkan.',
    'auth/popup-blocked': 'Tetingkap log masuk disekat oleh pelayar.',
    'auth/popup-closed-by-user': 'Log masuk Google dibatalkan.',
    'auth/too-many-requests': 'Terlalu banyak percubaan. Cuba lagi sebentar nanti.',
    'auth/unauthorized-domain': 'Domain ini belum dibenarkan untuk log masuk.',
    'auth/user-not-found': 'E-mel atau kata laluan tidak betul.',
    'auth/weak-password': 'Kata laluan perlu sekurang-kurangnya 6 aksara.',
    'auth/wrong-password': 'E-mel atau kata laluan tidak betul.',
  };
  return messages[error.code] || 'Log masuk tidak berjaya. Cuba lagi.';
}

function useParallax() {
  useEffect(() => {
    const sections = document.querySelectorAll('.hero, .about, .cta');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frameId = 0;

    function updateParallax() {
      frameId = 0;
      if (reducedMotion.matches) {
        sections.forEach((section) => section.style.removeProperty('--parallax-offset'));
        return;
      }

      const viewportCenter = window.innerHeight / 2;
      sections.forEach((section) => {
        const bounds = section.getBoundingClientRect();
        if (bounds.bottom > 0 && bounds.top < window.innerHeight) {
          const sectionCenter = bounds.top + bounds.height / 2;
          section.style.setProperty('--parallax-offset', `${(viewportCenter - sectionCenter) * 0.15}px`);
        }
      });
    }

    function requestParallaxUpdate() {
      if (!frameId) frameId = window.requestAnimationFrame(updateParallax);
    }

    window.addEventListener('scroll', requestParallaxUpdate, { passive: true });
    window.addEventListener('resize', requestParallaxUpdate);
    reducedMotion.addEventListener('change', requestParallaxUpdate);
    requestParallaxUpdate();

    return () => {
      window.removeEventListener('scroll', requestParallaxUpdate);
      window.removeEventListener('resize', requestParallaxUpdate);
      reducedMotion.removeEventListener('change', requestParallaxUpdate);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, []);
}

export default function Storefront() {
  useParallax();
  const [quantities, setQuantities] = useState({});
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [loginReturnToCart, setLoginReturnToCart] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [authInitError, setAuthInitError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [isOrderBusy, setIsOrderBusy] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState(null);
  const [completedOrderId, setCompletedOrderId] = useState(null);
  const [paymentNotice, setPaymentNotice] = useState('');
  const authRef = useRef(null);
  const orderBusyRef = useRef(false);
  const cartItems = flavors
    .filter((flavor) => quantities[flavor.id] > 0)
    .map((flavor) => ({ ...flavor, quantity: quantities[flavor.id] }));
  const itemCount = cartItems.reduce((total, item) => total + item.quantity, 0);
  const subtotal = cartItems.reduce((total, item) => total + item.price * item.quantity, 0);

  useEffect(() => {
    const controller = new AbortController();
    async function checkCheckout() {
      try {
        const response = await fetch('/api/checkout', { signal: controller.signal, cache: 'no-store' });
        setCheckoutAvailable(response.ok);
      } catch (error) {
        if (error.name !== 'AbortError') {
          console.error('Checkout availability check failed:', error);
          setCheckoutAvailable(false);
        }
      }
    }
    checkCheckout();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const returnOrderId = query.get('checkout') === 'return' ? query.get('order_id') : null;
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(checkoutStorageKey) || 'null');
    } catch (error) {
      console.error('Could not restore checkout:', error);
      setPaymentNotice('Status bayaran tidak dapat dipulihkan. Hubungi kedai sebelum membuat bayaran lain.');
      setIsCartOpen(true);
      return;
    }
    if (returnOrderId) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    }
    if (!saved?.orderId) {
      if (returnOrderId) {
        setPaymentNotice('Status bayaran tidak dapat dipulihkan. Hubungi kedai sebelum membuat bayaran lain.');
        setIsCartOpen(true);
      }
      return;
    }
    const restored = {};
    for (const item of Array.isArray(saved.items) ? saved.items : []) {
      if (flavors.some((flavor) => flavor.id === item?.id)
        && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 50) {
        restored[item.id] = item.quantity;
      }
    }
    setQuantities(restored);
    setPendingOrderId(saved.orderId);
    setPaymentNotice(returnOrderId && returnOrderId !== saved.orderId
      ? 'Rujukan bayaran tidak sepadan. Pesanan asal masih sedang disemak.'
      : 'Bayaran sedang disahkan. Jangan buat bayaran lain sehingga status disahkan.');
    setIsCartOpen(true);
  }, []);

  useEffect(() => {
    if (!pendingOrderId) return undefined;
    let active = true;
    let timer;
    let attempts = 0;

    async function checkStatus() {
      attempts += 1;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(pendingOrderId)}`, { cache: 'no-store' });
        if (!response.ok) throw new Error('status_unavailable');
        const data = await response.json();
        if (!active) return;
        if (data.status === 'succeeded' || data.status === 'failed') {
          sessionStorage.removeItem(checkoutStorageKey);
          setPendingOrderId(null);
          if (data.status === 'succeeded') {
            setQuantities({});
            setPaymentNotice('');
            setCompletedOrderId(pendingOrderId);
          } else {
            setPaymentNotice('Bayaran tidak berjaya. Troli anda tersedia untuk dicuba semula.');
          }
          return;
        }
      } catch (error) {
        console.error('Payment status check failed:', error);
      }
      if (!active) return;
      if (attempts < 20) timer = window.setTimeout(checkStatus, 3000);
      else setPaymentNotice('Status bayaran belum dapat disahkan. Muat semula halaman atau hubungi kedai sebelum membuat bayaran lain.');
    }
    checkStatus();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pendingOrderId]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthInitError('Firebase Authentication belum dikonfigurasikan.');
      setIsAuthReady(true);
      return undefined;
    }

    try {
      const auth = getFirebaseAuth();
      authRef.current = auth;
      return onAuthStateChanged(auth, (user) => {
        setCurrentUser(user);
        setIsAuthReady(true);
      }, (error) => {
        console.error('Firebase Authentication state listener failed:', error.code);
        setAuthInitError('Tidak dapat menyemak status log masuk. Muat semula halaman dan cuba lagi.');
        setIsAuthReady(true);
      });
    } catch (error) {
      console.error('Firebase Authentication initialization failed:', error.code);
      setAuthInitError('Firebase Authentication tidak dapat dimulakan. Semak konfigurasi aplikasi.');
      setIsAuthReady(true);
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!isCartOpen && !isLoginOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setIsCartOpen(false);
        setIsLoginOpen(false);
      }
    }

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [isCartOpen, isLoginOpen]);

  function closePanels() {
    setIsCartOpen(false);
    setIsLoginOpen(false);
  }

  function openLogin(fromCart) {
    setLoginReturnToCart(fromCart);
    setLoginError('');
    setIsCreatingAccount(false);
    setIsCartOpen(false);
    setIsLoginOpen(true);
  }

  function returnFromLogin() {
    setIsLoginOpen(false);
    setLoginError('');
    setIsCartOpen(loginReturnToCart);
  }

  async function submitLogin(event) {
    event.preventDefault();
    if (!authRef.current) {
      setLoginError('Firebase Authentication belum tersedia.');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('email')).trim();
    const password = String(formData.get('password'));
    setIsAuthBusy(true);
    setLoginError('');
    try {
      const credential = isCreatingAccount
        ? await createUserWithEmailAndPassword(authRef.current, email, password)
        : await signInWithEmailAndPassword(authRef.current, email, password);
      setCurrentUser(credential.user);
    } catch (error) {
      setLoginError(getAuthErrorMessage(error));
    } finally {
      setIsAuthBusy(false);
    }
  }

  async function signInWithGoogle() {
    if (!authRef.current) {
      setLoginError('Firebase Authentication belum tersedia.');
      return;
    }
    setIsAuthBusy(true);
    setLoginError('');
    try {
      const credential = await signInWithPopup(authRef.current, new GoogleAuthProvider());
      setCurrentUser(credential.user);
    } catch (error) {
      setLoginError(getAuthErrorMessage(error));
    } finally {
      setIsAuthBusy(false);
    }
  }

  async function signOutUser() {
    setIsAuthBusy(true);
    setLoginError('');
    try {
      await signOut(authRef.current);
    } catch (error) {
      console.error('Firebase sign-out failed:', error.code);
      setLoginError('Log keluar tidak berjaya. Cuba lagi.');
    } finally {
      setIsAuthBusy(false);
    }
  }

  function updateQuantity(id, change) {
    setQuantities((current) => {
      const next = { ...current };
      const quantity = Math.min(50, Math.max(0, (current[id] || 0) + change));
      if (quantity === 0) delete next[id];
      else next[id] = quantity;
      return next;
    });
  }

  function addToCart(id) {
    if (!pendingOrderId && !isOrderBusy) {
      setPaymentNotice('');
      setCompletedOrderId(null);
      updateQuantity(id, 1);
    }
    setIsCartOpen(true);
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (!checkoutAvailable || pendingOrderId || orderBusyRef.current) return;
    const formData = new FormData(event.currentTarget);
    orderBusyRef.current = true;
    setIsOrderBusy(true);
    setCheckoutError('');
    try {
      const items = cartItems.map(({ id, quantity }) => ({ id, quantity }));
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: {
            name: formData.get('customerName'),
            email: formData.get('customerEmail'),
            phone: formData.get('phone'),
            address: formData.get('address'),
          },
          items,
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        setCheckoutError(result.error === 'invalid_order'
          ? 'Semak maklumat penghantaran dan item dalam troli.'
          : result.error === 'bill_creation_uncertain'
            ? 'Bil mungkin telah dibuat. Hubungi kedai sebelum mencuba lagi.'
            : 'Bil tidak dapat disediakan. Cuba lagi atau hubungi kedai.');
        return;
      }
      const result = await response.json();
      setPendingOrderId(result.orderId);
      sessionStorage.setItem(checkoutStorageKey, JSON.stringify({ orderId: result.orderId, items }));
      window.location.assign(result.billUrl);
    } catch (error) {
      console.error('Checkout failed:', error);
      setCheckoutError('Bil tidak dapat dibuka. Hubungi kedai sebelum mencuba lagi.');
      setPaymentNotice('Jika bil telah dibuat, jangan buat bayaran lain sebelum menghubungi kedai.');
    } finally {
      orderBusyRef.current = false;
      setIsOrderBusy(false);
    }
  }

  return (
    <>
      <header className="shop-header">
        <a className="shop-brand" href="#top" aria-label="Hani Bite, ke halaman utama">
          <img className="shop-logo" src={logoImage.src} alt="Hani Bite" />
        </a>
        <nav className="shop-nav" aria-label="Navigasi utama">
          <a href="#flavors">Pilih perisa</a>
        </nav>
        <button className="login-trigger" type="button" onClick={() => openLogin(false)}>
          <LogIn size={17} aria-hidden="true" />
          <span>{currentUser ? 'Akaun' : 'Log masuk'}</span>
        </button>
        <button
          className="cart-trigger"
          type="button"
          onClick={() => setIsCartOpen(true)}
          aria-label={`Buka troli, ${itemCount} item`}
        >
          <ShoppingBag size={18} aria-hidden="true" />
          <span>Troli</span>
          <span className="cart-count" aria-live="polite">{itemCount}</span>
        </button>
      </header>

      <main>
        <section className="hero" id="top">
          <div className="hero-content">
            <h1>Garlic Crunch Sedap</h1>
            <p>Sekali ngap, tak leh stop!</p>
          </div>
        </section>
        <section className="about">
          <div className="content">
            <h2>Tentang Garlic Crunch Kami</h2>
            <p>
              Garlic crunch kami dihasilkan daripada bahan-bahan terbaik, diinspirasikan
              daripada resipi tradisional. Setiap gigitan rangup, keemasan dan penuh dengan
              aroma bawang putih yang kaya. Ia satu citarasa sempurna yang sukar dihentikan
              pada satu gigitan sahaja.
            </p>
          </div>
        </section>
        <div id="flavors">
          <section className="ingredients" aria-labelledby="ingredients-title">
            <div className="ingredients-content">
              <header className="ingredients-heading">
                <p className="ingredients-eyebrow">PILIHAN RASA</p>
                <h2 id="ingredients-title">Cari rangup kegemaran anda.</h2>
                <p>Tiga perisa, satu cara untuk menikmati rangup bawang putih.</p>
              </header>
              <div className="ingredients-list">
                {flavors.map((flavor) => (
                  <article className="ingredient" key={flavor.id}>
                    <div className="ingredient-media">
                      <img src={flavor.image.src} alt={`Balang Hani Bite perisa ${flavor.name}`} />
                    </div>
                    <div className="ingredient-copy">
                      <h3>{flavor.name}</h3>
                      <p>{flavor.description}</p>
                      <div className="ingredient-actions">
                        <span className="ingredient-price">{formatPrice(flavor.price)}</span>
                        <button className="add-to-cart" type="button" onClick={() => addToCart(flavor.id)}>
                          <Plus size={16} aria-hidden="true" />
                          <span>Tambah ke troli</span>
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        </div>
        <section className="cta">
          <div className="cta-content">
            <h2>Nak rasa kehebatan Garlic Crunch?</h2>
            <a href="#flavors" className="btn">Pilih perisa sekarang</a>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-content">
          <p>&copy; 2026 HANI BITE CRUNCHY. Hak cipta terpelihara.</p>
          <p>
            Follow us on: <a href="#">Facebook</a> | <a href="#">Instagram</a> |{' '}
            <a href="#">Twitter</a>
          </p>
        </div>
      </footer>

      {(isCartOpen || isLoginOpen) && (
        <div className="cart-overlay" onClick={closePanels}>
          <aside
            className="cart-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="panel-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="cart-heading">
              <div>
                <p className="cart-eyebrow">HANI BITE</p>
                <h2 id="panel-title">{isLoginOpen ? 'Log masuk' : completedOrderId ? 'Pesanan anda' : 'Troli anda'}</h2>
              </div>
              <div className="cart-heading-actions">
                {!isLoginOpen && !completedOrderId && (
                  <button className="drawer-login" type="button" onClick={() => openLogin(true)}>
                    <LogIn size={15} aria-hidden="true" />
                    <span>{currentUser ? 'Akaun' : 'Log masuk'}</span>
                  </button>
                )}
                <button className="cart-close" type="button" onClick={closePanels} aria-label="Tutup">
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </header>

            {paymentNotice && !isLoginOpen && <p className="checkout-note" role="status">{paymentNotice}</p>}

            {isLoginOpen ? (
              currentUser ? (
                <section className="order-success" aria-live="polite">
                  <p className="cart-eyebrow">AKAUN</p>
                  <h3>Anda telah log masuk.</h3>
                  <p>{currentUser.email}</p>
                  {loginError && <p className="login-error" role="alert">{loginError}</p>}
                  <button className="checkout-button" type="button" onClick={signOutUser} disabled={isAuthBusy}>
                    Log keluar
                  </button>
                  <button className="guest-button" type="button" onClick={returnFromLogin}>
                    {loginReturnToCart ? 'Kembali ke troli' : 'Kembali ke kedai'}
                  </button>
                </section>
              ) : (
                <section className="login-panel">
                  <p className="login-intro">Log masuk untuk meneruskan dengan akaun Hani Bite.</p>
                  {authInitError && <p className="login-error" role="alert">{authInitError}</p>}
                  <button
                    className="google-login"
                    type="button"
                    onClick={signInWithGoogle}
                    disabled={!isAuthReady || Boolean(authInitError) || isAuthBusy}
                  >
                    Sign in with Google
                  </button>
                  <div className="login-divider"><span>atau guna e-mel</span></div>
                  <form className="login-form" onSubmit={submitLogin}>
                    <label htmlFor="account-email">Alamat e-mel</label>
                    <input id="account-email" name="email" type="email" autoComplete="email" required />
                    <label htmlFor="account-password">Kata laluan</label>
                    <input
                      id="account-password"
                      name="password"
                      type="password"
                      autoComplete={isCreatingAccount ? 'new-password' : 'current-password'}
                      minLength={6}
                      required
                    />
                    {loginError && <p className="login-error" role="alert">{loginError}</p>}
                    <button className="checkout-button" type="submit" disabled={!isAuthReady || Boolean(authInitError) || isAuthBusy}>
                      {isAuthBusy ? 'Sila tunggu...' : isCreatingAccount ? 'Buat akaun' : 'Log masuk'}
                    </button>
                  </form>
                  <button
                    className="guest-button"
                    type="button"
                    disabled={isAuthBusy}
                    onClick={() => {
                      setLoginError('');
                      setIsCreatingAccount((current) => !current);
                    }}
                  >
                    {isCreatingAccount ? 'Sudah ada akaun? Log masuk' : 'Belum ada akaun? Daftar'}
                  </button>
                  <button className="guest-button" type="button" onClick={returnFromLogin}>
                    Teruskan sebagai tetamu
                  </button>
                </section>
              )
            ) : completedOrderId ? (
              <section className="payment-success">
                <div className="payment-success-art" aria-hidden="true">
                  <Sparkles className="payment-success-sparkle payment-success-sparkle-left" size={23} />
                  <span className="payment-success-check"><Check size={38} strokeWidth={2.8} /></span>
                  <Sparkles className="payment-success-sparkle payment-success-sparkle-right" size={19} />
                </div>
                <div className="payment-success-copy" role="status" aria-live="polite">
                  <p className="payment-success-eyebrow">PEMBAYARAN DISAHKAN</p>
                  <h3>Terima kasih!<br />Pesanan anda diterima.</h3>
                  <p>Bayaran anda berjaya. Tak sabar nak berkongsi kerangupan Hani Bite dengan anda!</p>
                  <div className="payment-success-reference">
                    <span>RUJUKAN RINGKAS</span>
                    <strong>{completedOrderId.slice(0, 5).toUpperCase()}</strong>
                  </div>
                </div>
                <details className="payment-success-reference-full">
                  <summary>Lihat rujukan penuh</summary>
                  <p>{completedOrderId}</p>
                </details>
                <div className="payment-success-next">
                  <span className="payment-success-next-icon"><PackageCheck size={21} aria-hidden="true" /></span>
                  <div>
                    <strong>Apa yang seterusnya?</strong>
                    <p>Pasukan kami akan memproses pesanan anda. Simpan rujukan penuh jika anda perlu menghubungi kami.</p>
                  </div>
                </div>
                <button className="checkout-button payment-success-button" type="button" onClick={() => {
                  setCompletedOrderId(null);
                  setIsCartOpen(false);
                }}>
                  Teruskan membeli-belah <ArrowRight size={17} aria-hidden="true" />
                </button>
              </section>
            ) : itemCount === 0 ? (
              <section className="empty-cart">
                <ShoppingBag size={34} aria-hidden="true" />
                <h3>Troli masih kosong</h3>
                <p>Pilih perisa kegemaran anda untuk mula membuat pesanan.</p>
                <button className="checkout-button" type="button" onClick={() => setIsCartOpen(false)}>
                  Lihat semua perisa <ArrowRight size={16} aria-hidden="true" />
                </button>
              </section>
            ) : (
              <>
                <div className="cart-items" aria-label="Item dalam troli">
                  {cartItems.map((item) => (
                    <article className="cart-item" key={item.id}>
                      <img src={item.image.src} alt="" />
                      <div className="cart-item-info">
                        <h3>{item.name}</h3>
                        <p>{formatPrice(item.price)} / balang</p>
                        <div className="quantity-control" aria-label={`Kuantiti ${item.name}`}>
                          <button type="button" onClick={() => updateQuantity(item.id, -1)} aria-label={`Kurangkan ${item.name}`} disabled={Boolean(pendingOrderId) || isOrderBusy}>
                            <Minus size={14} aria-hidden="true" />
                          </button>
                          <span>{item.quantity}</span>
                          <button type="button" onClick={() => updateQuantity(item.id, 1)} aria-label={`Tambah ${item.name}`} disabled={item.quantity >= 50 || Boolean(pendingOrderId) || isOrderBusy}>
                            <Plus size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <strong>{formatPrice(item.price * item.quantity)}</strong>
                    </article>
                  ))}
                </div>
                <form className="checkout-form" onSubmit={submitOrder}>
                  <h3>Maklumat penghantaran</h3>
                  <label htmlFor="customer-name">Nama penuh</label>
                  <input id="customer-name" name="customerName" autoComplete="name" maxLength={80} required />
                  <label htmlFor="customer-email">Alamat e-mel</label>
                  <input id="customer-email" name="customerEmail" type="email" autoComplete="email" maxLength={254} required />
                  <label htmlFor="customer-phone">Nombor telefon</label>
                  <input id="customer-phone" name="phone" type="tel" autoComplete="tel" pattern="[+]?[0-9]{8,15}" required />
                  <label htmlFor="customer-address">Alamat penghantaran</label>
                  <textarea id="customer-address" name="address" autoComplete="street-address" rows={3} minLength={8} maxLength={500} required />
                  <div className="order-summary">
                    <div><span>Subtotal ({itemCount} item)</span><strong>{formatPrice(subtotal)}</strong></div>
                    <div><span>Penghantaran</span><strong>{formatPrice(deliveryFee)}</strong></div>
                    <div className="order-total"><span>Jumlah</span><strong>{formatPrice(subtotal + deliveryFee)}</strong></div>
                  </div>
                  {checkoutError && <p className="login-error" role="alert">{checkoutError}</p>}
                  <button className="checkout-button" type="submit" disabled={!checkoutAvailable || isOrderBusy || Boolean(pendingOrderId)}>
                    {isOrderBusy ? 'Membuka Billplz...' : 'Bayar dengan FPX'}
                  </button>
                  <p className="checkout-note">
                    {checkoutAvailable
                      ? 'Pembayaran diproses pada halaman selamat Billplz.'
                      : 'Pesanan dan pembayaran belum tersedia. Sila cuba lagi kemudian.'}
                  </p>
                </form>
              </>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
