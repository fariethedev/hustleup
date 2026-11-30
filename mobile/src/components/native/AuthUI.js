import React from 'react';
import { Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { Feather } from './Icon';
import { fonts } from './Kit';
import { googleLogin } from '../../store/authSlice';

/** Google's four-colour "G", drawn rather than faked with a letter. */
export function GoogleMark({ size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.5z" />
    </Svg>
  );
}

/** Labelled input with an icon, an accent focus ring and an optional trailing control. */
export function AuthField({ c, icon, label, hint, focused, trailing, inputRef, ...input }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 13 }}>{label}</Text>
      <View style={{
        minHeight: 56, borderRadius: 16, borderWidth: focused ? 2 : 1, borderColor: focused ? c.accent : c.line,
        backgroundColor: c.card, paddingHorizontal: focused ? 15 : 16, flexDirection: 'row', alignItems: 'center', gap: 12,
      }}>
        <Feather name={icon} size={18} color={focused ? c.accent : c.muted} />
        <TextInput
          ref={inputRef}
          {...input}
          accessibilityLabel={label}
          placeholderTextColor={c.muted}
          selectionColor={c.accent}
          style={{ flex: 1, minWidth: 0, color: c.text, fontFamily: fonts.body, fontSize: 16, paddingVertical: 14 }}
        />
        {trailing}
      </View>
      {!!hint && <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{hint}</Text>}
    </View>
  );
}

/**
 * Google sign-in (which also creates the account on first use). Opens the hustlespace.space
 * sign-in page in an in-app browser, takes the Google token back on our app link and
 * exchanges it with the API. Resolves to { ok } or { error } (null error when cancelled).
 */
export async function signInWithGoogle(dispatch) {
  const back = Linking.createURL('auth/google');
  const result = await WebBrowser.openAuthSessionAsync(`https://www.hustlespace.space/mobile-auth.html?redirect=${encodeURIComponent(back)}`, back);
  if (result.type !== 'success' || !result.url) return { error: null };
  const fragment = new URLSearchParams(result.url.split('#')[1] || '');
  const token = fragment.get('google_token');
  if (!token) return { error: fragment.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in did not finish. Please try again.' };
  const signedIn = await dispatch(googleLogin(token));
  return googleLogin.fulfilled.match(signedIn) ? { ok: true } : { error: null };
}
