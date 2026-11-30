import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDispatch, useSelector } from 'react-redux';
import { Feather } from '../src/components/native/Icon';
import { fonts, usePalette } from '../src/components/native/Kit';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { loginUser, clearError } from '../src/store/authSlice';
import BrandLogo from '../src/components/native/BrandLogo';
import { AuthField as Field, GoogleMark, signInWithGoogle } from '../src/components/native/AuthUI';

export default function LoginScreen() {
  const c = usePalette();
  const { reducedMotion } = useAppTheme();
  const router = useRouter();
  const { returnTo } = useLocalSearchParams();
  const dispatch = useDispatch();
  const { loading, error } = useSelector((state) => state.auth);
  const [localError, setLocalError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focus, setFocus] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const passwordRef = useRef(null);
  const home = returnTo === '/bond' ? '/bond' : '/(tabs)';

  // Entrance: content rises in, under a third of a second. Errors give a short shake.
  const [enter] = useState(() => new Animated.Value(0));
  const [shake] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: reducedMotion ? 0 : 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [enter, reducedMotion]);

  const message = localError || error;
  useEffect(() => {
    if (!message) return;
    try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); } catch { /* optional */ }
    if (reducedMotion) return;
    shake.setValue(0);
    Animated.sequence([10, -10, 7, -7, 0].map(x => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }))).start();
  }, [message, shake, reducedMotion]);

  const canSubmit = !!email.trim() && !!password && !loading;
  const handleLogin = async () => {
    if (!canSubmit) return;
    setLocalError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setLocalError('Enter a valid email address.'); return; }
    dispatch(clearError());
    const result = await dispatch(loginUser({ email: email.trim(), password }));
    if (loginUser.fulfilled.match(result)) router.replace(home);
  };

  // Google: open the hustlespace.space sign-in page in an in-app browser, get a Google access
  // token back on our app link, and exchange it with the API like the website does.
  const handleGoogle = async () => {
    if (googleBusy) return;
    setLocalError(''); dispatch(clearError());
    setGoogleBusy(true);
    try {
      const { ok, error: problem } = await signInWithGoogle(dispatch);
      if (ok) router.replace(home);
      else if (problem) setLocalError(problem);
    } catch {
      setLocalError('Could not open Google sign-in. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const rise = (distance) => ({
    opacity: enter,
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  });
  const glow = c.light ? ['rgba(125,57,235,0.14)', 'rgba(125,57,235,0)'] : ['rgba(205,255,0,0.16)', 'rgba(205,255,0,0)'];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.light ? 'dark' : 'light'} />
      <LinearGradient colors={glow} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320 }} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 32 }}
            keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>

              <Animated.View style={[{ alignItems: 'center', marginBottom: 32 }, rise(-12)]}>
                <BrandLogo size={60} glow={!c.light} />
                <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 30, letterSpacing: -0.6, marginTop: 20, textAlign: 'center' }}>Welcome back</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15, lineHeight: 22, marginTop: 6, textAlign: 'center', maxWidth: 300 }}>
                  Log in to your shop, your orders and your chats.
                </Text>
              </Animated.View>

              <Animated.View style={[{ gap: 16 }, rise(20), { transform: [...rise(20).transform, { translateX: shake }] }]}>
                {message ? (
                  <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: c.light ? '#FDECEE' : 'rgba(255,90,90,0.12)', borderWidth: 1, borderColor: c.light ? '#F5C2C8' : 'rgba(255,90,90,0.3)' }}>
                    <Feather name="alert-circle" size={18} color={c.danger} />
                    <Text accessibilityRole="alert" style={{ flex: 1, color: c.danger, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 }}>{message}</Text>
                  </View>
                ) : null}

                <Pressable
                  accessibilityRole="button" accessibilityLabel="Continue with Google" accessibilityState={{ busy: googleBusy, disabled: googleBusy }}
                  onPress={handleGoogle} disabled={googleBusy}
                  style={({ pressed }) => ({
                    minHeight: 56, borderRadius: 28, borderWidth: 1, borderColor: c.line, backgroundColor: c.card,
                    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
                    opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.99 : 1 }],
                  })}>
                  {googleBusy ? <ActivityIndicator color={c.text} /> : <>
                    <GoogleMark />
                    <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>Continue with Google</Text>
                  </>}
                </Pressable>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 }}>
                  <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>or log in with email</Text>
                  <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
                </View>

                <Field
                  c={c} icon="mail" label="Email" value={email} onChangeText={setEmail}
                  placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none"
                  autoCorrect={false} autoComplete="email" textContentType="username" returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()} submitBehavior="submit"
                  focused={focus === 'email'} onFocus={() => setFocus('email')} onBlur={() => setFocus('')}
                />

                <Field
                  c={c} inputRef={passwordRef}
                  icon="lock" label="Password" value={password} onChangeText={setPassword}
                  placeholder="Your password" secureTextEntry={!showPassword} autoCapitalize="none"
                  autoCorrect={false} autoComplete="password" textContentType="password" returnKeyType="go"
                  onSubmitEditing={handleLogin}
                  focused={focus === 'password'} onFocus={() => setFocus('password')} onBlur={() => setFocus('')}
                  trailing={
                    <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      onPress={() => setShowPassword(v => !v)} hitSlop={12} style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}>
                      <Feather name={showPassword ? 'eye-off' : 'eye'} size={19} color={c.muted} />
                    </Pressable>
                  }
                />

                <Pressable accessibilityRole="link" onPress={() => router.push('/forgot-password')} hitSlop={8}
                  style={{ alignSelf: 'flex-end', minHeight: 32, justifyContent: 'center', marginTop: -6 }}>
                  <Text style={{ color: c.purple, fontFamily: fonts.medium, fontSize: 14 }}>Forgot password?</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button" accessibilityLabel="Log in" accessibilityState={{ disabled: !canSubmit, busy: loading }}
                  onPress={handleLogin} disabled={!canSubmit}
                  style={({ pressed }) => ({
                    minHeight: 56, borderRadius: 28, backgroundColor: c.lime,
                    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
                    opacity: canSubmit ? 1 : 0.45, transform: [{ scale: pressed ? 0.98 : 1 }],
                  })}>
                  {loading ? <ActivityIndicator color={c.onLime} /> : <>
                    <Text style={{ color: c.onLime, fontFamily: fonts.heading, fontSize: 16 }}>Log in</Text>
                    <Feather name="arrow-right" size={19} color={c.onLime} />
                  </>}
                </Pressable>
              </Animated.View>

              <Animated.View style={[{ alignItems: 'center', marginTop: 28, gap: 6 }, rise(28)]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15 }}>New to HustleSpace? </Text>
                  <Pressable accessibilityRole="link" onPress={() => router.push('/register')} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: c.purple, fontFamily: fonts.medium, fontSize: 15 }}>Create an account</Text>
                  </Pressable>
                </View>
                <Pressable accessibilityRole="link" onPress={() => router.push('/welcome')} hitSlop={8} style={{ minHeight: 36, justifyContent: 'center' }}>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13, textDecorationLine: 'underline' }}>See how it works</Text>
                </Pressable>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12, marginTop: 8, textAlign: 'center' }}>Free to join. Payments are secured by Stripe.</Text>
              </Animated.View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
