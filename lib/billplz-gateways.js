const gatewayNames = {
  ABMB0212: 'allianceonline',
  ABB0233: 'affinOnline',
  AMBB0209: 'AmOnline',
  AGRO01: 'AGRONet',
  BCBB0235: 'CIMB Clicks',
  BIMB0340: 'Bank Islam Internet Banking',
  BKRM0602: 'i-Rakyat',
  BMMB0341: 'i-Muamalat',
  BSN0601: 'myBSN',
  CIT0219: 'Citibank Online',
  HLB0224: 'HLB Connect',
  HSBC0223: 'HSBC Online Banking',
  KFH0346: 'KFH Online',
  MB2U0227: 'Maybank2u',
  MBB0228: 'Maybank2E',
  OCBC0229: 'OCBC Online Banking',
  PBB0233: 'PBe',
  RHB0218: 'RHB Now',
  SCB0216: 'SC Online Banking',
  UOB0226: 'UOB Internet Banking',
  'BP-FKR01': 'Billplz Simulator (ujian)',
  'B2B1-ABB0235': 'AFFINMAX',
  'B2B1-ABMB0213': 'Alliance BizSmart',
  'B2B1-AGRO02': 'AGRONetBIZ',
  'B2B1-AMBB0208': 'AmAccess Biz',
  'B2B1-BCBB0235': 'BizChannel@CIMB',
  'B2B1-BIMB0340': 'Bank Islam eBanker',
  'B2B1-BKRM0602': 'i-bizRAKYAT',
  'B2B1-BMMB0342': 'iBiz Muamalat',
  'B2B1-BNP003': 'BNP Paribas',
  'B2B1-CIT0218': 'CitiDirect BE',
  'B2B1-DBB0199': 'Deutsche Bank Autobahn',
  'B2B1-HLB0224': 'HLB ConnectFirst',
  'B2B1-HSBC0223': 'HSBCnet',
  'B2B1-KFH0346': 'KFH Online (B2B)',
  'B2B1-MBB0228': 'Maybank2E (B2B)',
  'B2B1-OCBC0229': 'Velocity@ocbc',
  'B2B1-PBB0233': 'PBe (B2B)',
  'B2B1-PBB0234': 'PB enterprise',
  'B2B1-RHB0218': 'RHB Reflex',
  'B2B1-SCB0215': 'SC Straight2Bank',
  'B2B1-UOB0228': 'UOB BIBPlus',
};

let cached;

export async function getPaymentMethods(config) {
  if (cached && cached.apiBase === config.apiBase && cached.collectionId === config.collectionId
    && cached.secretKey === config.secretKey && cached.expiresAt > Date.now()) {
    return cached.methods;
  }

  const headers = {
    Authorization: `Basic ${Buffer.from(`${config.secretKey}:`).toString('base64')}`,
    Accept: 'application/json',
  };
  const options = { headers, signal: AbortSignal.timeout(15000), cache: 'no-store' };
  const apiOrigin = new URL(config.apiBase).origin;
  const [gatewayResponse, methodsResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v4/payment_gateways`, options),
    fetch(`${config.apiBase}/collections/${encodeURIComponent(config.collectionId)}/payment_methods`, options),
  ]);
  if (!gatewayResponse.ok || !methodsResponse.ok) throw new Error('gateways_unavailable');
  const [gatewayData, methodsData] = await Promise.all([gatewayResponse.json(), methodsResponse.json()]);
  if (!Array.isArray(gatewayData.payment_gateways) || !Array.isArray(methodsData.payment_methods)
    || !gatewayData.payment_gateways.every((item) => item && typeof item.code === 'string'
      && /^[A-Za-z0-9_-]{1,100}$/.test(item.code) && typeof item.active === 'boolean' && typeof item.category === 'string')
    || !methodsData.payment_methods.every((item) => item && typeof item.code === 'string'
      && /^[A-Za-z0-9_-]{1,100}$/.test(item.code) && typeof item.name === 'string'
      && item.name.trim() && typeof item.active === 'boolean')) {
    throw new Error('invalid_gateway_response');
  }
  const methods = methodsData.payment_methods.map((method) => ({
    code: method.code,
    name: method.name,
    active: method.active,
    gateways: gatewayData.payment_gateways
      .filter((gateway) => gateway.category === method.code && gateway.active)
      .map((gateway) => ({ code: gateway.code, name: Object.hasOwn(gatewayNames, gateway.code) ? gatewayNames[gateway.code] : gateway.code }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
  // Sandbox collections may lack FPX and offer only the Billplz simulator, so it stands in for FPX there.
  if (new URL(apiOrigin).hostname === 'www.billplz-sandbox.com' && !methods.some((method) => method.code === 'fpx')) {
    const simulator = methods.find((method) => method.code === 'billplz' && method.gateways.length > 0);
    if (simulator) methods.push({ ...simulator, code: 'fpx', name: 'FPX' });
  }
  cached = { apiBase: config.apiBase, collectionId: config.collectionId, secretKey: config.secretKey,
    methods, expiresAt: Date.now() + 60 * 60 * 1000 };
  return methods;
}
