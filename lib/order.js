import { calculateOrder } from './catalog.js';

export const cashOnDeliveryMethod = '__cash_on_delivery__';

export function isValidOrderId(id) {
  return typeof id === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

function requiredText(value, maxLength) {
  if (typeof value !== 'string') throw new Error('invalid_customer');
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Error('invalid_customer');
  return text;
}

export function validateOrder(data, pricing) {
  const customer = data?.customer;
  const name = requiredText(customer?.name, 80);
  const email = requiredText(customer?.email, 254).toLowerCase();
  const phone = requiredText(customer?.phone, 16);
  const address = requiredText(customer?.address, 500);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
    || !/^\+?[0-9]{8,15}$/.test(phone) || address.length < 8) {
    throw new Error('invalid_customer');
  }
  return { customer: { name, email, phone, address }, ...calculateOrder(data?.items, pricing) };
}

export function billplzMobile(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('60')) return `+${digits}`;
  if (digits.startsWith('0')) return `+60${digits.slice(1)}`;
  return `+60${digits}`;
}
