import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import * as web from './google-web.js';
import { googleApiRequest, googleCredentials } from './native-google.js';

const settings = __MONTHWELL_GOOGLE_CONFIG__;
const platform = Capacitor.getPlatform();
const native = Capacitor.isNativePlatform();
const driveScope = 'https://www.googleapis.com/auth/drive.file';
let providerReady = false;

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
    await SocialLogin.initialize({ google: { ...google, mode: 'online' } });
    providerReady = true;
  }
  return SocialLogin;
}

export async function authorizeGoogle(provider, clientId) {
  if (!native) return web.authorizeGoogle(provider, clientId);
  const options = {
    scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email', driveScope],
    ...(platform === 'ios' ? { forcePrompt: true } : { style: 'standard', autoSelectEnabled: false }),
  };
  const { result } = await provider.login({ provider: 'google', options });
  if (result.responseType !== 'online' || !result.accessToken?.token) {
    throw new web.GoogleError('Google didn’t grant Drive access. Reconnect and grant access to your Monthwell files.', 'access_denied');
  }
  return googleCredentials(result.accessToken);
}

export function createGoogleDrive(credentials) {
  if (!native) return web.createGoogleDrive(credentials);
  return web.createGoogleDrive(credentials, (url, options) => googleApiRequest(CapacitorHttp, url, options));
}

export async function signOutGoogle() {
  if (native && providerReady) await SocialLogin.logout({ provider: 'google' });
}
