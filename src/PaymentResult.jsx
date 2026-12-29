'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, Clock3 } from 'lucide-react';
import { checkoutStorageKey } from '../lib/checkout-storage';
import { isValidOrderId } from '../lib/order';
import PaymentSuccess from './PaymentSuccess';
import logoImage from './assets/images/logo_hires.png';

const initialResult = { status: 'checking', orderId: '', hasCart: false, message: '' };

export default function PaymentResult() {
  const [result, setResult] = useState(initialResult);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;
    let attempts = 0;
    const controller = new AbortController();
    const query = new URLSearchParams(window.location.search);
    const orderIds = query.getAll('order_id');
    const orderId = orderIds.length === 1 ? orderIds[0] : '';

    if (!isValidOrderId(orderId)) {
      setResult({ status: 'unavailable', orderId: '', hasCart: false,
        message: 'Rujukan pesanan tidak sah. Hubungi kedai sebelum membuat bayaran lain.' });
      return () => controller.abort();
    }

    window.history.replaceState({}, '', `${window.location.pathname}?order_id=${encodeURIComponent(orderId)}`);
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(checkoutStorageKey) || 'null');
    } catch (error) {
      console.error('Could not restore checkout:', error);
      setResult({ status: 'unavailable', orderId, hasCart: false,
        message: 'Status bayaran tidak dapat dipulihkan. Hubungi kedai sebelum membuat bayaran lain.' });
      return () => controller.abort();
    }
    if (saved?.orderId && (typeof saved.orderId !== 'string' || saved.orderId.toLowerCase() !== orderId.toLowerCase())) {
      setResult({ status: 'unavailable', orderId, hasCart: true,
        message: 'Rujukan bayaran tidak sepadan. Kembali ke troli untuk menyemak pesanan asal.' });
      return () => controller.abort();
    }

    const hasSavedCheckout = Boolean(saved?.orderId);
    const hasCart = hasSavedCheckout && Array.isArray(saved.items) && saved.items.length > 0;
    setResult({ status: 'checking', orderId, hasCart, message: '' });

    async function checkStatus() {
      attempts += 1;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (response.status === 400 || response.status === 404) {
          if (active) setResult({ status: 'unavailable', orderId, hasCart,
            message: 'Pesanan tidak ditemui. Hubungi kedai sebelum membuat bayaran lain.' });
          return;
        }
        if (!response.ok) throw new Error('status_unavailable');
        const data = await response.json();
        if (!active) return;
        if (data.status === 'succeeded') {
          if (hasSavedCheckout) {
            try {
              const current = JSON.parse(sessionStorage.getItem(checkoutStorageKey) || 'null');
              if (current?.orderId?.toLowerCase() === orderId.toLowerCase()) {
                sessionStorage.removeItem(checkoutStorageKey);
              }
            } catch (error) {
              console.error('Could not clear completed checkout:', error);
            }
          }
          setResult({ status: 'succeeded', orderId, hasCart, message: '' });
          return;
        }
        if (data.status === 'failed') {
          setResult({ status: 'failed', orderId, hasCart, message: '' });
          return;
        }
      } catch (error) {
        if (error.name !== 'AbortError') console.error('Payment status check failed:', error);
      }
      if (!active) return;
      if (attempts < 20) timer = window.setTimeout(checkStatus, 3000);
      else setResult({ status: 'unconfirmed', orderId, hasCart,
        message: 'Status bayaran belum dapat disahkan. Semak semula atau hubungi kedai sebelum membuat bayaran lain.' });
    }

    checkStatus();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [retry]);

  const isPending = result.status === 'checking';
  const isUnavailable = result.status === 'unavailable';

  return (
    <main className={`payment-result-page payment-result-${result.status}`}>
      <a className="payment-result-brand" href="/" aria-label="Hani Bite, ke halaman utama">
        <img src={logoImage.src} alt="Hani Bite" />
      </a>
      <div className="payment-result-content">
        {result.status === 'succeeded' ? (
          <PaymentSuccess orderId={result.orderId} asPage />
        ) : (
          <>
            <div className="payment-result-icon" aria-hidden="true">
              {isPending ? <Clock3 size={30} /> : <AlertCircle size={30} />}
            </div>
            <div className="payment-result-copy" role="status" aria-live="polite">
              <p className="cart-eyebrow">{isPending ? 'SEDANG DISEMAK' : 'STATUS BAYARAN'}</p>
              <h1>{isPending ? 'Bayaran sedang disahkan' : result.status === 'failed' ? 'Bayaran tidak berjaya' : 'Bayaran belum dapat disahkan'}</h1>
              <p className="payment-result-message">
                {isPending
                  ? 'Kami sedang menyemak status pesanan anda. Jangan buat bayaran lain sehingga status disahkan.'
                  : result.status === 'failed'
                    ? result.hasCart
                      ? 'Bayaran tidak berjaya. Item anda masih disimpan untuk dicuba semula.'
                      : 'Bayaran tidak berjaya. Kembali ke kedai untuk membuat pesanan semula.'
                    : result.message}
              </p>
            </div>
            {result.orderId && (
              <div className="payment-result-reference">
                <span>Rujukan pesanan</span>
                <strong>{result.orderId}</strong>
              </div>
            )}
            <div className="payment-result-actions">
              {result.status === 'failed' || isUnavailable ? (
                <a className="checkout-button" href="/">{result.hasCart ? 'Kembali ke troli' : 'Kembali ke kedai'} <ArrowRight size={16} aria-hidden="true" /></a>
              ) : result.status === 'unconfirmed' ? (
                <button className="checkout-button" type="button" onClick={() => setRetry((current) => current + 1)}>
                  Semak semula
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
      <p className="payment-result-footer">HANI BITE CRUNCHY</p>
    </main>
  );
}
