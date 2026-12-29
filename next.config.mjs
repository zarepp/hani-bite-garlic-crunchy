const publicOrigin = process.env.BILLPLZ_PUBLIC_BASE_URL;

export default {
  allowedDevOrigins: publicOrigin ? [new URL(publicOrigin).hostname] : [],
};
