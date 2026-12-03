import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import * as web from './google-web.js';
import { googleApiRequest, googleCredentials } from './native-google.js';

const settings = __MONTHWELL_GOOGLE_CONFIG__;
const platform = Capacitor.getPlatform();
const native = Capacitor.isNativePlatform();
const driveScope = 'https://www.googleapis.com/auth/drive.file';
let providerReady;
const nativeConnection = 'monthwell.google.native-profile';
const nativeScopes = ['openid', 'https://www.googleapis.com/auth/userinfo.email', driveScope];
let saved = null;

function nativeProfile(id) {
  try {
    if (id === undefined) return localStorage.getItem(nativeConnection) ?? saved;
    saved = id;
    if (id) localStorage.setItem(nativeConnection, id);
    else localStorage.removeItem(nativeConnection);
  } catch {
    return saved;
  }
}

export async function restoreGoogle() {
  if (!native) return web.restoreGoogle();
  if (!nativeProfile()) return null;
  await loadGoogleProvider(googleClientId);
  return { ...await renewNativeGoogle(), renew: renewNativeGoogle };
}

async function renewNativeGoogle() {
  try {
    await SocialLogin.refresh({ provider: 'google', options: { scopes: nativeScopes } });
    const result = await SocialLogin.getAuthorizationCode({ provider: 'google' });
    if (!result.accessToken) throw new Error('No Google access token');
    return googleCredentials({ token: result.accessToken });
  } catch {
    throw new web.GoogleError('Google Drive needs you to reconnect on this device.', 'reauthentication_required');
  }
}

export function rememberGoogle(credentials, id) {
  if (native) nativeProfile(id);
  else web.rememberGoogle(credentials);
}
export function rememberedProfile() {
  return native ? nativeProfile() : null;
}

export const googleClientId = native ? 'native' : settings.webClientId;

export async function loadGoogleProvider(clientId) {
  if (!native) return web.loadGoogleProvider(clientId);
  if (platform === 'ios' && !settings.iosClientId) {
    throw new web.GoogleError('Configure the iOS Google OAuth client to connect Drive.', 'unconfigured');
  }
  if (platform === 'android' && !settings.webClientId) {
    throw new web.GoogleError('Configure the Google Web OAuth client for the Android app to connect Drive.', 'unconfigured');
  }
  if (!providerReady) {
    const google = platform === 'ios' ? { iOSClientId: settings.iosClientId } : { webClientId: settings.webClientId };
    providerReady = SocialLogin.initialize({ google: { ...google, mode: 'online' } }).catch(error => {
      providerReady = null;
      throw error;
    });
  }
  await providerReady;
  return SocialLogin;
}

export async function authorizeGoogle(provider, clientId) {
  if (!native) return web.authorizeGoogle(provider, clientId);
  const options = {
    scopes: nativeScopes,
    ...(platform === 'ios' ? { forcePrompt: true } : { style: 'standard', autoSelectEnabled: false }),
  };
  const { result } = await provider.login({ provider: 'google', options });
  if (result.responseType !== 'online' || !result.accessToken?.token) {
    throw new web.GoogleError('Google didn’t grant Drive access. Reconnect and grant access to your Monthwell files.', 'access_denied');
  }
  return { ...googleCredentials(result.accessToken), renew: renewNativeGoogle };
}

export function createGoogleDrive(credentials) {
  if (!native) return web.createGoogleDrive(credentials);
  return web.createGoogleDrive(credentials, (url, options) => googleApiRequest(CapacitorHttp, url, options));
}

export async function signOutGoogle() {
  if (!native) return web.signOutGoogle();
  nativeProfile(null);
  if (providerReady) await SocialLogin.logout({ provider: 'google' });
}
