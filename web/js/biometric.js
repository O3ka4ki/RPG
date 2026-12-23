/**
 * biometric.js - WebAuthn による生体認証（Android 顔認証・指紋 / Face ID / Windows Hello）アプリロック
 */

const CRED_ID_KEY = 'rpg_biometric_cred_id_v1';
const ENABLED_KEY = 'rpg_biometric_enabled_v1';

function bufToBase64Url(buf) {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuf(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

export async function isBiometricAvailable() {
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function isBiometricEnabled() {
  return localStorage.getItem(ENABLED_KEY) === '1' && Boolean(localStorage.getItem(CRED_ID_KEY));
}

export function disableBiometric() {
  localStorage.removeItem(ENABLED_KEY);
  localStorage.removeItem(CRED_ID_KEY);
}

/**
 * 端末の生体認証（顔認証 / 指紋認証）を登録してアプリロックを有効化
 */
export async function registerBiometric(userName = 'Adventurer') {
  const available = await isBiometricAvailable();
  if (!available) {
    throw new Error('この端末・ブラウザでは顔認証/指紋認証（WebAuthn）が利用できません。');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);

  const credential = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'RPG Status',
        id: window.location.hostname
      },
      user: {
        id: userId,
        name: userName,
        displayName: userName
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },   // ES256
        { type: 'public-key', alg: -257 }  // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred'
      },
      timeout: 60000
    }
  });

  if (!credential || !credential.rawId) {
    throw new Error('生体認証の登録がキャンセルされました。');
  }

  localStorage.setItem(CRED_ID_KEY, bufToBase64Url(credential.rawId));
  localStorage.setItem(ENABLED_KEY, '1');
  return true;
}

/**
 * 登録済みの生体認証（顔認証 / 指紋認証）でロック解除
 */
export async function verifyBiometric() {
  const credId = localStorage.getItem(CRED_ID_KEY);
  if (!credId) return true;

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [
        {
          type: 'public-key',
          id: base64UrlToBuf(credId),
          transports: ['internal']
        }
      ],
      userVerification: 'required',
      timeout: 60000
    }
  });

  return Boolean(assertion);
}
