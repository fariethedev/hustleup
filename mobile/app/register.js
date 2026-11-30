import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useDispatch, useSelector } from 'react-redux';
import { Feather } from '../src/components/native/Icon';
import { fonts, usePalette } from '../src/components/native/Kit';
import { registerUser, clearError } from '../src/store/authSlice';
import { authApi } from '../src/api/client';
import { passwordError, PASSWORD_RULES } from '../src/utils/password';
import BrandLogo from '../src/components/native/BrandLogo';
import { AuthField, GoogleMark, signInWithGoogle } from '../src/components/native/AuthUI';

const STEPS = ['Account', 'Profile', 'Review'];

/** Create an account in three short steps, in the same style as the login screen. */
export default function RegisterScreen() {
  const c = usePalette();
  const router = useRouter(), dispatch = useDispatch();
  const { loading, error } = useSelector(s => s.auth);
  const busy = useRef(false);
  const [checking, setChecking] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ email: '', password: '', fullName: '', username: '', city: '', phone: '', role: 'BUYER' });
  const [confirm, setConfirm] = useState('');
  const [terms, setTerms] = useState(false);
  const [problem, setProblem] = useState('');
  const [focus, setFocus] = useState('');
  const [show, setShow] = useState(false);
  const update = key => value => { setForm(f => ({ ...f, [key]: value })); setProblem(''); dispatch(clearError()); };
  const accountError = () => !/^\S+@\S+\.\S+$/.test(form.email.trim()) ? 'Enter a valid email address.' : passwordError(form.password) || (form.password !== confirm ? 'Both passwords must match' : !terms ? 'Accept the Terms & Conditions to sign up.' : '');
  const profileError = () => form.fullName.trim().length < 2 ? 'Enter your full name.' : !/^[A-Za-z0-9._]{3,20}$/.test(form.username.trim()) ? 'Username must be 3–20 characters: letters, numbers, dots or underscores.' : '';

  const advance = async () => {
    if (busy.current || loading) return;
    setProblem(''); dispatch(clearError());
    const issue = step === 1 ? accountError() : profileError();
    if (issue) { setProblem(issue); return; }
    if (step === 1) { setStep(2); return; }
    busy.current = true; setChecking(true);
    try {
      if (step === 2) {
        const response = await authApi.usernameAvailable(form.username.trim());
        if (!response.data?.available) { setProblem('That username is unavailable. Try another.'); return; }
        setStep(3); return;
      }
      if (accountError()) { setProblem(accountError()); setStep(1); return; }
      const result = await dispatch(registerUser({ ...form, email: form.email.trim(), fullName: form.fullName.trim(), username: form.username.trim(), city: form.city.trim(), phone: form.phone.trim(), termsAccepted: terms }));
      if (registerUser.fulfilled.match(result)) router.replace(result.payload.verificationRequired ? { pathname: '/verify-code', params: { email: result.payload.email } } : '/(tabs)/feed');
    } catch (e) { setProblem(e.response?.data?.error || 'Could not check your username. Please try again.'); }
    finally { busy.current = false; setChecking(false); }
  };

  const google = async () => {
    if (googleBusy) return;
    setProblem(''); dispatch(clearError()); setGoogleBusy(true);
    try {
      const { ok, error: issue } = await signInWithGoogle(dispatch);
      if (ok) router.replace('/(tabs)/feed');
      else if (issue) setProblem(issue);
    } catch { setProblem('Could not open Google sign-in. Please try again.'); }
    finally { setGoogleBusy(false); }
  };

  const message = problem || error;
  const working = checking || loading;
  const field = (key, props) => <AuthField c={c} {...props} focused={focus === key} onFocus={() => setFocus(key)} onBlur={() => setFocus('')} />;
  const eye = <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow(v => !v)} hitSlop={12}
    style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}><Feather name={show ? 'eye-off' : 'eye'} size={19} color={c.muted} /></Pressable>;
  const glow = c.light ? ['rgba(125,57,235,0.14)', 'rgba(125,57,235,0)'] : ['rgba(205,255,0,0.16)', 'rgba(205,255,0,0)'];
  const reviewRow = (label, value, toStep) => (
    <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.muted, fontSize: 13, fontFamily: fonts.body }}>{label}</Text>
        <Text style={{ color: value ? c.text : c.muted, fontSize: 16, fontFamily: fonts.medium }} numberOfLines={1}>{value || 'Not set'}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${label}`} onPress={() => setStep(toStep)} hitSlop={8} style={{ minHeight: 40, justifyContent: 'center' }}>
        <Text style={{ color: c.purple, fontFamily: fonts.medium, fontSize: 14 }}>Edit</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.light ? 'dark' : 'light'} />
      <LinearGradient colors={glow} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 300 }} />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingVertical: 24 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center', gap: 20 }}>

              <View style={{ alignItems: 'center', gap: 6 }}>
                <BrandLogo size={52} glow={!c.light} />
                <Text style={{ color: c.text, fontFamily: fonts.heading, fontSize: 28, letterSpacing: -0.5, marginTop: 14, textAlign: 'center' }}>Create your account</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15, textAlign: 'center' }}>Free to join. Buy, sell and book in your community.</Text>
              </View>

              {/* Progress */}
              <View style={{ gap: 8 }} accessible accessibilityLabel={`Step ${step} of 3, ${STEPS[step - 1]}`}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {STEPS.map((_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < step ? c.accent : c.line }} />)}
                </View>
                <Text style={{ color: c.muted, fontFamily: fonts.medium, fontSize: 13 }}>Step {step} of 3 · {STEPS[step - 1]}</Text>
              </View>

              {!!message && (
                <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: c.light ? '#FDECEE' : 'rgba(255,90,90,0.12)', borderWidth: 1, borderColor: c.light ? '#F5C2C8' : 'rgba(255,90,90,0.3)' }}>
                  <Feather name="alert-circle" size={18} color={c.danger} />
                  <Text accessibilityRole="alert" style={{ flex: 1, color: c.danger, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 }}>{message}</Text>
                </View>
              )}

              {step === 1 && <View style={{ gap: 16 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Sign up with Google" accessibilityState={{ busy: googleBusy }} onPress={google} disabled={googleBusy}
                  style={({ pressed }) => ({ minHeight: 56, borderRadius: 28, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, opacity: pressed ? 0.85 : 1 })}>
                  {googleBusy ? <ActivityIndicator color={c.text} /> : <><GoogleMark /><Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>Sign up with Google</Text></>}
                </Pressable>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>or sign up with email</Text>
                  <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
                </View>
                {field('email', { icon: 'mail', label: 'Email', value: form.email, onChangeText: update('email'), keyboardType: 'email-address', autoComplete: 'email', textContentType: 'emailAddress', autoCapitalize: 'none', autoCorrect: false, placeholder: 'you@example.com' })}
                {field('password', { icon: 'lock', label: 'Password', value: form.password, onChangeText: update('password'), secureTextEntry: !show, autoComplete: 'new-password', textContentType: 'newPassword', autoCapitalize: 'none', autoCorrect: false, placeholder: 'Create a password', trailing: eye })}
                <View style={{ gap: 6 }}>
                  {PASSWORD_RULES.map(rule => {
                    const ok = rule.test(form.password);
                    return <View key={rule.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Feather name={ok ? 'check-circle' : 'circle'} size={15} color={ok ? c.success : c.muted} />
                      <Text style={{ color: ok ? c.text : c.muted, fontFamily: fonts.body, fontSize: 13 }}>{rule.label}</Text>
                    </View>;
                  })}
                </View>
                {field('confirm', { icon: 'lock', label: 'Confirm password', value: confirm, onChangeText: v => { setConfirm(v); setProblem(''); }, secureTextEntry: !show, autoComplete: 'new-password', textContentType: 'newPassword', autoCapitalize: 'none', autoCorrect: false, placeholder: 'Type it again' })}
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: terms }} onPress={() => { setTerms(!terms); setProblem(''); }}
                  style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 }}>
                  <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: terms ? c.accent : c.muted, backgroundColor: terms ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                    {terms && <Feather name="check" size={15} color={c.onAccent} />}
                  </View>
                  <Text style={{ flex: 1, color: c.text, fontFamily: fonts.body, fontSize: 14, lineHeight: 21 }}>
                    I accept the{' '}
                    <Text accessibilityRole="link" onPress={() => Linking.openURL('https://hustlespace.space/terms').catch(() => setProblem('Could not open this page.'))} style={{ color: c.purple, fontFamily: fonts.medium }}>Terms & Conditions</Text>
                    {' '}and{' '}
                    <Text accessibilityRole="link" onPress={() => Linking.openURL('https://hustlespace.space/privacy').catch(() => setProblem('Could not open this page.'))} style={{ color: c.purple, fontFamily: fonts.medium }}>Privacy Policy</Text>.
                  </Text>
                </Pressable>
              </View>}

              {step === 2 && <View style={{ gap: 16 }}>
                {field('fullName', { icon: 'user', label: 'Full name', value: form.fullName, onChangeText: update('fullName'), autoCapitalize: 'words', autoComplete: 'name', textContentType: 'name', placeholder: 'Your name' })}
                {field('username', { icon: 'at-sign', label: 'Username', value: form.username, onChangeText: update('username'), maxLength: 20, autoCapitalize: 'none', autoCorrect: false, placeholder: 'yourname', hint: 'Letters, numbers, dots or underscores. 3–20 characters.' })}
                {field('city', { icon: 'map-pin', label: 'City (optional)', value: form.city, onChangeText: update('city'), autoCapitalize: 'words', placeholder: 'e.g. Lublin' })}
                {field('phone', { icon: 'phone', label: 'Phone (optional)', value: form.phone, onChangeText: update('phone'), keyboardType: 'phone-pad', autoComplete: 'tel', textContentType: 'telephoneNumber', placeholder: '+48 …' })}
              </View>}

              {step === 3 && <View style={{ paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
                {[['Email', form.email, 1], ['Name', form.fullName, 2], ['Username', form.username ? `@${form.username}` : '', 2], ['City', form.city, 2], ['Phone', form.phone, 2]].map(([label, value, to], i) => (
                  <View key={label}>{i > 0 && <View style={{ height: 1, backgroundColor: c.line }} />}{reviewRow(label, value, to)}</View>
                ))}
              </View>}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                {step > 1 && <Pressable accessibilityRole="button" disabled={working} onPress={() => { setStep(step - 1); setProblem(''); }}
                  style={({ pressed }) => ({ minHeight: 56, paddingHorizontal: 22, borderRadius: 28, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
                  <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 16 }}>Back</Text>
                </Pressable>}
                <Pressable accessibilityRole="button" accessibilityState={{ busy: working }} disabled={working} onPress={advance}
                  style={({ pressed }) => ({ flex: 1, minHeight: 56, borderRadius: 28, backgroundColor: c.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
                  {working ? <ActivityIndicator color={c.onLime} /> : <>
                    <Text style={{ color: c.onLime, fontFamily: fonts.heading, fontSize: 16 }}>{step === 3 ? 'Create account' : 'Continue'}</Text>
                    <Feather name={step === 3 ? 'check' : 'arrow-right'} size={19} color={c.onLime} />
                  </>}
                </Pressable>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15 }}>Already have an account? </Text>
                <Pressable accessibilityRole="link" onPress={() => { dispatch(clearError()); router.replace('/login'); }} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: c.purple, fontFamily: fonts.medium, fontSize: 15 }}>Log in</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
