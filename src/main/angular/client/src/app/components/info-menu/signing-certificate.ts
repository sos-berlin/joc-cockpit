export const SIGNING_CERTIFICATE_EXPIRATION_DEFAULT = 60;
const SIGNING_CERTIFICATE_REMIND_ME_AFTER = '$SOS$SIGNINGCERTIFICATEREMINDMEAFTER';

export function isSigningCertificateOwner(securityLevel: string, account: string, defaultProfile: string, permission: any): boolean {
  if (!permission?.joc?.inventory?.deploy) {
    return false;
  }
  if (securityLevel === 'MEDIUM') {
    return true;
  }
  return securityLevel === 'LOW' && !!account && account === defaultProfile;
}

export function getSigningCertificateRemindMeAfterKey(account: string): string {
  return SIGNING_CERTIFICATE_REMIND_ME_AFTER + ':' + account;
}

export function getSigningCertificateId(key: any): string {
  return key.fingerprintSHA256 || key.fingerprintSHA1 || ((key.keyID || '') + ':' + key.validUntil);
}

export function getRemainingDays(validUntil: string): number {
  const differenceInTime = new Date(validUntil).getTime() - new Date().getTime();
  return Math.floor(differenceInTime / (1000 * 3600 * 24));
}

export function getSigningCertificateExpiration(value: any): number {
  const days = parseInt(value, 10);
  return isNaN(days) || days < 0 ? SIGNING_CERTIFICATE_EXPIRATION_DEFAULT : days;
}
