const { initializeApp } = require('firebase-admin/app');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { getAppCheck } = require('firebase-admin/app-check');
const { HttpsError, onCall, onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const express = require('express');
const { verifyBillplzSignature } = require('./billplz-signature');

initializeApp();

const db = getFirestore();
const billplzSecretKey = defineSecret('BILLPLZ_SECRET_KEY');
const billplzXSignatureKey = defineSecret('BILLPLZ_X_SIGNATURE_KEY');
const billplzApiBaseUrl = defineString('BILLPLZ_API_BASE_URL', {
  default: 'https://www.billplz-sandbox.com/api/v3',
});
const billplzCollectionId = defineString('BILLPLZ_COLLECTION_ID');
const billplzCallbackUrl = defineString('BILLPLZ_CALLBACK_URL');
const billplzRedirectUrl = defineString('BILLPLZ_REDIRECT_URL');
const appBaseUrl = defineString('APP_BASE_URL', { default: 'https://zarepp.github.io/hani-bite-garlic-crunchy/' });
const deliveryFee = 8;
const catalog = {
  ori: { name: 'Ori', unitPrice: 12 },
  cheese: { name: 'Cheese', unitPrice: 12 },
  'salted-egg': { name: 'Salted Egg', unitPrice: 12 },
};

function requireText(value, field, maxLength) {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `Invalid ${field}.`);
  }

  const text = value.trim();
  if (!text || text.length > maxLength) {
    throw new HttpsError('invalid-argument', `Invalid ${field}.`);
  }

  return text;
}

function billplzMobile(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('60')) {
    return `+${digits}`;
  }
  if (digits.startsWith('0')) {
    return `+60${digits.slice(1)}`;
  }
  return `+60${digits}`;
}

function formatMYR(value) {
  return `MYR ${Number(value).toFixed(2)}`;
}

function orderEmailText(order, paymentStatus, billUrl) {
  const itemLines = order.items.map((item) => (
    `- ${item.name} x ${item.quantity}: ${formatMYR(item.lineTotal)}`
  ));

  return [
    `Order reference: ${order.orderId}`,
    `Name: ${order.customer.name}`,
    `Email: ${order.customer.email}`,
    `Phone: ${order.customer.phone}`,
    `Delivery address: ${order.customer.address}`,
    '',
    'Items:',
    ...itemLines,
    '',
    `Subtotal: ${formatMYR(order.subtotal)}`,
    `Delivery: ${formatMYR(order.deliveryFee)}`,
    `Total: ${formatMYR(order.total)}`,
    `Payment status: ${paymentStatus}`,
    ...(billUrl ? ['', `Complete payment securely: ${billUrl}`] : []),
  ].join('\n');
}

async function billplzRequest(path, form) {
  let response;
  try {
    response = await fetch(`${billplzApiBaseUrl.value().replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${billplzSecretKey.value()}:`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    logger.warn('Billplz connection unavailable.', { name: error.name, code: error.cause?.code });
    throw new HttpsError('unavailable', 'Billplz is temporarily unavailable.');
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    logger.warn('Billplz rejected bill creation.', {
      status: response.status,
      errorType: result.error?.type,
    });
    throw new HttpsError(
      response.status >= 500 || response.status === 429 ? 'unavailable' : 'failed-precondition',
      response.status === 401
        ? 'Billplz sandbox credentials were rejected.'
        : 'Billplz could not create the payment bill.',
    );
  }

  return result;
}

async function updateOrderFromBillplz(billId, paid, amount, collectionId, transactionStatus) {
  if (typeof billId !== 'string' || !billId) {
    throw new Error('Billplz response has no bill ID.');
  }

  const matchingOrders = await db.collection('orders')
    .where('billplzBillId', '==', billId)
    .limit(1)
    .get();
  if (matchingOrders.empty) {
    throw new Error('Billplz bill does not match an order.');
  }

  const orderRef = matchingOrders.docs[0].ref;
  await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);
    if (!orderSnapshot.exists || orderSnapshot.data().billplzBillId !== billId) {
      throw new Error('Billplz bill does not match an order.');
    }

    const order = orderSnapshot.data();
    if ((collectionId && order.billplzCollectionId !== collectionId)
      || (amount !== null && Number(amount) !== Math.round(order.total * 100))) {
      throw new Error('Billplz payment does not match the order.');
    }

    if (order.paymentStatus === 'succeeded' || (!paid && transactionStatus !== 'failed')) {
      return;
    }

    transaction.update(orderRef, {
      status: paid ? 'paid' : 'payment_failed',
      paymentStatus: paid ? 'succeeded' : 'failed',
      billplzPaidAt: paid ? FieldValue.serverTimestamp() : null,
      billplzTransactionStatus: transactionStatus || null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (paid && order.customer.email) {
      transaction.create(db.collection('mail').doc(), {
        to: order.customer.email,
        message: {
          subject: `Hani Bite2 payment confirmed: ${order.orderId}`,
          text: orderEmailText(order, 'Paid', order.billplzBillUrl),
        },
      });
    }
  });

  return { orderId: orderRef.id, paid };
}

exports.createOrder = onCall({
  region: 'us-central1',
  enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true',
  maxInstances: 5,
  secrets: [billplzSecretKey],
}, async (request) => {
  const customer = request.data?.customer || {};
  const customerName = requireText(customer.name, 'customer name', 80);
  const customerEmail = requireText(customer.email, 'customer email', 254).toLowerCase();
  const phone = requireText(customer.phone, 'phone number', 16);
  const address = requireText(customer.address, 'delivery address', 500);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customerEmail)
    || !/^\+?[0-9]{8,15}$/.test(phone)
    || address.length < 8) {
    throw new HttpsError('invalid-argument', 'Check the delivery details and try again.');
  }

  const requestedItems = request.data?.items;
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > 3) {
    throw new HttpsError('invalid-argument', 'The order must contain valid items.');
  }

  const useSandboxPricing = process.env.FUNCTIONS_EMULATOR === 'true';
  const seenIds = new Set();
  const items = requestedItems.map((requestedItem) => {
    const flavor = catalog[requestedItem?.id];
    const quantity = requestedItem?.quantity;

    if (!flavor || seenIds.has(requestedItem.id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new HttpsError('invalid-argument', 'The order contains an invalid item or quantity.');
    }

    seenIds.add(requestedItem.id);
    const unitPrice = useSandboxPricing ? 1 : flavor.unitPrice;
    return {
      id: requestedItem.id,
      name: flavor.name,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
    };
  });

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const orderDeliveryFee = useSandboxPricing ? 0 : deliveryFee;
  const total = subtotal + orderDeliveryFee;
  const orderRef = db.collection('orders').doc();
  const order = {
    orderId: orderRef.id,
    userId: request.auth?.uid || null,
    customer: { name: customerName, email: customerEmail, phone, address },
    items,
    itemCount,
    subtotal,
    deliveryFee: orderDeliveryFee,
    total,
    currency: 'MYR',
    status: 'pending_payment',
    paymentStatus: 'not_started',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  const collectionId = requireText(billplzCollectionId.value(), 'Billplz collection ID', 100);
  const callbackUrl = requireText(billplzCallbackUrl.value(), 'Billplz callback URL', 500);
  const redirectUrl = requireText(billplzRedirectUrl.value(), 'Billplz redirect URL', 500);
  const bill = await billplzRequest('/bills', {
    collection_id: collectionId,
    name: customerName,
    email: customerEmail,
    mobile: billplzMobile(phone),
    amount: String(Math.round(total * 100)),
    description: `Hani Bite order ${orderRef.id}`.slice(0, 200),
    callback_url: callbackUrl,
    redirect_url: redirectUrl,
    deliver: 'false',
    reference_1_label: 'Order ID',
    reference_1: orderRef.id,
  });

  if (typeof bill.id !== 'string' || typeof bill.url !== 'string') {
    logger.error('Billplz bill response was missing required fields.');
    throw new HttpsError('internal', 'Billplz did not return a payment URL.');
  }

  order.paymentProvider = 'billplz';
  order.paymentMethod = 'fpx';
  order.paymentStatus = 'pending';
  order.billplzBillId = bill.id;
  order.billplzCollectionId = collectionId;
  order.billplzBillUrl = bill.url;

  const batch = db.batch();
  batch.set(orderRef, order);
  batch.set(db.collection('mail').doc(), {
    to: customerEmail,
    message: {
      subject: `Hani Bite order received: ${orderRef.id}`,
      text: orderEmailText(order, 'Awaiting payment', bill.url),
    },
  });

  if (request.auth) {
    const userRef = db.collection('users').doc(request.auth.uid);
    const userSnapshot = await userRef.get();
    const profileUpdate = {
      uid: request.auth.uid,
      email: request.auth.token.email || '',
      displayName: customerName,
      phoneNumber: phone,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!userSnapshot.exists) {
      profileUpdate.createdAt = FieldValue.serverTimestamp();
    }

    batch.set(userRef, profileUpdate, { merge: true });
  }

  await batch.commit();

  return {
    orderId: orderRef.id,
    customerName,
    itemCount,
    subtotal,
    deliveryFee,
    total,
    currency: 'MYR',
    status: order.status,
    paymentStatus: order.paymentStatus,
    billId: bill.id,
    billUrl: bill.url,
  };
});

const paymentApi = express();

paymentApi.get('/health', (request, response) => {
  response.status(200).json({ status: 'ok' });
});

paymentApi.use(express.urlencoded({ extended: false }));

paymentApi.use('/api', (request, response, next) => {
  const origin = request.get('origin');
  const allowedOrigins = new Set([
    new URL(appBaseUrl.value()).origin,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  if (origin && !allowedOrigins.has(origin)) {
    response.status(403).json({ error: 'origin_not_allowed' });
    return;
  }

  if (origin) {
    response.set('Access-Control-Allow-Origin', origin);
    response.set('Vary', 'Origin');
    response.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    response.set('Access-Control-Allow-Headers', 'X-Firebase-AppCheck');
  }

  if (request.method === 'OPTIONS') {
    response.status(204).end();
    return;
  }

  next();
});

paymentApi.get('/api/payment-status', async (request, response) => {
  try {
    if (process.env.FUNCTIONS_EMULATOR !== 'true') {
      const appCheckToken = request.get('x-firebase-appcheck');
      if (!appCheckToken) {
        response.status(401).json({ error: 'app_check_required' });
        return;
      }

      try {
        await getAppCheck().verifyToken(appCheckToken);
      } catch {
        response.status(401).json({ error: 'invalid_app_check_token' });
        return;
      }
    }

    const billId = request.query.bill_id;
    if (typeof billId !== 'string' || !/^[A-Za-z0-9_-]{4,80}$/.test(billId)) {
      response.status(400).json({ error: 'invalid_bill_id' });
      return;
    }

    const orders = await db.collection('orders').where('billplzBillId', '==', billId).limit(1).get();
    if (orders.empty) {
      response.status(404).json({ error: 'order_not_found' });
      return;
    }

    const order = orders.docs[0].data();
    response.status(200).json({ orderId: orders.docs[0].id, status: order.paymentStatus });
  } catch (error) {
    if (error.code === 'unavailable') {
      response.status(503).json({ error: 'payment_service_unavailable' });
      return;
    }

    logger.error('Payment status API failed.', { code: error.code, type: error.type });
    response.status(500).json({ error: 'payment_status_unavailable' });
  }
});

paymentApi.post('/callback', async (request, response) => {
  const bill = request.body || {};
  if (!verifyBillplzSignature(bill, bill.x_signature, billplzXSignatureKey.value())) {
    response.status(400).send('Invalid Billplz signature.');
    return;
  }

  try {
    await updateOrderFromBillplz(
      bill.id,
      bill.paid === 'true' || bill.paid === true,
      bill.amount,
      bill.collection_id,
      bill.transaction_status,
    );
    response.status(200).send('Callback accepted.');
  } catch (error) {
    logger.error('Billplz callback could not update an order.', { message: error.message });
    response.status(500).send('Callback processing failed.');
  }
});

paymentApi.get('/redirect', async (request, response) => {
  const params = Object.fromEntries(new URLSearchParams(request.originalUrl.split('?')[1] || ''));
  const signature = params['billplz[x_signature]'];
  if (!verifyBillplzSignature(params, signature, billplzXSignatureKey.value())) {
    response.status(400).send('Invalid Billplz redirect signature.');
    return;
  }

  try {
    const billId = params['billplz[id]'];
    const paid = params['billplz[paid]'] === 'true';
    const { orderId } = await updateOrderFromBillplz(
      billId,
      paid,
      null,
      null,
      params['billplz[transaction_status]'],
    );
    const checkout = paid ? 'success' : params['billplz[transaction_status]'] === 'failed' ? 'failed' : 'cancelled';
    response.redirect(303, `${appBaseUrl.value()}?checkout=${checkout}&bill_id=${encodeURIComponent(billId)}&order_id=${encodeURIComponent(orderId)}`);
  } catch (error) {
    logger.error('Billplz redirect could not update an order.', { message: error.message });
    response.redirect(303, `${appBaseUrl.value()}?checkout=verification_error`);
  }
});

exports.paymentApi = onRequest({
  region: 'us-central1',
  secrets: [billplzXSignatureKey],
  maxInstances: 5,
}, paymentApi);