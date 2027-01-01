'use client';

import { useEffect, useRef, useState } from 'react';
import { GoogleAuthProvider, createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, LogIn, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { getFirebaseAuth, isFirebaseConfigured } from './firebase-auth';
import PaymentSuccess from './PaymentSuccess';
import { useRouter } from 'next/navigation';
import { products } from '../lib/catalog';
import { cashOnDeliveryStorageKey, checkoutStorageKey } from '../lib/checkout-storage';
import { cashOnDeliveryMethod, isValidOrderId } from '../lib/order';
import oriImage from './assets/images/cheese.png';
import cheeseImage from './assets/images/tomato.png';
import saltedEggImage from './assets/images/basil.png';
import comboImage from './assets/images/combo.jpg';
import logoImage from './assets/images/logo_hires.png';

const productDetails = {
  ori: { image: oriImage, description: 'Rasa klasik bawang putih yang ringkas dan memuaskan.' },
  cheese: { image: cheeseImage, description: 'Rasa keju yang lemak bertemu rangup bawang putih.' },
  'salted-egg': { image: saltedEggImage, description: 'Masin berlemak dengan rasa telur masin yang menyerlah.' },
  combo: { image: comboImage, description: 'Satu balang setiap perisa: Ori, Cheese dan Salted Egg. Penghantaran percuma.' },
};
const flavors = products.map((product) => ({
  ...product,
  ...productDetails[product.id],
}));

// Hides the "Log masuk" buttons until account features are finished.
const isLoginEnabled = false;
// Hides cash on delivery from the payment methods; the server still accepts it.
const isCodEnabled = false;
const codMethod = { code: cashOnDeliveryMethod, name: 'Tunai semasa penghantaran (COD)', active: true, gateways: [] };
const priceFormat = new Intl.NumberFormat('ms-MY', {
  style: 'currency',
  currency: 'MYR',
});
const formatPrice = (cents) => (Number.isFinite(cents) ? priceFormat.format(cents / 100) : '—');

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

export default function Storefront({ pricing }) {
  useParallax();
  const router = useRouter();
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
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [onlineUnavailable, setOnlineUnavailable] = useState(false);
  const [selectedMethodCode, setSelectedMethodCode] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [isOrderBusy, setIsOrderBusy] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState(null);
  const [completedOrderId, setCompletedOrderId] = useState(null);
  const [completedCashOnDelivery, setCompletedCashOnDelivery] = useState(false);
  const [codAttempt, setCodAttempt] = useState(null);
  const [paymentNotice, setPaymentNotice] = useState('');
  const [restoredForm, setRestoredForm] = useState(null);
  const authRef = useRef(null);
  const orderBusyRef = useRef(false);
  const carouselRef = useRef(null);
  const [carouselEdges, setCarouselEdges] = useState({ start: true, end: false });
  const cartItems = flavors
    .filter((flavor) => quantities[flavor.id] > 0)
    .map((flavor) => ({ ...flavor, priceCents: pricing?.prices[flavor.id], quantity: quantities[flavor.id] }));
  function updateCarouselEdges() {
    const list = carouselRef.current;
    if (!list) return;
    setCarouselEdges({
      start: list.scrollLeft <= 4,
      end: list.scrollLeft + list.clientWidth >= list.scrollWidth - 4,
    });
  }

  function scrollCarousel(direction) {
    const list = carouselRef.current;
    const card = list?.querySelector('.ingredient');
    if (!card) return;
    list.scrollBy({ left: direction * (card.offsetWidth + 18), behavior: 'smooth' });
  }

  useEffect(() => {
    updateCarouselEdges();
    window.addEventListener('resize', updateCarouselEdges);
    return () => window.removeEventListener('resize', updateCarouselEdges);
  }, [pricing]);

  const itemCount = cartItems.reduce((total, item) => total + item.quantity, 0);
  const subtotalCents = cartItems.reduce((total, item) => total + item.priceCents * item.quantity, 0);
  const deliveryFeeCents = cartItems.some((item) => pricing?.freeDelivery?.includes(item.id)) ? 0 : pricing?.deliveryFeeCents;
  const totalCents = subtotalCents + deliveryFeeCents;
  const fpxMethod = paymentMethods.find((method) => method.code === 'fpx');
  const checkoutMethods = [
    { code: 'fpx', name: 'FPX', active: fpxMethod?.active ?? false, gateways: fpxMethod?.gateways ?? [] },
    ...(isCodEnabled ? [codMethod] : []),
  ];
  const isCashOnDelivery = selectedMethodCode === cashOnDeliveryMethod;

  useEffect(() => {
    const controller = new AbortController();
    async function checkCheckout() {
      try {
        const response = await fetch('/api/checkout', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('checkout_unavailable');
        const data = await response.json();
        if (!Array.isArray(data.methods) || typeof data.available !== 'boolean') throw new Error('gateways_unavailable');
        setPaymentMethods(data.methods);
        setOnlineUnavailable(Boolean(data.onlineUnavailable));
        setCheckoutAvailable(data.available);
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
    try {
      const saved = sessionStorage.getItem(cashOnDeliveryStorageKey);
      if (saved) {
        setCodAttempt(saved);
        setSelectedMethodCode(cashOnDeliveryMethod);
        setPaymentNotice(`Pesanan COD mungkin telah diterima (rujukan ${saved}). Masukkan semula maklumat yang sama dan cuba lagi, atau hubungi kedai sebelum membuat pesanan lain.`);
        setIsCartOpen(true);
      }
    } catch (error) {
      console.error('Could not restore COD attempt:', error);
      setPaymentNotice('Pesanan COD terdahulu tidak dapat disemak. Hubungi kedai sebelum membuat pesanan lain.');
      setIsCartOpen(true);
    }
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
    if (saved.form) {
      setRestoredForm(saved.form);
      setSelectedMethodCode('fpx');
    }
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
            setCompletedCashOnDelivery(false);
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
      if (!codAttempt) setPaymentNotice('');
      setCompletedOrderId(null);
      updateQuantity(id, 1);
    }
    setIsCartOpen(true);
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (!checkoutAvailable || !pricing || pendingOrderId || orderBusyRef.current) return;
    const formData = new FormData(event.currentTarget);
    orderBusyRef.current = true;
    setIsOrderBusy(true);
    setCheckoutError('');
    let requestId;
    let isNewCodAttempt = false;
    try {
      const items = cartItems.map(({ id, quantity }) => ({ id, quantity }));
      if (isCashOnDelivery) {
        isNewCodAttempt = !sessionStorage.getItem(cashOnDeliveryStorageKey);
        requestId = sessionStorage.getItem(cashOnDeliveryStorageKey) || crypto.randomUUID();
        if (!isValidOrderId(requestId)) throw new Error('invalid_cod_attempt');
        sessionStorage.setItem(cashOnDeliveryStorageKey, requestId);
        setCodAttempt(requestId);
      } else if (sessionStorage.getItem(cashOnDeliveryStorageKey)) {
        setCheckoutError('Selesaikan pesanan COD terdahulu atau hubungi kedai sebelum membuat pesanan lain.');
        return;
      }
      const customer = {
        name: formData.get('customerName'),
        email: formData.get('customerEmail'),
        phone: formData.get('phone'),
        address: formData.get('address'),
      };
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer,
          items,
          totalCents,
          methodCode: selectedMethodCode,
          requestId,
          gatewayCode: isCashOnDelivery ? null : formData.get('gatewayCode'),
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        if (result.error === 'price_changed') {
          // A rejected first attempt created no order, so it must not block other payment methods.
          if (isNewCodAttempt) {
            sessionStorage.removeItem(cashOnDeliveryStorageKey);
            setCodAttempt(null);
          }
          router.refresh();
          setCheckoutError('Harga telah dikemas kini. Semak jumlah baharu dan cuba lagi.');
          return;
        }
        setCheckoutError(result.error === 'order_conflict'
          ? `Maklumat tidak sepadan dengan percubaan COD terdahulu. Hubungi kedai dengan rujukan ${requestId}.`
          : result.error === 'order_creation_uncertain'
            ? `Pesanan mungkin diterima. Cuba lagi dengan maklumat yang sama atau hubungi kedai dengan rujukan ${requestId}.`
          : result.error === 'invalid_order'
          ? 'Semak maklumat penghantaran dan item dalam troli.'
          : result.error === 'invalid_gateway'
            ? 'Kaedah pembayaran tidak tersedia. Pilih kaedah lain atau hubungi kedai.'
          : result.error === 'bill_creation_uncertain'
            ? 'Bil mungkin telah dibuat. Hubungi kedai sebelum mencuba lagi.'
            : isCashOnDelivery
              ? `Pesanan tidak dapat disahkan. Cuba lagi dengan maklumat yang sama atau hubungi kedai dengan rujukan ${requestId}.`
              : 'Bil tidak dapat disediakan. Cuba lagi atau hubungi kedai.');
        return;
      }
      const result = await response.json();
      if (isCashOnDelivery) {
        if (result.orderId !== requestId || result.paymentMethod !== 'cash_on_delivery') throw new Error('invalid_cod_response');
        sessionStorage.removeItem(cashOnDeliveryStorageKey);
        setCodAttempt(null);
        setPaymentNotice('');
        setQuantities({});
        setCompletedCashOnDelivery(true);
        setCompletedOrderId(result.orderId);
        return;
      }
      setPendingOrderId(result.orderId);
      // Kept for this tab only, so the form can be refilled if the payment fails.
      sessionStorage.setItem(checkoutStorageKey, JSON.stringify({
        orderId: result.orderId, items, form: { ...customer, gatewayCode: formData.get('gatewayCode') },
      }));
      window.location.assign(result.billUrl);
    } catch (error) {
      console.error('Checkout failed:', error);
      if (isCashOnDelivery) {
        setCheckoutError(requestId
          ? `Pesanan mungkin telah diterima. Cuba lagi dengan maklumat yang sama atau hubungi kedai dengan rujukan ${requestId}.`
          : 'Pesanan tidak dapat disediakan. Hubungi kedai sebelum mencuba lagi.');
      } else {
        setCheckoutError('Bil tidak dapat dibuka. Hubungi kedai sebelum mencuba lagi.');
        setPaymentNotice('Jika bil telah dibuat, jangan buat bayaran lain sebelum menghubungi kedai.');
      }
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
        {isLoginEnabled && (
          <button className="login-trigger" type="button" onClick={() => openLogin(false)}>
            <LogIn size={17} aria-hidden="true" />
            <span>{currentUser ? 'Akaun' : 'Log masuk'}</span>
          </button>
        )}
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
            <p>Sekali ngap, tak boleh berhenti</p>
          </div>
        </section>
        <section className="about">
          <div className="content">
            <h2>Tentang Hani Bite Crunchy Garlic</h2>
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
              <div className="ingredients-carousel">
              <button type="button" className="carousel-button carousel-button-prev" aria-label="Produk sebelumnya"
                onClick={() => scrollCarousel(-1)} disabled={carouselEdges.start}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <div className="ingredients-list" ref={carouselRef} onScroll={updateCarouselEdges}
                role="region" aria-label="Senarai produk" tabIndex={0}>
                {flavors.filter((flavor) => !pricing || Number.isInteger(pricing.prices[flavor.id])).map((flavor) => (
                  <article className="ingredient" key={flavor.id}>
                    <div className="ingredient-media">
                      <img src={flavor.image.src} alt={flavor.id === 'combo' ? 'Combo tiga balang Hani Bite: Salted Egg, Ori dan Cheese' : `Balang Hani Bite perisa ${flavor.name}`} />
                    </div>
                    <div className="ingredient-copy">
                      <h3>{flavor.name}</h3>
                      <p>{flavor.description}</p>
                      <div className="ingredient-actions">
                        <span className="ingredient-price">
                          {pricing?.regularPrices?.[flavor.id] > pricing?.prices[flavor.id] && (
                            <s className="ingredient-price-was">{formatPrice(pricing.regularPrices[flavor.id])}</s>
                          )}{' '}
                          {formatPrice(pricing?.prices[flavor.id])}
                        </span>
                        <button className="add-to-cart" type="button" onClick={() => addToCart(flavor.id)}>
                          <Plus size={16} aria-hidden="true" />
                          <span>Tambah ke troli</span>
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <button type="button" className="carousel-button carousel-button-next" aria-label="Produk seterusnya"
                onClick={() => scrollCarousel(1)} disabled={carouselEdges.end}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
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
          <p>&copy; 2027 Hydroponik Kuantan (SSM 201803359993 / CA0282688-T). Hak cipta terpelihara.</p>
          <p>Telefon: <a href="tel:+601111648102">+6011-1164 8102</a></p>
          <p><a href="/polisi-bayaran-balik.pdf" target="_blank" rel="noopener noreferrer">Polisi Pemulangan &amp; Bayaran Balik (PDF)</a></p>
          <p>
            Ikuti kami:{' '}
            <a href="https://www.facebook.com/profile.php?id=61596780983855" target="_blank" rel="noopener noreferrer">Facebook</a>
            {' | '}
            <a href="https://www.threads.com/@hanibitecrunchyseries" target="_blank" rel="noopener noreferrer">Threads</a>
            {' | '}
            <a href="https://www.tiktok.com/@hanibitecrunchyseries" target="_blank" rel="noopener noreferrer">TikTok</a>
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
                {isLoginEnabled && !isLoginOpen && !completedOrderId && (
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
              <PaymentSuccess orderId={completedOrderId} cashOnDelivery={completedCashOnDelivery} onContinue={() => {
                  setCompletedOrderId(null);
                  setCompletedCashOnDelivery(false);
                  setIsCartOpen(false);
                }} />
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
                        <p>{formatPrice(item.priceCents)} / balang</p>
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
                      <strong>{formatPrice(item.priceCents * item.quantity)}</strong>
                    </article>
                  ))}
                </div>
                <form className="checkout-form" onSubmit={submitOrder}>
                  <h3>Maklumat penghantaran</h3>
                  <label htmlFor="customer-name">Nama penuh</label>
                  <input id="customer-name" name="customerName" defaultValue={restoredForm?.name} autoComplete="name" maxLength={80} required />
                  <label htmlFor="customer-email">Alamat e-mel</label>
                  <input id="customer-email" name="customerEmail" defaultValue={restoredForm?.email} type="email" autoComplete="email" maxLength={254} required />
                  <label htmlFor="customer-phone">Nombor telefon</label>
                  <input id="customer-phone" name="phone" defaultValue={restoredForm?.phone} type="tel" autoComplete="tel" pattern="[+]?[0-9]{8,15}" required />
                  <label htmlFor="customer-address">Alamat penghantaran</label>
                  <textarea id="customer-address" name="address" defaultValue={restoredForm?.address} autoComplete="street-address" rows={3} minLength={8} maxLength={500} required />
                  <section className="payment-section" aria-labelledby="payment-methods-title">
                    <fieldset className="payment-methods">
                      <legend id="payment-methods-title"><h3>Kaedah pembayaran</h3></legend>
                      {checkoutMethods.map((method) => {
                        const unavailable = !method.active || (method.code !== cashOnDeliveryMethod && method.gateways.length === 0);
                        const disabled = unavailable || isOrderBusy || Boolean(pendingOrderId)
                          || (Boolean(codAttempt) && method.code !== cashOnDeliveryMethod);
                        const expanded = method.code === 'fpx' && selectedMethodCode === 'fpx';
                        return (
                          <div key={method.code} className={method.code === 'fpx' ? 'fpx-accordion' : undefined}>
                            <div className={`payment-method-row${method.code === 'fpx' ? ' has-toggle' : ''}${expanded ? ' is-expanded' : ''}`}>
                              <label className={`payment-method-option${selectedMethodCode === method.code ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}>
                                <span className="payment-method-check">
                                  <input type="checkbox" name="methodCode" value={method.code} checked={selectedMethodCode === method.code}
                                    onChange={(event) => setSelectedMethodCode(event.target.checked ? method.code : '')}
                                    disabled={disabled} />
                                  <Check size={14} strokeWidth={3} aria-hidden="true" />
                                </span>
                                <span>{method.name}{unavailable && ' (tidak tersedia)'}</span>
                              </label>
                              {method.code === 'fpx' && (
                                <button className="payment-method-toggle" type="button" aria-expanded={expanded}
                                  aria-controls="fpx-banks" aria-label={expanded ? 'Tutup pilihan bank FPX' : 'Buka pilihan bank FPX'}
                                  disabled={disabled} onClick={() => setSelectedMethodCode(expanded ? '' : 'fpx')}>
                                  <ChevronDown size={18} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                            {method.code === 'fpx' && <div id="fpx-banks" className={`fpx-panel${expanded ? ' is-open' : ''}`} inert={!expanded}>
                              <div>
                                {/* Remounting on toggle clears the chosen bank; disabled keeps hidden radios out of form validation. */}
                                <fieldset className="fpx-banks" aria-label="Pilih bank" key={expanded ? 'open' : 'closed'} disabled={!expanded}>
                                  {method.gateways.map((gateway) => (
                                    <label className="fpx-bank-option" key={gateway.code}>
                                      <input type="radio" name="gatewayCode" value={gateway.code} required
                                        defaultChecked={restoredForm?.gatewayCode === gateway.code}
                                        disabled={isOrderBusy || Boolean(pendingOrderId)} />
                                      <span>{gateway.name}</span>
                                    </label>
                                  ))}
                                </fieldset>
                              </div>
                            </div>}
                          </div>
                        );
                      })}
                    </fieldset>
                    {onlineUnavailable && <p className="checkout-note" role="status">Pembayaran dalam talian tidak tersedia buat masa ini. COD masih boleh dipilih.</p>}
                  </section>
                  <div className="order-summary">
                    <div><span>Subtotal ({itemCount} item)</span><strong>{formatPrice(subtotalCents)}</strong></div>
                    <div><span>Penghantaran</span><strong>{deliveryFeeCents === 0 ? 'Percuma' : formatPrice(deliveryFeeCents)}</strong></div>
                    <div className="order-total"><span>Jumlah</span><strong>{formatPrice(totalCents)}</strong></div>
                  </div>
                  {checkoutError && <p className="login-error" role="alert">{checkoutError}</p>}
                  <button className="checkout-button" type="submit" disabled={!checkoutAvailable || !selectedMethodCode || isOrderBusy || Boolean(pendingOrderId)}>
                    {isOrderBusy ? (isCashOnDelivery ? 'Menghantar pesanan...' : 'Membuka Billplz...') : isCashOnDelivery ? 'Hantar Pesanan' : 'Bayar'}
                  </button>
                  <p className="checkout-note">
                    {checkoutAvailable
                      ? isCashOnDelivery ? 'Bayar tunai semasa penghantaran.' : 'Anda akan dibawa ke penyedia pembayaran melalui Billplz.'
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
