'use client';

import { ArrowRight, Check, PackageCheck, Sparkles } from 'lucide-react';

export default function PaymentSuccess({ orderId, onContinue, asPage = false, cashOnDelivery = false }) {
  const action = <>Teruskan membeli-belah <ArrowRight size={17} aria-hidden="true" /></>;
  const Heading = asPage ? 'h1' : 'h3';

  return (
    <section className="payment-success">
      <div className="payment-success-art" aria-hidden="true">
        <Sparkles className="payment-success-sparkle payment-success-sparkle-left" size={23} />
        <span className="payment-success-check"><Check size={38} strokeWidth={2.8} /></span>
        <Sparkles className="payment-success-sparkle payment-success-sparkle-right" size={19} />
      </div>
      <div className="payment-success-copy" role="status" aria-live="polite">
        <p className="payment-success-eyebrow">{cashOnDelivery ? 'PESANAN DITERIMA' : 'PEMBAYARAN DISAHKAN'}</p>
        <Heading>Terima kasih!<br />Pesanan anda diterima.</Heading>
        <p>{cashOnDelivery
          ? 'Bayaran belum dibuat. Sediakan bayaran tunai semasa penghantaran.'
          : 'Bayaran anda berjaya. Tak sabar nak berkongsi kerangupan Hani Bite dengan anda!'}</p>
        <div className="payment-success-reference">
          <span>RUJUKAN RINGKAS</span>
          <strong>{orderId.slice(0, 5).toUpperCase()}</strong>
        </div>
      </div>
      <details className="payment-success-reference-full">
        <summary>Lihat rujukan penuh</summary>
        <p>{orderId}</p>
      </details>
      <div className="payment-success-next">
        <span className="payment-success-next-icon"><PackageCheck size={21} aria-hidden="true" /></span>
        <div>
          <strong>Apa yang seterusnya?</strong>
          <p>Pasukan kami akan memproses pesanan anda. Simpan rujukan penuh jika anda perlu menghubungi kami.</p>
        </div>
      </div>
      {onContinue ? (
        <button className="checkout-button payment-success-button" type="button" onClick={onContinue}>
          {action}
        </button>
      ) : (
        <a className="checkout-button payment-success-button" href="/#flavors">{action}</a>
      )}
    </section>
  );
}
