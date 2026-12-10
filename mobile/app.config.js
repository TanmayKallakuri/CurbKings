// Adds to app.json at build time. app.json stays the place for static settings.
const fs = require('fs');
const path = require('path');

// Firebase client file for Android push alerts. It is git-ignored: the owner
// keeps a copy in this folder, and CI writes it from the GOOGLE_SERVICES_JSON
// secret. Builds without it still work, but Android push alerts stay off.
const GOOGLE_SERVICES_FILE = './google-services.json';

module.exports = ({ config }) => {
  const hasGoogleServices = fs.existsSync(path.join(__dirname, GOOGLE_SERVICES_FILE));

  return {
    ...config,
    android: {
      ...config.android,
      ...(hasGoogleServices ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    },
  };
};
