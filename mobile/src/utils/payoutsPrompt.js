import { Alert } from 'react-native';

/**
 * Shown when someone tries to sell something buyers pay for before they can be paid.
 * One tap takes them to payout setup; whatever they were writing stays where it was.
 */
export function promptPayouts(router, beforeLeaving) {
  Alert.alert(
    'Set up payouts first',
    'To sell something people pay for in the app, connect your bank so you can receive the money. It takes a few minutes. Your draft is kept.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Set up payouts', onPress: () => { beforeLeaving?.(); router.push('/profile/bank'); } },
    ],
  );
}
