import { calculateOrder } from './catalog.js';

function requiredText(value, maxLength) {
  if (typeof value !== 'string') throw new Error('invalid_customer');
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Error('invalid_customer');
  return text;
}

export function validateOrder(data) {
  const customer = data?.customer;
  const name = requiredText(customer?.name, 80);
  const email = requiredText(customer?.email, 254).toLowerCase();
  const phone = requiredText(customer?.phone, 16);
  const address = requiredText(customer?.address, 500);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
    || !/^\+?[0-9]{8,15}$/.test(phone) || address.length < 8) {
    throw new Error('invalid_customer');
  }
  return { customer: { name, email, phone, address }, ...calculateOrder(data?.items) };
}

export function billplzMobile(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('60')) return `+${digits}`;
  if (digits.startsWith('0')) return `+60${digits.slice(1)}`;
  return `+60${digits}`;
}
